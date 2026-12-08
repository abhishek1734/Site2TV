package com.site2tv.template

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.WebView
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * Loader and thin native helper for the in-page remote-nav.js spatial engine.
 */
object RemoteNav {

    private const val SCRIPT_ASSET = "remote-nav.js"

    @Volatile
    private var cachedScript: String? = null

    private fun loadScriptAsset(context: Context): String {
        cachedScript?.let { return it }
        val loaded = try {
            context.applicationContext.assets.open(SCRIPT_ASSET).bufferedReader().use { it.readText() }
        } catch (_: Exception) {
            ""
        }
        cachedScript = loaded
        return loaded
    }

    fun buildDocumentStartScript(context: Context, config: AppConfig, currentUrl: String?): String {
        val js = loadScriptAsset(context)
        if (js.isBlank()) return ""
        val cfgJson = JSONObject().apply {
            put("remoteNavigation", config.remoteNavigation)
            put("desktopMode", config.desktopMode)
            put("debug", config.debug)
            config.profileForUrl(currentUrl)?.let { put("profile", it.toJson()) }
            put("profiles", config.profilesToJson())
        }
        return "window.__S2TV_CONFIG = $cfgJson;\n$js"
    }

    @SuppressLint("RequiresFeature")
    fun registerDocumentStart(webView: WebView, script: String): ScriptHandler? {
        if (script.isBlank()) return null
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            return null
        }
        return WebViewCompat.addDocumentStartJavaScript(webView, script, setOf("*"))
    }

    fun setEnabled(webView: WebView?, enabled: Boolean) {
        webView?.evaluateJavascript(
            "window.__s2tv && window.__s2tv.setEnabled(${if (enabled) "true" else "false"});",
            null
        )
    }

    fun media(webView: WebView?, action: String) {
        webView?.evaluateJavascript("window.__s2tv && window.__s2tv.media('$action');", null)
    }

    fun scrollPage(webView: WebView?, factor: Float) {
        webView?.evaluateJavascript("window.__s2tv && window.__s2tv.scrollPage($factor);", null)
    }
}
