/* PacBot e-Yantra 2026 — Unified Client Runtime
   Handles: Client-side Search, DeadlinePill, Roadmap, TableOfContents, ExpressiveCode Copy */
(function () {
  'use strict';

  function getRootPrefix() {
    var meta = document.querySelector('meta[name="pacbot-root"]');
    return meta ? meta.getAttribute('content') || './' : './';
  }

  /* ── 1. Date / Countdown helpers (replaces missing roadmap-dates module) ── */
  function parseDayStart(str) {
    if (!str) return NaN;
    var p = str.split('-').map(Number);
    if (p.length !== 3 || p.some(isNaN)) return NaN;
    return Date.UTC(p[0], p[1] - 1, p[2], 0, 0, 0) - 5.5 * 3600 * 1000;
  }

  function parseDayEnd(str) {
    if (!str) return NaN;
    var p = str.split('-').map(Number);
    if (p.length !== 3 || p.some(isNaN)) return NaN;
    return Date.UTC(p[0], p[1] - 1, p[2], 23, 59, 59, 999) - 5.5 * 3600 * 1000;
  }

  function formatDuration(ms) {
    if (ms <= 0) return '0m';
    var totalSec = Math.floor(ms / 1000);
    var days = Math.floor(totalSec / 86400);
    var hrs = Math.floor((totalSec % 86400) / 3600);
    var mins = Math.floor((totalSec % 3600) / 60);
    var secs = totalSec % 60;
    if (days > 0) return days + 'd ' + hrs + 'h';
    if (hrs > 0) return hrs + 'h ' + mins + 'm';
    if (mins > 0) return mins + 'm ' + secs + 's';
    return secs + 's';
  }

  function rangeProgress(range, now) {
    var s = parseDayStart(range.start);
    var e = parseDayEnd(range.end);
    if (!isFinite(s) || !isFinite(e) || e <= s) return 1;
    return Math.max(0, Math.min(1, (now - s) / (e - s)));
  }

  function rangeStatus(range, now) {
    var s = parseDayStart(range.start);
    var e = parseDayEnd(range.end);
    if (isFinite(e) && now > e) {
      return { status: 'past', word: 'Completed', remaining: '', meter: '100%' };
    }
    if (isFinite(s) && now < s) {
      return {
        status: 'upcoming',
        word: 'Starts in',
        remaining: formatDuration(s - now),
        meter: '0%',
      };
    }
    var p = rangeProgress(range, now);
    return {
      status: 'live',
      word: 'Live',
      remaining: isFinite(e) ? formatDuration(e - now) + ' left' : '',
      meter: (p * 100).toFixed(1) + '%',
    };
  }

  /* ── 2. DeadlinePill ── */
  function initDeadlinePills() {
    var MAX_DAYS = 21;
    var MAX_HUE = 60;
    var DAY_MS = 86400000;
    var pills = Array.from(document.querySelectorAll('[data-deadline-pill]')).filter(
      function (el) { return !el.dataset.ready; }
    );
    if (!pills.length) return;
    pills.forEach(function (el) { el.dataset.ready = '1'; });

    var timer = 0;
    function tick() {
      var now = Date.now();
      pills.forEach(function (el) {
        var closes = Number(el.dataset.closes);
        if (!isFinite(closes)) return;
        var label = el.querySelector('[data-label]');
        var diff = closes - now;
        if (diff <= 0) {
          el.dataset.state = 'past';
          el.style.removeProperty('--hue');
          if (label && label.textContent !== 'Deadline is over') {
            label.textContent = 'Deadline is over';
          }
          return;
        }
        var frac = Math.max(0, Math.min(1, diff / (MAX_DAYS * DAY_MS)));
        el.style.setProperty('--hue', String(Math.round(frac * MAX_HUE)));
        el.dataset.state = 'active';
        var txt = formatDuration(diff) + ' left';
        if (label && label.textContent !== txt) label.textContent = txt;
      });
      if (pills.every(function (el) { return el.dataset.state === 'past'; }) && timer) {
        clearInterval(timer);
      }
    }

    tick();
    timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) tick();
    });
  }

  /* ── 3. Competition Timeline Roadmap ── */
  function initRoadmap() {
    var roadmap = document.querySelector('[data-roadmap]');
    if (!roadmap || roadmap.dataset.ready) return;
    var rail = roadmap.querySelector('[data-rail]');
    if (!rail) return;
    roadmap.dataset.ready = '1';

    var beats = Array.from(roadmap.querySelectorAll('[data-beat]'))
      .map(function (item) {
        return { item: item, node: item.querySelector('[data-node]') };
      })
      .filter(function (b) { return b.node !== null; });
    var timed = Array.from(roadmap.querySelectorAll('[data-when]'));
    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var positions = [];
    var railHeight = 0;

    function measure() {
      var rect = rail.getBoundingClientRect();
      railHeight = rect.height;
      if (!railHeight) return;
      positions = beats.map(function (b) {
        var nr = b.node.getBoundingClientRect();
        var top = nr.height > 0 ? nr.top + nr.height / 2 : b.item.getBoundingClientRect().top;
        return (top - rect.top) / railHeight;
      });
    }

    function timeFill(now) {
      var lastStarted = -1;
      for (var i = 0; i < beats.length; i++) {
        var el = beats[i].item;
        if (!el.hasAttribute('data-task')) continue;
        var s = el.dataset.start;
        if (s && parseDayStart(s) <= now) lastStarted = i;
      }
      if (lastStarted < 0) return 0;
      var item = beats[lastStarted].item;
      var startPos = positions[lastStarted] != null ? positions[lastStarted] : 0;
      var nextPos = positions[lastStarted + 1] != null ? positions[lastStarted + 1] : 1;
      var prog = rangeProgress({ start: item.dataset.start, end: item.dataset.end }, now);
      return Math.max(0, Math.min(1, startPos + prog * (nextPos - startPos)));
    }

    var maxScrollFill = 0;
    var currentFill = 0;
    var rafId = 0;

    function scrollFill() {
      if (!railHeight) return 0;
      var top = rail.getBoundingClientRect().top;
      return Math.max(0, Math.min(1, (window.innerHeight * 0.62 - top) / railHeight));
    }

    function paintFill(val) {
      roadmap.style.setProperty('--roadmap-fill', (val * 100).toFixed(2) + '%');
      for (var i = 0; i < beats.length; i++) {
        var threshold = positions[i] != null ? positions[i] : 1;
        if (threshold <= val + 0.001) beats[i].item.classList.add('is-lit');
      }
    }

    function step() {
      maxScrollFill = Math.max(maxScrollFill, scrollFill());
      var target = Math.min(timeFill(Date.now()), maxScrollFill);
      if (reducedMotion || Math.abs(target - currentFill) < 0.0008) {
        currentFill = target;
        paintFill(currentFill);
        rafId = 0;
        return;
      }
      currentFill += (target - currentFill) * 0.14;
      paintFill(currentFill);
      rafId = requestAnimationFrame(step);
    }

    function schedule() {
      if (!rafId) rafId = requestAnimationFrame(step);
    }

    function setText(el, val) {
      if (el && el.textContent !== val) el.textContent = val;
    }

    function updateStates() {
      var now = Date.now();
      var liveCount = 0;
      timed.forEach(function (el) {
        var st = rangeStatus({ start: el.dataset.start, end: el.dataset.end }, now);
        if (st.status === 'live' && el.hasAttribute('data-task')) liveCount++;
        if (el.dataset.state !== st.status) {
          el.classList.remove('is-past', 'is-live', 'is-upcoming');
          el.classList.add('is-' + st.status);
          el.dataset.state = st.status;
        }
        setText(el.querySelector('[data-word]'), st.word);
        setText(el.querySelector('[data-remain]'), st.remaining);
        var meter = el.querySelector('[data-meter]');
        if (meter) meter.style.setProperty('--p', st.meter);
      });
      roadmap.classList.toggle('has-live', liveCount > 0);
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (e) {
            if (e.isIntersecting) {
              e.target.classList.add('is-in');
              io.unobserve(e.target);
            }
          });
        },
        { rootMargin: '0px 0px -6% 0px', threshold: 0.08 }
      );
      beats.forEach(function (b) { io.observe(b.item); });
    } else {
      beats.forEach(function (b) { b.item.classList.add('is-in'); });
    }

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', function () { measure(); schedule(); }, { passive: true });
    if ('ResizeObserver' in window) {
      new ResizeObserver(function () { measure(); schedule(); }).observe(roadmap);
    }
    window.setInterval(function () {
      if (!document.hidden) { updateStates(); schedule(); }
    }, 1000);

    measure();
    updateStates();
    paintFill(0);
    schedule();
  }

  /* ── 4. Table of Contents custom elements ── */
  function registerTOCElements() {
    var TOP_ID = '_top';
    if (!customElements.get('starlight-toc')) {
      class StarlightTOC extends HTMLElement {
        constructor() {
          super();
          this._current = this.querySelector('a[aria-current="true"]');
          this.minH = parseInt(this.dataset.minH || '2', 10);
          this.maxH = parseInt(this.dataset.maxH || '3', 10);
          var levels = [];
          for (var l = this.minH; l <= this.maxH; l++) levels.push('h' + l);
          this.tocHeadingSelector = 'h1#' + TOP_ID + ',:where(' + levels.join(',') + ')[id]';

          var self = this;
          var onIdle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 1); };
          onIdle(function () { self.init(); });
        }

        set current(link) {
          if (link === this._current) return;
          if (this._current) this._current.removeAttribute('aria-current');
          if (link) link.setAttribute('aria-current', 'true');
          this._current = link;
        }

        getRootMargin() {
          var headerH = document.querySelector('header')?.getBoundingClientRect().height || 0;
          var sumH = this.querySelector('summary')?.getBoundingClientRect().height || 0;
          var top = headerH + sumH + 32;
          var bottom = top + 53;
          return '-' + top + 'px 0% ' + (bottom - document.documentElement.clientHeight) + 'px';
        }

        init() {
          var self = this;
          var links = Array.from(this.querySelectorAll('a'));
          var matchesHeading = function (el) { return el && el.matches && el.matches(self.tocHeadingSelector); };

          var findHeading = function (el) {
            if (!el) return null;
            var orig = el;
            while (el) {
              if (el.matches && el.matches('.sl-markdown-content, main > *')) {
                return document.getElementById(TOP_ID);
              }
              if (matchesHeading(el)) return el;
              var inside = el.querySelector && el.querySelector(self.tocHeadingSelector);
              if (inside) return inside;
              el = el.previousElementSibling;
              while (el && el.lastElementChild) el = el.lastElementChild;
              var prev = findHeading(el);
              if (prev) return prev;
            }
            return findHeading(orig.parentElement);
          };

          var onIntersect = function (entries) {
            for (var i = 0; i < entries.length; i++) {
              if (!entries[i].isIntersecting) continue;
              var h = findHeading(entries[i].target);
              if (!h) continue;
              var targetHash = '#' + encodeURIComponent(h.id);
              var match = links.find(function (a) { return a.hash === targetHash; });
              if (match) {
                self.current = match;
                break;
              }
            }
          };

          var targets = document.querySelectorAll([
            'main :where(' + self.tocHeadingSelector + ')',
            'main :where(' + self.tocHeadingSelector + ', .sl-heading-wrapper) ~ *:not(:has(' + self.tocHeadingSelector + '))',
            'main .sl-markdown-content > *:not(:has(' + self.tocHeadingSelector + '))',
            'main > *:not(:has(' + self.tocHeadingSelector + '))',
          ].join(','));

          var observer;
          var observeAll = function () {
            if (observer) return;
            observer = new IntersectionObserver(onIntersect, { rootMargin: self.getRootMargin() });
            targets.forEach(function (t) { observer.observe(t); });
          };
          observeAll();

          var resizeTimer;
          window.addEventListener('resize', function () {
            if (observer) { observer.disconnect(); observer = null; }
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(observeAll, 200);
          });
        }
      }
      customElements.define('starlight-toc', StarlightTOC);

      class MobileStarlightTOC extends StarlightTOC {
        set current(link) {
          super.current = link;
          var disp = this.querySelector('.display-current');
          if (disp && link) disp.textContent = link.textContent;
        }
        constructor() {
          super();
          var details = this.querySelector('details');
          if (!details) return;
          var close = function () { details.open = false; };
          details.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', close); });
          window.addEventListener('click', function (e) {
            if (!details.contains(e.target)) close();
          });
          window.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && details.open) {
              var inside = details.contains(document.activeElement);
              close();
              if (inside) details.querySelector('summary')?.focus();
            }
          });
        }
      }
      customElements.define('mobile-starlight-toc', MobileStarlightTOC);
    }
  }

  /* ── 5. Expressive Code Copy & Tabindex ── */
  function initExpressiveCode() {
    document.querySelectorAll('.expressive-code pre > code').forEach(function (code) {
      var pre = code.parentElement;
      if (!pre) return;
      if (pre.scrollWidth > pre.clientWidth) {
        pre.setAttribute('tabindex', '0');
        pre.setAttribute('role', 'region');
      }
    });

    function fallbackCopy(text) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (_) {}
      document.body.removeChild(ta);
      return ok;
    }

    document.querySelectorAll('.expressive-code .copy button').forEach(function (btn) {
      if (btn.dataset.ecBound) return;
      btn.dataset.ecBound = '1';
      btn.addEventListener('click', async function () {
        var raw = (btn.dataset.code || '').replace(/\u007f/g, '\n');
        var ok = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(raw);
            ok = true;
          } else {
            ok = fallbackCopy(raw);
          }
        } catch (_) {
          ok = fallbackCopy(raw);
        }
        if (!ok || btn.parentNode?.querySelector('.feedback')) return;
        var live = btn.parentNode.querySelector('[aria-live]');
        if (!live) return;
        var fb = document.createElement('div');
        fb.className = 'feedback';
        fb.textContent = btn.dataset.copied || 'Copied!';
        live.appendChild(fb);
        void fb.offsetWidth;
        requestAnimationFrame(function () { fb.classList.add('show'); });
        setTimeout(function () { fb.classList.remove('show'); }, 1500);
        setTimeout(function () { if (fb.parentNode) fb.remove(); }, 2500);
      });
    });
  }

  /* ── 6. Client-side Full-Text Search (<site-search>) ── */
  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function highlightTerms(text, terms) {
    var safe = escapeHtml(text);
    terms.forEach(function (t) {
      if (t.length < 2) return;
      var esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      safe = safe.replace(new RegExp('(' + esc + ')', 'gi'), '<mark>$1</mark>');
    });
    return safe;
  }

  function makeExcerpt(text, terms) {
    if (!text) return '';
    var lower = text.toLowerCase();
    var pos = -1;
    for (var i = 0; i < terms.length; i++) {
      var idx = lower.indexOf(terms[i]);
      if (idx !== -1) { pos = idx; break; }
    }
    var start = Math.max(0, pos > 40 ? pos - 40 : 0);
    var slice = text.slice(start, start + 180);
    if (start > 0) slice = '…' + slice;
    if (start + 180 < text.length) slice += '…';
    return highlightTerms(slice, terms);
  }

  function initSiteSearch() {
    var rootPrefix = getRootPrefix();
    var siteSearch = document.querySelector('site-search');
    if (!siteSearch || siteSearch.dataset.searchBound) return;
    siteSearch.dataset.searchBound = '1';

    var openBtn = siteSearch.querySelector('button[data-open-modal]');
    var closeBtn = siteSearch.querySelector('button[data-close-modal]');
    var dialog = siteSearch.querySelector('dialog');
    var form = siteSearch.querySelector('.pagefind-ui__form');
    var input = siteSearch.querySelector('.pagefind-ui__search-input');
    var clearBtn = siteSearch.querySelector('.pagefind-ui__search-clear');
    var drawer = siteSearch.querySelector('.pagefind-ui__drawer');
    if (!dialog || !input || !drawer) return;

    function openDialog() {
      if (!dialog.open) dialog.showModal();
      setTimeout(function () { input.focus(); input.select(); }, 20);
    }

    function closeDialog() {
      if (dialog.open) dialog.close();
    }

    if (openBtn) openBtn.addEventListener('click', openDialog);
    if (closeBtn) closeBtn.addEventListener('click', closeDialog);
    dialog.addEventListener('click', function (e) {
      if (e.target === dialog) closeDialog();
    });

    window.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (dialog.open) closeDialog(); else openDialog();
      } else if (e.key === '/' && !dialog.open && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) {
        if (openBtn && openBtn.offsetParent !== null) {
          e.preventDefault();
          openDialog();
        }
      }
    });

    if (form) {
      form.addEventListener('submit', function (e) { e.preventDefault(); });
    }

    var selectedIdx = -1;

    function renderResults(query) {
      var q = query.trim();
      if (clearBtn) clearBtn.classList.toggle('pagefind-ui__suppressed', q.length === 0);

      if (!q) {
        drawer.classList.add('pagefind-ui__hidden');
        drawer.innerHTML = '';
        selectedIdx = -1;
        return;
      }

      drawer.classList.remove('pagefind-ui__hidden');
      var index = window.PACBOT_SEARCH_INDEX || [];
      var terms = q.toLowerCase().split(/\s+/).filter(Boolean);

      var scored = [];
      for (var i = 0; i < index.length; i++) {
        var doc = index[i];
        var titleL = doc.title.toLowerCase();
        var sectionL = (doc.section || '').toLowerCase();
        var headingsL = (doc.headings || '').toLowerCase();
        var textL = (doc.text || '').toLowerCase();
        var score = 0;
        var matchedAll = true;
        for (var j = 0; j < terms.length; j++) {
          var t = terms[j];
          var hit = false;
          if (titleL.indexOf(t) !== -1) { score += titleL === t ? 30 : 14; hit = true; }
          if (sectionL.indexOf(t) !== -1) { score += 6; hit = true; }
          if (headingsL.indexOf(t) !== -1) { score += 5; hit = true; }
          if (textL.indexOf(t) !== -1) { score += 2; hit = true; }
          if (!hit) { matchedAll = false; break; }
        }
        if (matchedAll && score > 0) scored.push({ doc: doc, score: score });
      }

      scored.sort(function (a, b) { return b.score - a.score; });
      var top = scored.slice(0, 15);
      selectedIdx = top.length ? 0 : -1;

      if (!top.length) {
        drawer.innerHTML = '<div class="pagefind-ui__message">No results found for "' + escapeHtml(q) + '"</div>';
        return;
      }

      var html = '<div class="pagefind-ui__message">' + scored.length + ' result' + (scored.length === 1 ? '' : 's') + ' for "' + escapeHtml(q) + '"</div>';
      html += '<ol class="pagefind-ui__results">';
      top.forEach(function (item, idx) {
        var d = item.doc;
        var href = rootPrefix + d.path;
        html += '<li class="pagefind-ui__result' + (idx === 0 ? ' is-selected' : '') + '">';
        html += '<a class="pagefind-ui__result-link" href="' + escapeHtml(href) + '">';
        html += '<div class="pagefind-ui__result-top">';
        html += '<span class="pagefind-ui__result-title">' + highlightTerms(d.title, terms) + '</span>';
        if (d.section) html += '<span class="pagefind-ui__result-section">' + escapeHtml(d.section) + '</span>';
        html += '</div>';
        html += '<p class="pagefind-ui__result-excerpt">' + makeExcerpt(d.text, terms) + '</p>';
        html += '</a></li>';
      });
      html += '</ol>';
      drawer.innerHTML = html;
    }

    input.addEventListener('input', function () {
      renderResults(input.value);
    });

    input.addEventListener('keydown', function (e) {
      var items = drawer.querySelectorAll('.pagefind-ui__result');
      if (!items.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIdx = (selectedIdx + 1) % items.length;
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIdx = (selectedIdx - 1 + items.length) % items.length;
      } else if (e.key === 'Enter' && selectedIdx >= 0 && items[selectedIdx]) {
        e.preventDefault();
        var link = items[selectedIdx].querySelector('a');
        if (link) location.href = link.href;
        return;
      } else {
        return;
      }
      items.forEach(function (el, i) {
        el.classList.toggle('is-selected', i === selectedIdx);
      });
      items[selectedIdx]?.scrollIntoView({ block: 'nearest' });
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        input.value = '';
        renderResults('');
        input.focus();
      });
    }
  }

  function boot() {
    registerTOCElements();
    initDeadlinePills();
    initRoadmap();
    initExpressiveCode();
    initSiteSearch();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
