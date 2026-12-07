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
 * Lightweight host + URL + cosmetic ad blocker for Android TV / mobile WebView.
 */
object AdBlocker {

    private const val HOSTS_ASSET = "adblock-hosts.txt"

    private val initStarted = AtomicBoolean(false)
    private val loadLatch = CountDownLatch(1)

    @Volatile
    private var blockedHosts: Set<String> = emptySet()

    private val multiPartTlds = setOf("co", "com", "org", "net", "gov", "edu", "ac")

    private val adUrlSubstrings = listOf(
        "/pagead/",
        "/ads/vast",
        "/vast.xml",
        "/vmap.xml",
        "/popunder",
        "/pop.js",
        "/adserver/",
        "/prebid",
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "adservice.google.",
        "popads.net",
        "popcash.net",
        "propellerads",
        "adsterra",
        "exoclick",
        "juicyads",
        "hilltopads"
    )

    val COSMETIC_JS: String = """
        (function() {
          try {
            if (!document.getElementById('site2tv-adblock-style')) {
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
                'iframe[src*="doubleclick.net"]',
                'iframe[src*="googlesyndication.com"]',
                'iframe[src*="adsterra"]',
                'iframe[src*="exoclick"]',
                'iframe[src*="juicyads"]',
                'iframe[src*="popads"]'
              ].join(',') + '{display:none!important;visibility:hidden!important;height:0!important;min-height:0!important;pointer-events:none!important;}';
              (document.head || document.documentElement).appendChild(s);
            }
            if (!window.__site2tvAdGuard) {
              window.__site2tvAdGuard = true;
              var origOpen = window.open;
              window.open = function(url) {
                try {
                  if (!url) return null;
                  var u = new URL(String(url), location.href);
                  if (u.hostname === location.hostname) {
                    return origOpen ? origOpen.apply(window, arguments) : null;
                  }
                } catch (e) {}
                return null;
              };
            }
          } catch (e) {}
        })();
    """.trimIndent()

    fun init(context: Context) {
        if (!initStarted.compareAndSet(false, true)) return
        val appContext = context.applicationContext
        Thread {
            val loaded = HashSet<String>(12288)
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
                loadLatch.await(1500L, TimeUnit.MILLISECONDS)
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
        val mainBase = baseDomain(mainHost)
        val reqBase = baseDomain(reqHost)

        // Never block same-site / first-party media or scripts by host
        if (mainBase.isNotEmpty() && reqBase == mainBase) {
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

    fun isBlockedNavigation(uri: Uri?, mainHost: String?): Boolean {
        if (uri == null) return false
        val scheme = uri.scheme?.lowercase(Locale.US) ?: return false

        // Block intent:// and play-store market:// popup redirects from ad overlays
        if (scheme == "intent" || scheme == "market") {
            return true
        }
        if (scheme != "http" && scheme != "https") {
            return false
        }

        val targetHost = uri.host?.lowercase(Locale.US) ?: return false
        val mainBase = baseDomain(mainHost)
        if (mainBase.isNotEmpty() && baseDomain(targetHost) == mainBase) {
            return false
        }
        return isBlockedHost(targetHost)
    }

    fun emptyResponse(): WebResourceResponse {
        val stream = ByteArrayInputStream(ByteArray(0))
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            WebResourceResponse(
                "text/plain",
                "utf-8",
                200,
                "OK",
                mapOf("Access-Control-Allow-Origin" to "*"),
                stream
            )
        } else {
            WebResourceResponse("text/plain", "utf-8", stream)
        }
    }
}
