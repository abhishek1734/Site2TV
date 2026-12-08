package com.site2tv.template

import android.webkit.WebView

/**
 * Spatial TV remote D-pad focus engine, media-key controller, and page-scroll helper for WebView.
 */
object RemoteNav {

    val INJECT_JS: String = """
        (function() {
          try {
            if (!document.getElementById('site2tv-remote-style')) {
              var st = document.createElement('style');
              st.id = 'site2tv-remote-style';
              st.textContent = [
                'body.site2tv-remote-on [data-s2tv-focus="1"]',
                'body.site2tv-remote-on a:focus-visible',
                'body.site2tv-remote-on button:focus-visible',
                'body.site2tv-remote-on input:focus-visible',
                'body.site2tv-remote-on [tabindex]:focus-visible'
              ].join(',') + '{' +
                'outline:3px solid #3B82F6 !important;' +
                'outline-offset:3px !important;' +
                'box-shadow:0 0 0 6px rgba(59,130,246,0.28) !important;' +
                'border-radius:6px;' +
              '}';
              (document.head || document.documentElement).appendChild(st);
            }

            if (document.body) {
              document.body.classList.add('site2tv-remote-on');
            }

            if (window.__site2tvNav) return;

            var FOCUS_ATTR = 'data-s2tv-focus';
            var currentEl = null;

            function isVisible(el) {
              if (!el || !el.isConnected) return false;
              if (el.closest && el.closest('[aria-hidden="true"],[hidden],[inert]')) return false;
              var cs = getComputedStyle(el);
              if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
              var r = el.getBoundingClientRect();
              if (r.width < 6 || r.height < 6) return false;
              var vw = window.innerWidth || 1280;
              var vh = window.innerHeight || 720;
              // Skip giant page-sized wrapper containers
              if (r.width > vw * 0.94 && r.height > vh * 0.88 && el.tagName !== 'VIDEO') return false;
              return true;
            }

            function isCandidate(el) {
              if (!el || el.nodeType !== 1) return false;
              var tag = el.tagName;
              if (tag === 'A' && el.hasAttribute('href')) return true;
              if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'SUMMARY') return !el.disabled;
              if (tag === 'INPUT') return el.type !== 'hidden' && !el.disabled;
              if (tag === 'VIDEO' && el.controls) return true;
              var role = el.getAttribute('role');
              if (role === 'button' || role === 'link' || role === 'tab' || role === 'menuitem' || role === 'checkbox' || role === 'switch') return true;
              if (el.hasAttribute('onclick')) return true;
              var ti = el.getAttribute('tabindex');
              if (ti !== null && ti !== '-1') return true;
              try {
                if (getComputedStyle(el).cursor === 'pointer') {
                  var p = el.parentElement;
                  if (p && p.closest && p.closest('a[href],button,[role="button"],[role="link"],[onclick]')) {
                    return false;
                  }
                  return true;
                }
              } catch (e) {}
              return false;
            }

            function getCandidates() {
              var all = document.querySelectorAll(
                'a[href],button,input,select,textarea,summary,video[controls],[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="switch"],[onclick],[tabindex],[class*="card"],[class*="item"]'
              );
              var list = [];
              var seen = new Set();
              for (var i = 0; i < all.length; i++) {
                var el = all[i];
                if (seen.has(el)) continue;
                if (!isCandidate(el)) continue;
                if (!isVisible(el)) continue;
                seen.add(el);
                list.push(el);
              }
              return list;
            }

            function setFocus(el) {
              if (currentEl && currentEl !== el) {
                currentEl.removeAttribute(FOCUS_ATTR);
              }
              var prev = document.querySelectorAll('[' + FOCUS_ATTR + ']');
              for (var i = 0; i < prev.length; i++) {
                if (prev[i] !== el) prev[i].removeAttribute(FOCUS_ATTR);
              }
              currentEl = el;
              if (!el) return;
              el.setAttribute(FOCUS_ATTR, '1');
              try {
                if (!el.hasAttribute('tabindex') && el.tagName !== 'A' && el.tagName !== 'BUTTON' && el.tagName !== 'INPUT' && el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA') {
                  el.setAttribute('tabindex', '-1');
                }
                el.focus({ preventScroll: true });
              } catch (e) {}
              try {
                el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
              } catch (e) {
                el.scrollIntoView(false);
              }
            }

            function inViewport(r) {
              var vw = window.innerWidth || 1280;
              var vh = window.innerHeight || 720;
              return r.bottom > -20 && r.top < vh + 20 && r.right > -20 && r.left < vw + 20;
            }

            function pickFirstVisible(candidates) {
              var best = null;
              var bestScore = Infinity;
              for (var i = 0; i < candidates.length; i++) {
                var r = candidates[i].getBoundingClientRect();
                if (!inViewport(r)) continue;
                var score = Math.max(0, r.top) * 2 + Math.max(0, r.left);
                if (score < bestScore) {
                  bestScore = score;
                  best = candidates[i];
                }
              }
              return best || candidates[0] || null;
            }

            function scoreCandidate(curRect, candRect, dir) {
              var cx = curRect.left + curRect.width / 2;
              var cy = curRect.top + curRect.height / 2;
              var tx = candRect.left + candRect.width / 2;
              var ty = candRect.top + candRect.height / 2;
              var dx = tx - cx;
              var dy = ty - cy;

              if (dir === 'right' && (dx <= 4 || candRect.right <= curRect.left + 4)) return Infinity;
              if (dir === 'left' && (dx >= -4 || candRect.left >= curRect.right - 4)) return Infinity;
              if (dir === 'down' && (dy <= 4 || candRect.bottom <= curRect.top + 4)) return Infinity;
              if (dir === 'up' && (dy >= -4 || candRect.top >= curRect.bottom - 4)) return Infinity;

              if (dir === 'left' || dir === 'right') {
                var primary = Math.abs(dx);
                var overlapY = Math.min(curRect.bottom, candRect.bottom) - Math.max(curRect.top, candRect.top);
                var crossPenalty = overlapY > 4 ? 0 : Math.abs(dy) * 2.6;
                return primary + crossPenalty;
              } else {
                var primaryY = Math.abs(dy);
                var overlapX = Math.min(curRect.right, candRect.right) - Math.max(curRect.left, candRect.left);
                var crossPenaltyX = overlapX > 4 ? 0 : Math.abs(dx) * 2.6;
                return primaryY + crossPenaltyX;
              }
            }

            function shouldLetInputHandleArrow(el, dir) {
              if (!el) return false;
              var tag = el.tagName;
              if (tag === 'TEXTAREA') return true;
              if (tag === 'INPUT') {
                var t = (el.type || 'text').toLowerCase();
                if (t === 'range') return dir === 'left' || dir === 'right';
                if (t === 'text' || t === 'search' || t === 'email' || t === 'url' || t === 'password' || t === 'number') {
                  if (dir === 'left') {
                    return typeof el.selectionStart === 'number' && el.selectionStart > 0;
                  }
                  if (dir === 'right') {
                    return typeof el.selectionEnd === 'number' && el.selectionEnd < (el.value || '').length;
                  }
                }
              }
              return false;
            }

            function findTargetVideo() {
              var videos = Array.from(document.querySelectorAll('video'));
              for (var i = 0; i < videos.length; i++) {
                if (!videos[i].paused) return videos[i];
              }
              var best = null;
              var bestArea = 0;
              for (var j = 0; j < videos.length; j++) {
                var r = videos[j].getBoundingClientRect();
                var area = r.width * r.height;
                if (area > bestArea) {
                  bestArea = area;
                  best = videos[j];
                }
              }
              return best;
            }

            window.__site2tvNav = {
              setEnabled: function(on) {
                if (document.body) {
                  document.body.classList.toggle('site2tv-remote-on', !!on);
                }
                if (!on && currentEl) {
                  currentEl.removeAttribute(FOCUS_ATTR);
                }
              },
              move: function(dir) {
                if (document.body && !document.body.classList.contains('site2tv-remote-on')) {
                  document.body.classList.add('site2tv-remote-on');
                }
                var active = (currentEl && currentEl.isConnected) ? currentEl : (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
                if (shouldLetInputHandleArrow(active, dir)) return false;

                var candidates = getCandidates();
                if (!candidates.length) {
                  if (dir === 'down') window.scrollBy({ top: (window.innerHeight || 720) * 0.45, behavior: 'smooth' });
                  else if (dir === 'up') window.scrollBy({ top: -(window.innerHeight || 720) * 0.45, behavior: 'smooth' });
                  return true;
                }

                if (!active || !isVisible(active)) {
                  setFocus(pickFirstVisible(candidates));
                  return true;
                }

                var curRect = active.getBoundingClientRect();
                var best = null;
                var bestScore = Infinity;
                for (var i = 0; i < candidates.length; i++) {
                  if (candidates[i] === active) continue;
                  var r = candidates[i].getBoundingClientRect();
                  var s = scoreCandidate(curRect, r, dir);
                  if (s < bestScore) {
                    bestScore = s;
                    best = candidates[i];
                  }
                }

                if (best) {
                  setFocus(best);
                  return true;
                }

                // Nothing further in that direction; scroll smoothly if vertical
                var step = (window.innerHeight || 720) * 0.5;
                if (dir === 'down') {
                  window.scrollBy({ top: step, behavior: 'smooth' });
                } else if (dir === 'up') {
                  window.scrollBy({ top: -step, behavior: 'smooth' });
                }
                return true;
              },
              activate: function() {
                var target = (currentEl && currentEl.isConnected) ? currentEl : document.activeElement;
                if (!target || target === document.body || target === document.documentElement) {
                  var first = pickFirstVisible(getCandidates());
                  if (first) setFocus(first);
                  target = first;
                }
                if (!target) return false;

                if (target.tagName === 'VIDEO') {
                  if (target.paused) target.play().catch(function(){});
                  else target.pause();
                  return true;
                }
                if ((target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') && document.activeElement === target && target.form) {
                  try {
                    if (target.form.requestSubmit) target.form.requestSubmit();
                    else target.form.submit();
                    return true;
                  } catch (e) {}
                }
                try { target.focus({ preventScroll: true }); } catch (e) {}
                try {
                  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
                  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
                  target.click();
                } catch (e) {
                  if (target.click) target.click();
                }
                return true;
              },
              media: function(action) {
                var v = findTargetVideo();
                if (!v) return false;
                try {
                  if (action === 'playPause') {
                    if (v.paused) v.play().catch(function(){});
                    else v.pause();
                    return true;
                  }
                  if (action === 'play') { v.play().catch(function(){}); return true; }
                  if (action === 'pause') { v.pause(); return true; }
                  if (action === 'ff') {
                    v.currentTime = Math.min(isFinite(v.duration) ? v.duration : 1e9, (v.currentTime || 0) + 10);
                    return true;
                  }
                  if (action === 'rew') {
                    v.currentTime = Math.max(0, (v.currentTime || 0) - 10);
                    return true;
                  }
                } catch (e) {}
                return false;
              },
              scrollPage: function(factor) {
                var vh = window.innerHeight || 720;
                window.scrollBy({ top: vh * factor, behavior: 'smooth' });
                return true;
              }
            };
          } catch (e) {}
        })();
    """.trimIndent()

