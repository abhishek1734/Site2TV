package com.site2tv.template

import android.content.Context
import android.net.Uri
import android.os.Build
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Host, URL, ServiceWorker, popup, and cosmetic DOM ad blocker for Android WebView.
 */
object AdBlocker {

    private const val HOSTS_ASSET = "adblock-hosts.txt"

    private val initStarted = AtomicBoolean(false)
    private val loadLatch = CountDownLatch(1)

    @Volatile
    private var blockedHosts: Set<String> = emptySet()

    private val multiPartTlds = setOf("co", "com", "org", "net", "gov", "edu", "ac")

    // External domains allowed in target="_blank" / window.open for legitimate OAuth login flows
    private val allowedPopupBaseDomains = setOf(
        "google.com",
        "github.com",
        "discord.com",
        "facebook.com",
        "apple.com",
        "microsoft.com",
        "live.com",
        "twitter.com",
        "x.com"
    )

    private val adUrlSubstrings = listOf(
        "/pagead/",
        "/ads/vast",
        "/vast.xml",
        "/vmap.xml",
        "/vast?",
        "/vmap?",
        "/popunder",
        "/pop.js",
        "/pops.js",
        "/adserver/",
        "/prebid",
        "/afu.php",
        "/aclick",
        "zoneid=",
        "adzone=",
        "doubleclick.",
        "googlesyndication.",
        "googleadservices.",
        "adservice.google.",
        "imasdk.googleapis.",
        "popads.",
        "popcash.",
        "propellerads",
        "propellerclick",
        "adsterra",
        "exoclick",
        "exosrv",
        "realsrv",
        "magsrv",
        "juicyads",
        "hilltopads",
        "tsyndicate",
        "monetag",
        "alwingulla",
        "onclkds",
        "highrevenuegate",
        "topcreativeformat",
        "highperformanceformat",
        "effectivegatecpm",
        "profitablecpmrate",
        "clickadu",
        "galaksion",
        "ad-maven",
        "admaven"
    )

    private val redirectTrapPatterns = listOf(
        "zoneid=",
        "clickid=",
        "bannerid=",
        "adzone=",
        "adurl=",
        "/afu.php",
        "/popunder",
        "/go.php?",
        "/out.php?",
        "/redirect.php?"
    )

