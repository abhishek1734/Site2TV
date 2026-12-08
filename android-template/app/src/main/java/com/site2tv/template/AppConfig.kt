package com.site2tv.template

import android.content.Context
import org.json.JSONObject

/**
 * Runtime configuration bundled in assets/site2tv.json and patched per generated APK.
 */
data class AppConfig(
    val url: String,
    val appName: String,
    val enableMouseCursor: Boolean,
    val remoteNavigation: Boolean,
    val desktopMode: Boolean,
    val blockAds: Boolean,
    val customUserAgent: String
) {
    companion object {
        private const val CONFIG_FILE = "site2tv.json"

        fun load(context: Context): AppConfig {
            return try {
                val raw = context.assets.open(CONFIG_FILE).bufferedReader().use { it.readText() }
                val json = JSONObject(raw)
                val mouse = json.optBoolean("enableMouseCursor", false)
                AppConfig(
                    url = json.optString("url", "https://example.com").ifBlank { "https://example.com" },
                    appName = json.optString("appName", "Site2TV").ifBlank { "Site2TV" },
                    enableMouseCursor = mouse,
                    remoteNavigation = json.optBoolean("remoteNavigation", !mouse),
                    desktopMode = json.optBoolean("desktopMode", true),
                    blockAds = json.optBoolean("blockAds", true),
                    customUserAgent = json.optString("customUserAgent", "")
                )
            } catch (_: Exception) {
                AppConfig(
                    url = "https://example.com",
                    appName = "Site2TV",
                    enableMouseCursor = false,
                    remoteNavigation = true,
                    desktopMode = true,
                    blockAds = true,
                    customUserAgent = ""
                )
            }
        }
    }
}