    fun inject(webView: WebView?) {
        webView?.evaluateJavascript(INJECT_JS, null)
    }

    fun setEnabled(webView: WebView?, enabled: Boolean) {
        if (enabled) inject(webView)
        webView?.evaluateJavascript("window.__site2tvNav && window.__site2tvNav.setEnabled(${if (enabled) "true" else "false"});", null)
    }

    fun move(webView: WebView?, dir: String, onUnhandled: (() -> Unit)? = null) {
        if (webView == null) return
        val js = "(function(){if(!window.__site2tvNav){return false;}return !!window.__site2tvNav.move('$dir');})();"
        webView.evaluateJavascript(js) { res ->
            if (res == "false" && onUnhandled != null) {
                onUnhandled()
            }
        }
    }

    fun activate(webView: WebView?) {
        webView?.evaluateJavascript("window.__site2tvNav && window.__site2tvNav.activate();", null)
    }

    fun media(webView: WebView?, action: String, onFallback: (() -> Unit)? = null) {
        if (webView == null) return
        val js = "(function(){if(!window.__site2tvNav){return false;}return !!window.__site2tvNav.media('$action');})();"
        webView.evaluateJavascript(js) { res ->
            if (res != "true" && onFallback != null) {
                onFallback()
            }
        }
    }

    fun scrollPage(webView: WebView?, factor: Float) {
        webView?.evaluateJavascript("window.__site2tvNav && window.__site2tvNav.scrollPage($factor);", null)
    }
}