    val EARLY_JS: String = """
        (function() {
          if (window.__s2tvAdLoaded) return;
          window.__s2tvAdLoaded = true;
          try {
            if (!window.__site2tvAdGuard) {
              window.__site2tvAdGuard = true;
              var dummyWin = {
                closed: false,
                focus: function() {},
                blur: function() {},
                close: function() {},
                postMessage: function() {},
                location: { href: '' },
                document: { open: function() {}, write: function() {}, close: function() {} }
              };
              var origOpen = window.open;
              var guardedOpen = function(url) {
                try {
                  if (!url || String(url) === 'about:blank') return dummyWin;
                  var target = new URL(String(url), location.href);
                  if (target.hostname === location.hostname) {
                    return origOpen ? origOpen.apply(window, arguments) : dummyWin;
                  }
                } catch (e) {}
                return dummyWin;
              };
              try {
                Object.defineProperty(window, 'open', {
                  configurable: true,
                  get: function() { return guardedOpen; },
                  set: function() {}
                });
              } catch (e) {
                window.open = guardedOpen;
              }
              if (window.Notification && Notification.requestPermission) {
                try {
                  Notification.requestPermission = function() { return Promise.resolve('denied'); };
                } catch (e) {}
              }
            }

            var root = document.head || document.documentElement;
            if (root && !document.getElementById('site2tv-adblock-style')) {
              var s = document.createElement('style');
              s.id = 'site2tv-adblock-style';
              s.textContent = [
                'ins.adsbygoogle',
                '.adsbygoogle',
                '[id^="google_ads_iframe"]',
                '[id^="div-gpt-ad"]',
                '[data-ad-slot]',
                '[data-ad-client]',
                '.ad-banner',
                '.ad-container',
                '.ad-wrapper',
                '.adsbox',
                '.sticky-ad',
                '.floating-ad',
                'iframe[src*="doubleclick."]',
                'iframe[src*="googlesyndication."]',
                'iframe[src*="adsterra"]',
                'iframe[src*="exoclick"]',
                'iframe[src*="realsrv"]',
                'iframe[src*="magsrv"]',
                'iframe[src*="tsyndicate"]',
                'iframe[src*="monetag"]',
                'iframe[src*="propeller"]',
                'iframe[src*="juicyads"]',
                'iframe[src*="popads"]',
                'iframe[src*="hilltopads"]',
                'iframe[src*="highrevenuegate"]',
                'iframe[src*="topcreativeformat"]',
                'iframe[src*="highperformanceformat"]'
              ].join(',') + '{display:none!important;visibility:hidden!important;height:0!important;min-height:0!important;pointer-events:none!important;}';
              root.appendChild(s);
            }

            if (document.documentElement && !window.__site2tvDomObserver) {
              window.__site2tvDomObserver = true;
              var adFrameHints = ['doubleclick', 'googlesyndication', 'adsterra', 'exoclick', 'realsrv', 'magsrv', 'tsyndicate', 'monetag', 'propeller', 'popads', 'hilltopads', 'highrevenuegate', 'topcreativeformat', 'highperformanceformat', 'taboola', 'outbrain', 'mgid'];
              var scheduled = false;
              var sweep = function() {
                scheduled = false;
                try {
                  var frames = document.querySelectorAll('iframe[src]');
                  for (var i = 0; i < frames.length; i++) {
                    var src = (frames[i].getAttribute('src') || '').toLowerCase();
                    for (var j = 0; j < adFrameHints.length; j++) {
                      if (src.indexOf(adFrameHints[j]) !== -1) {
                        frames[i].style.setProperty('display', 'none', 'important');
                        frames[i].setAttribute('src', 'about:blank');
                        break;
                      }
                    }
                  }
                  var anchors = document.querySelectorAll('a[target="_blank"]');
                  var vw = window.innerWidth || 0;
                  var vh = window.innerHeight || 0;
                  for (var k = 0; k < anchors.length; k++) {
                    var a = anchors[k];
                    if ((a.textContent || '').trim().length > 0) continue;
                    var cs = getComputedStyle(a);
                    if (cs.position !== 'fixed' && cs.position !== 'absolute') continue;
                    var r = a.getBoundingClientRect();
                    if (vw > 0 && vh > 0 && r.width > vw * 0.7 && r.height > vh * 0.7) {
                      a.style.setProperty('display', 'none', 'important');
                      a.style.setProperty('pointer-events', 'none', 'important');
                    }
                  }
                } catch (e) {}
              };
              var obs = new MutationObserver(function() {
                if (!scheduled) {
                  scheduled = true;
                  requestAnimationFrame(sweep);
                }
              });
              obs.observe(document.documentElement, { childList: true, subtree: true });
              sweep();
            }
          } catch (e) {}
        })();
    """.trimIndent()

    fun init(context: Context) {
        if (!initStarted.compareAndSet(false, true)) return
        val appContext = context.applicationContext
        Thread {
            val loaded = HashSet<String>(90_000)
            try {
                appContext.assets.open(HOSTS_ASSET).bufferedReader().useLines { lines ->
                    lines.forEach { raw ->
                        val host = raw.trim().lowercase(Locale.US)
                        if (host.isNotEmpty() && !host.startsWith("#")) {
                            loaded.add(host)
                        }
                    }
                }
            } catch (_: Exception) {
                // Keep empty set if asset fails to load
            } finally {
                blockedHosts = loaded
                loadLatch.countDown()
            }
        }.apply {
            isDaemon = true
            name = "site2tv-adblock-init"
            start()
        }
    }

    private fun ensureLoaded() {
        if (loadLatch.count > 0L) {
            try {
                loadLatch.await(3000L, TimeUnit.MILLISECONDS)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            }
        }
    }

    fun baseDomain(rawHost: String?): String {
        val host = rawHost?.trim()?.lowercase(Locale.US)?.trimEnd('.') ?: return ""
        if (host.isEmpty()) return ""
        val parts = host.split('.')
        if (parts.size <= 2) return host
        val secondLast = parts[parts.size - 2]
        val last = parts[parts.size - 1]
        return if (parts.size >= 3 && last.length == 2 && secondLast in multiPartTlds) {
            parts.takeLast(3).joinToString(".")
        } else {
            parts.takeLast(2).joinToString(".")
        }
    }

