/* Site2TV In-Page TV Remote Spatial Navigation Engine */
(function () {
  if (window.__s2tvLoaded) return;
  window.__s2tvLoaded = true;

  var cfg = window.__S2TV_CONFIG || {};
  if (cfg.remoteNavigation === false) return;

  var IS_TOP = window === window.top;
  var FOCUSABLE_SELECTOR = [
    'a[href]',
    'button',
    'input',
    'select',
    'textarea',
    'summary',
    '[tabindex]:not([tabindex="-1"])',
    '[role="button"]',
    '[role="link"]',
    '[role="menuitem"]',
    '[role="tab"]',
    '[role="option"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="switch"]',
    '[contenteditable]:not([contenteditable="false"])',
    '[onclick]',
    'iframe'
  ].join(',');

  var NATIVE_ACTIVATE_INPUT_TYPES = {
    submit: true,
    button: true,
    reset: true,
    checkbox: true,
    radio: true
  };

  var TEXT_INPUT_TYPES = {
    text: true,
    search: true,
    email: true,
    url: true,
    password: true,
    tel: true,
    number: true
  };

  var ARROW_DIRS = {
    ArrowLeft: 'left',
    ArrowUp: 'up',
    ArrowRight: 'right',
    ArrowDown: 'down'
  };

  function matchSiteProfile(host, profilesMap) {
    if (!host || !profilesMap) return null;
    var candidate = String(host).trim().toLowerCase().replace(/\.$/, '');
    while (candidate.indexOf('.') !== -1) {
      if (profilesMap[candidate]) return profilesMap[candidate];
      var dot = candidate.indexOf('.');
      if (dot < 0 || dot + 1 >= candidate.length) break;
      candidate = candidate.slice(dot + 1);
    }
    return profilesMap[candidate] || null;
  }

  var activeProfile = matchSiteProfile(location.hostname, cfg.profiles) || cfg.profile || null;
  var engineDisabledByProfile = Boolean(activeProfile && activeProfile.disableEngine);
  var engineEnabled = !engineDisabledByProfile && !(IS_TOP && activeProfile && activeProfile.startInCursorMode);

  var cachedCandidates = null;
  var cacheInvalidTimer = null;
  var hoverTimer = null;
  var lastFocusedEl = null;
  var lastFocusedRect = null;
  var consecutiveEmptyRuns = 0;
  var emptyHintShownForUrl = '';
  var debugOverlayEl = null;
  var lastKeyName = '-';
  var lastLatencyMs = 0;

  function ensureStyle() {
    var root = document.head || document.documentElement;
    if (!root) return;
    if (document.documentElement) {
      document.documentElement.classList.toggle('site2tv-remote-active', engineEnabled);
    }
    if (document.getElementById('site2tv-remote-style')) return;
    var style = document.createElement('style');
    style.id = 'site2tv-remote-style';
    style.textContent =
      'html.site2tv-remote-active :focus,' +
      'html.site2tv-remote-active :focus-visible{' +
      'outline:3px solid #3B82F6 !important;' +
      'outline-offset:2px !important;' +
      'border-radius:inherit;' +
      '}' +
      'html.site2tv-remote-active *{' +
      'scroll-margin:48px;' +
      '}' +
      '#site2tv-cursor-toast{' +
      'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);' +
      'z-index:2147483647;padding:10px 16px;border-radius:999px;' +
      'background:rgba(15,23,42,0.92);color:#F8FAFC;' +
      'font:600 13px/1.3 sans-serif;border:1px solid rgba(148,163,184,0.35);' +
      'box-shadow:0 8px 24px rgba(0,0,0,0.35);pointer-events:none;' +
      'opacity:0;transition:opacity 180ms ease;' +
      '}' +
      '#site2tv-debug-overlay{' +
      'position:fixed;top:12px;right:12px;z-index:2147483647;' +
      'padding:8px 11px;border-radius:8px;max-width:320px;' +
      'background:rgba(15,23,42,0.88);color:#E2E8F0;' +
      'font:500 11px/1.4 monospace;border:1px solid rgba(59,130,246,0.5);' +
      'pointer-events:none;white-space:pre-wrap;word-break:break-all;' +
      '}';
    root.appendChild(style);
  }

  function describeEl(el) {
    if (!el || !el.tagName) return 'none';
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    else if (typeof el.className === 'string' && el.className.trim()) {
      s += '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.');
    }
    return s;
  }

  function updateDebugOverlay() {
    if (!cfg.debug || !IS_TOP) return;
    var root = document.body || document.documentElement;
    if (!root) return;
    if (!debugOverlayEl || !debugOverlayEl.isConnected) {
      debugOverlayEl = document.createElement('div');
      debugOverlayEl.id = 'site2tv-debug-overlay';
      root.appendChild(debugOverlayEl);
    }
    var count = cachedCandidates ? cachedCandidates.length : 0;
    debugOverlayEl.textContent =
      'Key: ' + lastKeyName +
      ' | Focus: ' + describeEl(document.activeElement) +
      '\nLatency: ' + lastLatencyMs.toFixed(2) + ' ms | Candidates: ' + count;
  }

  function showCursorToast() {
    if (!IS_TOP) {
      try {
        window.top.postMessage({ s2tv: 'showCursorToast' }, '*');
      } catch (e) {}
      return;
    }
    if (emptyHintShownForUrl === location.href) return;
    emptyHintShownForUrl = location.href;
    ensureStyle();
    var root = document.body || document.documentElement;
    if (!root) return;
    var existing = document.getElementById('site2tv-cursor-toast');
    if (existing) existing.remove();
    var toast = document.createElement('div');
    toast.id = 'site2tv-cursor-toast';
    toast.textContent = 'Press Menu for mouse cursor';
    root.appendChild(toast);
    requestAnimationFrame(function () {
      toast.style.opacity = '1';
    });
    setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () {
        if (toast.isConnected) toast.remove();
      }, 220);
    }, 3200);
  }

  function invalidateCache() {
    cachedCandidates = null;
  }

  function scheduleCacheInvalidation() {
    if (cacheInvalidTimer) return;
    cacheInvalidTimer = setTimeout(function () {
      cacheInvalidTimer = null;
      cachedCandidates = null;
    }, 80);
  }

  function matchesSelectorList(el, selectors) {
    if (!selectors || !selectors.length) return false;
    for (var i = 0; i < selectors.length; i++) {
      try {
        if (el.matches(selectors[i])) return true;
      } catch (e) {}
    }
    return false;
  }

  function getActiveModalRoot() {
    var modals = document.querySelectorAll('dialog[open], [aria-modal="true"]');
    for (var i = modals.length - 1; i >= 0; i--) {
      var m = modals[i];
      try {
        var cs = getComputedStyle(m);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
        var r = m.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) return m;
      } catch (e) {}
    }
    return null;
  }

  function isElementHiddenOrDisabled(el) {
    if (!el || !el.isConnected) return true;
    if (el.disabled || el.hidden) return true;
    if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'hidden') return true;
    if (el.getAttribute('aria-disabled') === 'true') return true;
    if (el.closest && el.closest('[hidden],[inert],[aria-hidden="true"]')) return true;
    if (el.id === 'site2tv-debug-overlay' || el.id === 'site2tv-cursor-toast') return true;
    if (activeProfile && matchesSelectorList(el, activeProfile.ignore)) return true;
    try {
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return true;
    } catch (e) {
      return true;
    }
    return false;
  }

  function hasInteractiveAncestor(el) {
    var p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      try {
        if (p.matches(FOCUSABLE_SELECTOR)) return true;
      } catch (e) {}
      p = p.parentElement;
    }
    return false;
  }

  function collectFromRoot(root, out, seen) {
    if (!root) return;
    var walker;
    try {
      walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, null);
    } catch (e) {
      return;
    }
    var node = root.nodeType === 1 ? root : walker.nextNode();
    while (node) {
      if (!seen.has(node)) {
        var matched = false;
        try {
          matched = node.matches && node.matches(FOCUSABLE_SELECTOR);
        } catch (e) {}
        if (!matched) {
          try {
            if (getComputedStyle(node).cursor === 'pointer' && !hasInteractiveAncestor(node)) {
              matched = true;
            }
          } catch (e) {}
        }
        if (matched && !isElementHiddenOrDisabled(node)) {
          seen.add(node);
          out.push(node);
        }
      }
      if (node.shadowRoot) {
        collectFromRoot(node.shadowRoot, out, seen);
      }
      node = walker.nextNode();
    }
  }

  function getCandidates() {
    var modalRoot = getActiveModalRoot();
    if (!modalRoot && cachedCandidates) {
      // Prune disconnected nodes quickly without full tree walk
      var alive = [];
      for (var i = 0; i < cachedCandidates.length; i++) {
        if (cachedCandidates[i].isConnected) alive.push(cachedCandidates[i]);
      }
      cachedCandidates = alive;
      return cachedCandidates;
    }
    var scope = modalRoot || document.body || document.documentElement;
    if (!scope) return [];
    var out = [];
    var seen = new Set();
    collectFromRoot(scope, out, seen);
    if (!modalRoot) {
      cachedCandidates = out;
    }
    return out;
  }

  function deepElementFromPoint(x, y) {
    var doc = document;
    var hit = doc.elementFromPoint(x, y);
    while (hit && hit.shadowRoot && hit.shadowRoot.elementFromPoint) {
      var inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  }

  function isOccluded(el, rect) {
    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    if (cx < 0 || cy < 0 || cx >= vw || cy >= vh) {
      // Off-viewport candidates cannot be tested via elementFromPoint yet
      return false;
    }
    var hit = deepElementFromPoint(cx, cy);
    if (!hit) return false;
    if (hit === el || el.contains(hit)) return false;
    if (hit.tagName === 'LABEL' && hit.control === el) return false;
    // Allow clicks on parent container if hit is inside an SVG/span inside el already checked; skip modal backdrops covering lower elements
    return true;
  }

  function isOversizedWrapper(el, rect, vw, vh) {
    if (el.tagName === 'VIDEO' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'IFRAME') {
      return false;
    }
    return rect.width > vw * 0.94 && rect.height > vh * 0.88;
  }

  function scoreCandidate(curRect, candRect, dir, el) {
    var cx = curRect.left + curRect.width / 2;
    var cy = curRect.top + curRect.height / 2;
    var tx = candRect.left + candRect.width / 2;
    var ty = candRect.top + candRect.height / 2;
    var dx = tx - cx;
    var dy = ty - cy;

    if (dir === 'right' && (dx <= 2 || candRect.right <= curRect.left + 2)) return Infinity;
    if (dir === 'left' && (dx >= -2 || candRect.left >= curRect.right - 2)) return Infinity;
    if (dir === 'down' && (dy <= 2 || candRect.bottom <= curRect.top + 2)) return Infinity;
    if (dir === 'up' && (dy >= -2 || candRect.top >= curRect.bottom - 2)) return Infinity;

    var primaryGap;
    var orthoDist;
    var overlap = 0;

    if (dir === 'left' || dir === 'right') {
      primaryGap = dir === 'right' ? Math.max(0, candRect.left - curRect.right) : Math.max(0, curRect.left - candRect.right);
      var yOverlap = Math.min(curRect.bottom, candRect.bottom) - Math.max(curRect.top, candRect.top);
      if (yOverlap > 0) {
        overlap = Math.min(1, yOverlap / Math.max(1, Math.min(curRect.height, candRect.height)));
        orthoDist = 0;
      } else {
        orthoDist = candRect.top > curRect.bottom ? candRect.top - curRect.bottom : curRect.top - candRect.bottom;
      }
      primaryGap = primaryGap * 0.7 + Math.abs(dx) * 0.3;
    } else {
      primaryGap = dir === 'down' ? Math.max(0, candRect.top - curRect.bottom) : Math.max(0, curRect.top - candRect.bottom);
      var xOverlap = Math.min(curRect.right, candRect.right) - Math.max(curRect.left, candRect.left);
      if (xOverlap > 0) {
        overlap = Math.min(1, xOverlap / Math.max(1, Math.min(curRect.width, candRect.width)));
        orthoDist = 0;
      } else {
        orthoDist = candRect.left > curRect.right ? candRect.left - curRect.right : curRect.left - candRect.right;
      }
      primaryGap = primaryGap * 0.7 + Math.abs(dy) * 0.3;
    }

    var overlapBonus = overlap * 42;
    var preferBonus = activeProfile && matchesSelectorList(el, activeProfile.prefer) ? 35 : 0;
    return primaryGap + orthoDist * 2.5 - overlapBonus - preferBonus;
  }

  function findDeepActiveElement() {
    var active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function dispatchPointerHoverEvents(prevEl, nextEl, rect) {
    var cx = rect ? rect.left + rect.width / 2 : 0;
    var cy = rect ? rect.top + rect.height / 2 : 0;
    if (prevEl && prevEl !== nextEl && prevEl.isConnected) {
      try {
        prevEl.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, cancelable: true }));
        prevEl.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true }));
        prevEl.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, cancelable: false }));
      } catch (e) {}
    }
    if (nextEl && nextEl.isConnected) {
      try {
        nextEl.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
        nextEl.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
        nextEl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, cancelable: false, clientX: cx, clientY: cy }));
      } catch (e) {}
    }
  }

  /**
   * Bridge calls bubble step-by-step through parent iframes so only window.top applies
   * visualViewport offset/scale and devicePixelRatio before calling Site2TVNative.
   */
  function sendBridge(fn, cssX, cssY) {
    if (IS_TOP) {
      var vv = window.visualViewport;
      var scale = vv && vv.scale ? vv.scale : 1;
      var offX = vv ? vv.offsetLeft : 0;
      var offY = vv ? vv.offsetTop : 0;
      var dpr = window.devicePixelRatio || 1;
      var viewX = (cssX - offX) * scale * dpr;
      var viewY = (cssY - offY) * scale * dpr;
      try {
        if (window.Site2TVNative && typeof window.Site2TVNative[fn] === 'function') {
          window.Site2TVNative[fn](viewX, viewY);
        }
      } catch (e) {}
      return;
    }
    try {
      window.parent.postMessage({ s2tv: 'bridgeUp', fn: fn, cssX: cssX, cssY: cssY }, '*');
    } catch (e) {}
  }

  function focusElement(el, rect) {
    if (!el) return;
    var prev = lastFocusedEl;
    if (!el.hasAttribute('tabindex') && el.tagName !== 'A' && el.tagName !== 'BUTTON' && el.tagName !== 'INPUT' && el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA' && el.tagName !== 'SUMMARY' && el.tagName !== 'IFRAME') {
      el.setAttribute('tabindex', '-1');
    }
    try {
      el.focus({ preventScroll: true });
    } catch (e) {}
    try {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    } catch (e) {}

    var newRect = rect || el.getBoundingClientRect();
    lastFocusedEl = el;
    lastFocusedRect = newRect;
    consecutiveEmptyRuns = 0;

    dispatchPointerHoverEvents(prev, el, newRect);

    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = setTimeout(function () {
      if (!el.isConnected) return;
      var r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        sendBridge('hover', r.left + r.width / 2, r.top + r.height / 2);
      }
    }, 120);
  }

  function findFirstInView(items, vw, vh) {
    var best = null;
    var bestScore = Infinity;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item.rect.bottom <= 0 || item.rect.top >= vh || item.rect.right <= 0 || item.rect.left >= vw) continue;
      if (isOccluded(item.el, item.rect)) continue;
      var s = Math.max(0, item.rect.top) * 2 + Math.max(0, item.rect.left);
      if (s < bestScore) {
        bestScore = s;
        best = item;
      }
    }
    if (best) return best;
    for (var j = 0; j < items.length; j++) {
      if (!isOccluded(items[j].el, items[j].rect)) return items[j];
    }
    return null;
  }

  function buildBatchedItems(candidates, excludeEl) {
    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    // Batch all layout reads before any writes
    var rects = new Array(candidates.length);
    for (var i = 0; i < candidates.length; i++) {
      rects[i] = candidates[i].getBoundingClientRect();
    }
    var items = [];
    for (var j = 0; j < candidates.length; j++) {
      var el = candidates[j];
      if (el === excludeEl) continue;
      var r = rects[j];
      if (r.width < 4 || r.height < 4) continue;
      if (isOversizedWrapper(el, r, vw, vh)) continue;
      items.push({ el: el, rect: r });
    }
    return items;
  }

  function enterChildFrame(iframeEl, iframeRect, dir, fromRect) {
    try {
      iframeEl.focus({ preventScroll: true });
      iframeEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
      var originRect = {
        left: fromRect.left - iframeRect.left,
        right: fromRect.right - iframeRect.left,
        top: fromRect.top - iframeRect.top,
        bottom: fromRect.bottom - iframeRect.top,
        width: fromRect.width,
        height: fromRect.height
      };
      iframeEl.contentWindow.postMessage({ s2tv: 'enter', dir: dir, originRect: originRect }, '*');
      return true;
    } catch (e) {
      return false;
    }
  }

  function findBestInDirection(items, curRect, dir, excludeIframe) {
    var scored = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (excludeIframe && item.el === excludeIframe) continue;
      var s = scoreCandidate(curRect, item.rect, dir, item.el);
      if (s < Infinity) {
        scored.push({ el: item.el, rect: item.rect, score: s });
      }
    }
    scored.sort(function (a, b) {
      return a.score - b.score;
    });
    for (var j = 0; j < scored.length; j++) {
      if (!isOccluded(scored[j].el, scored[j].rect)) {
        return scored[j];
      }
    }
    return null;
  }

  function canScrollInDir(el, dir) {
    if (!el) return false;
    if (el === document.documentElement || el === document.body) {
      var se = document.scrollingElement || document.documentElement;
      if (dir === 'down') return se.scrollTop + window.innerHeight < se.scrollHeight - 2;
      if (dir === 'up') return se.scrollTop > 2;
      if (dir === 'right') return se.scrollLeft + window.innerWidth < se.scrollWidth - 2;
      if (dir === 'left') return se.scrollLeft > 2;
      return false;
    }
    try {
      var cs = getComputedStyle(el);
      if (dir === 'down' || dir === 'up') {
        if (cs.overflowY !== 'auto' && cs.overflowY !== 'scroll') return false;
        return dir === 'down'
          ? el.scrollTop + el.clientHeight < el.scrollHeight - 2
          : el.scrollTop > 2;
      } else {
        if (cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') return false;
        return dir === 'right'
          ? el.scrollLeft + el.clientWidth < el.scrollWidth - 2
          : el.scrollLeft > 2;
      }
    } catch (e) {
      return false;
    }
  }

  function findScrollableAncestor(startEl, dir) {
    var p = startEl ? startEl.parentElement : null;
    while (p && p !== document.documentElement) {
      if (canScrollInDir(p, dir)) return p;
      p = p.parentElement;
    }
    var root = document.scrollingElement || document.documentElement;
    return canScrollInDir(root, dir) ? root : null;
  }

  function scrollContainerStep(container, dir) {
    var isDoc = container === document.scrollingElement || container === document.documentElement || container === document.body;
    var vw = isDoc ? (window.innerWidth || 1280) : container.clientWidth;
    var vh = isDoc ? (window.innerHeight || 720) : container.clientHeight;
    var dx = 0;
    var dy = 0;
    if (dir === 'down') dy = Math.round(vh * 0.6);
    else if (dir === 'up') dy = -Math.round(vh * 0.6);
    else if (dir === 'right') dx = Math.round(vw * 0.6);
    else if (dir === 'left') dx = -Math.round(vw * 0.6);
    if (isDoc) {
      window.scrollBy(dx, dy);
    } else {
      container.scrollBy(dx, dy);
    }
  }

  function shouldTextInputKeepArrow(el, dir) {
    if (!el || !el.tagName) return false;
    if (el.tagName === 'TEXTAREA') {
      if (dir === 'left') return typeof el.selectionStart === 'number' && el.selectionStart > 0;
      if (dir === 'right') return typeof el.selectionEnd === 'number' && el.selectionEnd < (el.value || '').length;
      if (dir === 'up' || dir === 'down') {
        var val = el.value || '';
        if (val.indexOf('\n') === -1 && val.indexOf('\r') === -1) return false;
        var pos = typeof el.selectionStart === 'number' ? el.selectionStart : 0;
        if (dir === 'up') return val.slice(0, pos).indexOf('\n') !== -1;
        return val.slice(pos).indexOf('\n') !== -1;
      }
      return false;
    }
    if (el.tagName === 'INPUT') {
      var type = (el.type || 'text').toLowerCase();
      if (type === 'range') return dir === 'left' || dir === 'right';
      if (TEXT_INPUT_TYPES[type]) {
        if (dir === 'left') return typeof el.selectionStart === 'number' && el.selectionStart > 0;
        if (dir === 'right') return typeof el.selectionEnd === 'number' && el.selectionEnd < (el.value || '').length;
      }
    }
    return false;
  }

  function stepNavigate(dir, customOriginRect, excludeIframe) {
    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    var candidates = getCandidates();
    var active = customOriginRect ? null : findDeepActiveElement();
    if (active === document.body || active === document.documentElement) active = null;

    var items = buildBatchedItems(candidates, active);
    if (!items.length) {
      consecutiveEmptyRuns++;
      if (IS_TOP && consecutiveEmptyRuns >= 2) {
        showCursorToast();
      }
      if (!IS_TOP && customOriginRect === undefined) {
        try {
          window.parent.postMessage({ s2tv: 'edge', dir: dir, rect: { left: 0, top: 0, right: vw, bottom: vh, width: vw, height: vh } }, '*');
        } catch (e) {}
      }
      return false;
    }

    if (!customOriginRect && (!active || isElementHiddenOrDisabled(active))) {
      var first = findFirstInView(items, vw, vh);
      if (first) {
        focusElement(first.el, first.rect);
        return true;
      }
    }

    var curRect = customOriginRect || (active ? active.getBoundingClientRect() : lastFocusedRect) || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    var best = findBestInDirection(items, curRect, dir, excludeIframe);
    if (best) {
      if (best.el.tagName === 'IFRAME' && best.el.contentWindow) {
        if (enterChildFrame(best.el, best.rect, dir, curRect)) {
          return true;
        }
      }
      focusElement(best.el, best.rect);
      return true;
    }

    var scroller = findScrollableAncestor(active, dir);
    if (scroller) {
      scrollContainerStep(scroller, dir);
      requestAnimationFrame(function () {
        var afterItems = buildBatchedItems(getCandidates(), active);
        var nextOrigin = active && active.isConnected ? active.getBoundingClientRect() : curRect;
        var nextBest = findBestInDirection(afterItems, nextOrigin, dir, excludeIframe);
        if (nextBest) {
          if (nextBest.el.tagName === 'IFRAME' && nextBest.el.contentWindow) {
            if (enterChildFrame(nextBest.el, nextBest.rect, dir, nextOrigin)) return;
          }
          focusElement(nextBest.el, nextBest.rect);
        }
        updateDebugOverlay();
      });
      return true;
    }

    // Reached edge of this frame: hand back to parent frame if inside an iframe
    if (!IS_TOP) {
      try {
        window.parent.postMessage({ s2tv: 'edge', dir: dir, rect: curRect }, '*');
        return true;
      } catch (e) {}
    }
    return false;
  }

  function findTargetMedia() {
    var fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) {
      if (fs.tagName === 'VIDEO' || fs.tagName === 'AUDIO') return fs;
      var innerMedia = fs.querySelector && fs.querySelector('video,audio');
      if (innerMedia) return innerMedia;
    }
    var media = Array.from(document.querySelectorAll('video,audio'));
    for (var i = 0; i < media.length; i++) {
      if (!media[i].paused) return media[i];
    }
    var best = null;
    var bestArea = 0;
    for (var j = 0; j < media.length; j++) {
      var r = media[j].getBoundingClientRect();
      var area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = media[j];
      }
    }
    return best || media[0] || null;
  }

  function handleMediaAction(action) {
    var m = findTargetMedia();
    if (!m) return false;
    try {
      if (action === 'playPause') {
        if (m.paused) m.play().catch(function () {});
        else m.pause();
        return true;
      }
      if (action === 'play') { m.play().catch(function () {}); return true; }
      if (action === 'pause') { m.pause(); return true; }
      if (action === 'ff') {
        m.currentTime = Math.min(isFinite(m.duration) ? m.duration : 1e9, (m.currentTime || 0) + 10);
        return true;
      }
      if (action === 'rew') {
        m.currentTime = Math.max(0, (m.currentTime || 0) - 10);
        return true;
      }
      if (action === 'volUp') {
        m.muted = false;
        m.volume = Math.min(1, (m.volume || 0) + 0.15);
        return true;
      }
      if (action === 'volDown') {
        m.volume = Math.max(0, (m.volume || 0) - 0.15);
        return true;
      }
    } catch (e) {}
    return false;
  }

  function isNativelyActivatable(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    if (tag === 'A' && el.hasAttribute('href')) return true;
    if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'SUMMARY') return true;
    if (tag === 'INPUT') {
      var t = (el.type || 'text').toLowerCase();
      return Boolean(NATIVE_ACTIVATE_INPUT_TYPES[t]);
    }
    return false;
  }

  function isTextEditable(el) {
    if (!el || !el.tagName) return false;
    if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
    if (el.tagName === 'INPUT') {
      var t = (el.type || 'text').toLowerCase();
      return !NATIVE_ACTIVATE_INPUT_TYPES[t] && t !== 'hidden';
    }
    return false;
  }

  function handleEnterKey(e) {
    var active = findDeepActiveElement();
    if (!active || active === document.body || active === document.documentElement) {
      var first = findFirstInView(buildBatchedItems(getCandidates(), null), window.innerWidth || 1280, window.innerHeight || 720);
      if (first) {
        focusElement(first.el, first.rect);
        active = first.el;
      } else {
        return;
      }
    }

    // 1. Natively activatable controls: do NOT call preventDefault so browser performs trusted action
    if (isNativelyActivatable(active)) {
      return;
    }

    // 2. Text inputs / textareas / contenteditable: focus + open Android TV soft keyboard
    if (isTextEditable(active)) {
      try { active.focus(); } catch (err) {}
      try {
        if (window.Site2TVNative && window.Site2TVNative.showKeyboard) {
          window.Site2TVNative.showKeyboard();
        }
      } catch (err) {}
      return;
    }

    // 3. Direct <video>/<audio> element: toggle playback cleanly
    if (active.tagName === 'VIDEO' || active.tagName === 'AUDIO') {
      e.preventDefault();
      if (active.paused) active.play().catch(function () {});
      else active.pause();
      return;
    }

    // 4. Custom interactive elements (div[onclick], role=button, cards, custom player buttons):
    // dispatch a genuine Android touch tap via Site2TVNative so fullscreen + unmuted video unlock work on first press
    e.preventDefault();
    var rect = active.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      sendBridge('tap', rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
  }

  // Listen in BUBBLE phase so site-native key handlers (YouTube TV, Jellyfin, Plex, games) run first
  window.addEventListener(
    'keydown',
    function (e) {
      if (!engineEnabled) return;
      if (e.defaultPrevented) return;

      if (e.key === 'Enter') {
        lastKeyName = 'Enter';
        var t0 = performance.now();
        handleEnterKey(e);
        lastLatencyMs = performance.now() - t0;
        updateDebugOverlay();
        return;
      }

      var dir = ARROW_DIRS[e.key];
      if (!dir) return;

      var active = findDeepActiveElement();
      if (shouldTextInputKeepArrow(active, dir)) {
        return;
      }

      e.preventDefault();
      lastKeyName = e.key + (e.repeat ? ' (rep)' : '');
      var start = performance.now();
      stepNavigate(dir);
      lastLatencyMs = performance.now() - start;
      updateDebugOverlay();
    },
    false
  );

  // Cross-frame spatial navigation & coordinate bridge messaging
  window.addEventListener('message', function (e) {
    var msg = e.data;
    if (!msg || typeof msg !== 'object' || !msg.s2tv) return;

    if (msg.s2tv === 'toggle') {
      engineEnabled = Boolean(msg.enabled) && !engineDisabledByProfile;
      ensureStyle();
      var frames = document.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) {
        try {
          frames[i].contentWindow.postMessage({ s2tv: 'toggle', enabled: engineEnabled }, '*');
        } catch (err) {}
      }
      return;
    }

    if (msg.s2tv === 'showCursorToast' && IS_TOP) {
      showCursorToast();
      return;
    }

    if (msg.s2tv === 'bridgeUp') {
      var srcIframe = null;
      var allIframes = document.querySelectorAll('iframe');
      for (var k = 0; k < allIframes.length; k++) {
        if (allIframes[k].contentWindow === e.source) {
          srcIframe = allIframes[k];
          break;
        }
      }
      if (!srcIframe) return;
      var ir = srcIframe.getBoundingClientRect();
      var nextX = msg.cssX + ir.left + (srcIframe.clientLeft || 0);
      var nextY = msg.cssY + ir.top + (srcIframe.clientTop || 0);
      sendBridge(msg.fn, nextX, nextY);
      return;
    }

    if (!engineEnabled) return;

    if (msg.s2tv === 'enter') {
      try { window.focus(); } catch (err) {}
      var vw = window.innerWidth || 1280;
      var vh = window.innerHeight || 720;
      var or = msg.originRect || { left: 0, top: 0, right: vw, bottom: vh, width: vw, height: vh };
      var entryRect;
      if (msg.dir === 'right') entryRect = { left: -2, right: 0, top: or.top, bottom: or.bottom, width: 2, height: or.height };
      else if (msg.dir === 'left') entryRect = { left: vw, right: vw + 2, top: or.top, bottom: or.bottom, width: 2, height: or.height };
      else if (msg.dir === 'down') entryRect = { left: or.left, right: or.right, top: -2, bottom: 0, width: or.width, height: 2 };
      else entryRect = { left: or.left, right: or.right, top: vh, bottom: vh + 2, width: or.width, height: 2 };

      var items = buildBatchedItems(getCandidates(), null);
      var target = findBestInDirection(items, entryRect, msg.dir, null);
      if (target) {
        if (target.el.tagName === 'IFRAME' && target.el.contentWindow) {
          if (enterChildFrame(target.el, target.rect, msg.dir, entryRect)) return;
        }
        focusElement(target.el, target.rect);
      } else if (!IS_TOP) {
        // Nothing focusable inside this iframe on entry side: bounce past it in parent
        try {
          window.parent.postMessage({ s2tv: 'edge', dir: msg.dir, rect: { left: 0, top: 0, right: vw, bottom: vh, width: vw, height: vh } }, '*');
        } catch (err) {}
      }
      return;
    }

    if (msg.s2tv === 'edge') {
      var childFrame = null;
      var iframes = document.querySelectorAll('iframe');
      for (var f = 0; f < iframes.length; f++) {
        if (iframes[f].contentWindow === e.source) {
          childFrame = iframes[f];
          break;
        }
      }
      if (!childFrame) return;
      var fr = childFrame.getBoundingClientRect();
      var r = msg.rect || { left: 0, top: 0, right: fr.width, bottom: fr.height, width: fr.width, height: fr.height };
      var parentOrigin = {
        left: fr.left + (childFrame.clientLeft || 0) + r.left,
        top: fr.top + (childFrame.clientTop || 0) + r.top,
        right: fr.left + (childFrame.clientLeft || 0) + r.right,
        bottom: fr.top + (childFrame.clientTop || 0) + r.bottom,
        width: r.width,
        height: r.height
      };
      var tEdge = performance.now();
      stepNavigate(msg.dir, parentOrigin, childFrame);
      lastKeyName = 'edge:' + msg.dir;
      lastLatencyMs = performance.now() - tEdge;
      updateDebugOverlay();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureStyle);
  } else {
    ensureStyle();
  }

  try {
    var mutRoot = document.documentElement;
    if (mutRoot && 'MutationObserver' in window) {
      new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var t = mutations[i].target;
          if (t && (t.id === 'site2tv-debug-overlay' || t.id === 'site2tv-cursor-toast')) return;
        }
        scheduleCacheInvalidation();
      }).observe(mutRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'inert', 'open', 'aria-modal', 'aria-hidden', 'style', 'class'] });
    }
  } catch (e) {}

  window.addEventListener('scroll', invalidateCache, { passive: true });
  window.addEventListener('resize', invalidateCache, { passive: true });

  window.__s2tv = {
    isEnabled: function () {
      return engineEnabled;
    },
    setEnabled: function (on) {
      engineEnabled = Boolean(on) && !engineDisabledByProfile;
      ensureStyle();
      var frames = document.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) {
        try {
          frames[i].contentWindow.postMessage({ s2tv: 'toggle', enabled: engineEnabled }, '*');
        } catch (err) {}
      }
    },
    media: handleMediaAction,
    scrollPage: function (factor) {
      var vh = window.innerHeight || 720;
      window.scrollBy({ top: vh * factor, behavior: 'smooth' });
      return true;
    }
  };
})();
