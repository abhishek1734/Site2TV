package com.site2tv.template

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

data class SiteProfile(
    val disableEngine: Boolean = false,
    val startInCursorMode: Boolean = false,
    val ignore: List<String> = emptyList(),
    val prefer: List<String> = emptyList()
) {
    fun toJson(): JSONObject {
        return JSONObject().apply {
            put("disableEngine", disableEngine)
            put("startInCursorMode", startInCursorMode)
            put("ignore", JSONArray(ignore))
            put("prefer", JSONArray(prefer))
        }
    }
}

/**
 * Runtime configuration bundled in assets/site2tv.json (plus optional per-site profiles).
 */
data class AppConfig(
    val url: String,
    val appName: String,
    val enableMouseCursor: Boolean,
    val remoteNavigation: Boolean,
    val desktopMode: Boolean,
    val blockAds: Boolean,
    val debug: Boolean,
    val customUserAgent: String,
    val profiles: Map<String, SiteProfile> = emptyMap()
) {
    fun profileForUrl(targetUrl: String?): SiteProfile? {
        val host = targetUrl?.let {
            try {
                Uri.parse(it).host?.lowercase(Locale.US)?.trimEnd('.')
            } catch (_: Exception) {
                null
            }
        } ?: return null
        if (host.isEmpty() || profiles.isEmpty()) return null

        var candidate = host
        while (candidate.contains('.')) {
            profiles[candidate]?.let { return it }
            val dot = candidate.indexOf('.')
            if (dot < 0 || dot + 1 >= candidate.length) break
            candidate = candidate.substring(dot + 1)
        }
        return profiles[candidate]
    }

    fun profilesToJson(): JSONObject {
        val obj = JSONObject()
        for ((host, profile) in profiles) {
            obj.put(host, profile.toJson())
        }
        return obj
    }

    companion object {
        private const val CONFIG_FILE = "site2tv.json"
        private const val PROFILES_FILE = "site-profiles.json"

        private fun jsonArrayToStrings(arr: JSONArray?): List<String> {
            if (arr == null) return emptyList()
            val out = ArrayList<String>(arr.length())
            for (i in 0 until arr.length()) {
                val item = arr.optString(i, "").trim()
                if (item.isNotEmpty()) out.add(item)
            }
            return out
        }

        private fun loadProfiles(context: Context): Map<String, SiteProfile> {
            return try {
                val raw = context.assets.open(PROFILES_FILE).bufferedReader().use { it.readText() }
                val json = JSONObject(raw)
                val map = LinkedHashMap<String, SiteProfile>()
                val keys = json.keys()
                while (keys.hasNext()) {
                    val host = keys.next().trim().lowercase(Locale.US).trimEnd('.')
                    val entry = json.optJSONObject(host) ?: continue
                    map[host] = SiteProfile(
                        disableEngine = entry.optBoolean("disableEngine", false),
                        startInCursorMode = entry.optBoolean("startInCursorMode", false),
                        ignore = jsonArrayToStrings(entry.optJSONArray("ignore")),
                        prefer = jsonArrayToStrings(entry.optJSONArray("prefer"))
                    )
                }
                map
            } catch (_: Exception) {
                emptyMap()
            }
        }

        fun load(context: Context): AppConfig {
            val profiles = loadProfiles(context)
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
                    debug = json.optBoolean("debug", false),
                    customUserAgent = json.optString("customUserAgent", ""),
                    profiles = profiles
                )
            } catch (_: Exception) {
                AppConfig(
                    url = "https://example.com",
                    appName = "Site2TV",
                    enableMouseCursor = false,
                    remoteNavigation = true,
                    desktopMode = true,
                    blockAds = true,
                    debug = false,
                    customUserAgent = "",
                    profiles = profiles
                )
            }
        }
    }
}