    fun isSameSite(uri: Uri?, mainHost: String?): Boolean {
        val targetBase = baseDomain(uri?.host)
        val mainBase = baseDomain(mainHost)
        return targetBase.isNotEmpty() && mainBase.isNotEmpty() && targetBase == mainBase
    }

    fun isBlockedHost(rawHost: String?): Boolean {
        val host = rawHost?.trim()?.lowercase(Locale.US)?.trimEnd('.') ?: return false
        if (host.isEmpty()) return false
        ensureLoaded()
        val set = blockedHosts
        if (set.isEmpty()) return false

        var candidate = host
        while (candidate.contains('.')) {
            if (set.contains(candidate)) return true
            val dot = candidate.indexOf('.')
            if (dot < 0 || dot + 1 >= candidate.length) break
            candidate = candidate.substring(dot + 1)
        }
        return false
    }

    fun isBlockedRequest(uri: Uri?, mainHost: String?): Boolean {
        if (uri == null) return false
        val scheme = uri.scheme?.lowercase(Locale.US) ?: return false
        if (scheme != "http" && scheme != "https") return false

        val reqHost = uri.host?.lowercase(Locale.US) ?: return false
        if (isSameSite(uri, mainHost)) {
            return false
        }

        if (isBlockedHost(reqHost)) {
            return true
        }

        val fullLower = uri.toString().lowercase(Locale.US)
        for (pattern in adUrlSubstrings) {
            if (fullLower.contains(pattern)) {
                return true
            }
        }
        return false
    }

    fun isBlockedNavigation(
        uri: Uri?,
        mainHost: String?,
        isNewWindow: Boolean = false
    ): Boolean {
        if (uri == null) return false
        val scheme = uri.scheme?.lowercase(Locale.US) ?: return false

        if (scheme == "intent" || scheme == "market" || scheme == "itms-apps" || scheme == "itms-appss") {
            return true
        }
        if (scheme != "http" && scheme != "https") {
            return false
        }

        val targetHost = uri.host?.lowercase(Locale.US) ?: return false
        if (isSameSite(uri, mainHost)) {
            return false
        }

        if (isBlockedHost(targetHost)) {
            return true
        }

        val fullLower = uri.toString().lowercase(Locale.US)
        for (pattern in adUrlSubstrings) {
            if (fullLower.contains(pattern)) {
                return true
            }
        }
        for (pattern in redirectTrapPatterns) {
            if (fullLower.contains(pattern)) {
                return true
            }
        }

        if (isNewWindow) {
            // Drop cross-domain popups/new-tab ads unless going to a trusted sign-in provider
            val targetBase = baseDomain(targetHost)
            if (targetBase !in allowedPopupBaseDomains) {
                return true
            }
        }

        return false
    }

    fun emptyResponse(uri: Uri? = null): WebResourceResponse {
        val path = uri?.path?.lowercase(Locale.US).orEmpty()
        val (mime, payload) = when {
            path.endsWith(".js") || path.endsWith(".mjs") ->
                "application/javascript" to "/* blocked */".toByteArray(Charsets.UTF_8)
            path.endsWith(".css") ->
                "text/css" to ByteArray(0)
            path.endsWith(".json") ->
                "application/json" to "{}".toByteArray(Charsets.UTF_8)
            path.endsWith(".html") || path.endsWith(".htm") ->
                "text/html" to "<!doctype html><html><body></body></html>".toByteArray(Charsets.UTF_8)
            path.endsWith(".svg") ->
                "image/svg+xml" to ByteArray(0)
            path.endsWith(".png") || path.endsWith(".jpg") || path.endsWith(".jpeg") ||
                path.endsWith(".webp") || path.endsWith(".gif") || path.endsWith(".ico") ->
                "image/png" to ByteArray(0)
            else ->
                "text/plain" to ByteArray(0)
        }
        val stream = ByteArrayInputStream(payload)
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            WebResourceResponse(
                mime,
                "utf-8",
                200,
                "OK",
                mapOf("Access-Control-Allow-Origin" to "*"),
                stream
            )
        } else {
            WebResourceResponse(mime, "utf-8", stream)
        }
    }
}
