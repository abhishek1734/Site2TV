package com.site2tv.template

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {

    private lateinit var config: AppConfig
    private lateinit var rootLayout: FrameLayout
    private lateinit var webView: WebView
    private lateinit var cursorOverlay: VirtualCursorView
    private lateinit var progressBar: ProgressBar
    private lateinit var fullscreenContainer: FrameLayout
    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorMessageView: TextView

    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var lastBackPressMs = 0L

    private var remoteNavActive = true
    private var remoteDocStartScript = ""
    private var hasDocStartRemoteScript = false
    private var hasDocStartAdScript = false

    @Volatile
    private var lastRemoteKeyMs = 0L

    @Volatile
    private var currentMainHost: String = ""

    companion object {
        private const val DESKTOP_USER_AGENT =
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        private const val BRIDGE_KEY_WINDOW_MS = 1000L
    }

    /**
     * Minimal, key-guarded JS-to-native bridge exposed as window.Site2TVNative.
     * Because addJavascriptInterface is visible to all frames (including third-party iframes),
     * every call is rejected unless a real D-pad/Enter key event occurred within the last 1000ms
     * and target coordinates fall strictly inside WebView bounds.
     */
    private inner class Site2TVBridge {
        private fun isAuthorized(): Boolean {
            if (!config.remoteNavigation || !remoteNavActive) return false
            val elapsed = SystemClock.uptimeMillis() - lastRemoteKeyMs
            return elapsed in 0L..BRIDGE_KEY_WINDOW_MS
        }

        private fun isInBounds(x: Float, y: Float): Boolean {
            if (x.isNaN() || y.isNaN() || x.isInfinite() || y.isInfinite()) return false
            val w = webView.width.toFloat()
            val h = webView.height.toFloat()
            return w > 0f && h > 0f && x in 0f..w && y in 0f..h
        }

        @JavascriptInterface
        fun tap(x: Float, y: Float) {
            if (!isAuthorized()) return
            webView.post {
                if (!isAuthorized() || !isInBounds(x, y)) return@post
                VirtualCursorView.dispatchTrustedTap(webView, x, y)
            }
        }

        @JavascriptInterface
        fun hover(x: Float, y: Float) {
            if (!isAuthorized()) return
            webView.post {
                if (!isAuthorized() || !isInBounds(x, y)) return@post
                VirtualCursorView.dispatchMouseHover(webView, x, y)
            }
        }

        @JavascriptInterface
        fun showKeyboard() {
            if (!isAuthorized()) return
            webView.post {
                if (!isAuthorized()) return@post
                webView.requestFocus()
                val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                imm?.showSoftInput(webView, 0)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        config = AppConfig.load(this)
        val initialProfile = config.profileForUrl(config.url)
        val startInCursor = config.remoteNavigation && (initialProfile?.startInCursorMode == true)
        remoteNavActive = config.remoteNavigation && !startInCursor
        currentMainHost = Uri.parse(config.url).host.orEmpty()

        if (config.blockAds) {
            AdBlocker.init(this)
        }

        buildUi(startInCursor)
        configureWebView()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(config.url)
        }
        webView.requestFocus()
    }

    private fun buildUi(startInCursor: Boolean) {
        val dp = { v: Int ->
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                v.toFloat(),
                resources.displayMetrics
            ).toInt()
        }

        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#090D16"))
            isFocusable = false
            isFocusableInTouchMode = false
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#090D16"))
            isFocusable = true
            isFocusableInTouchMode = true
        }
        rootLayout.addView(webView)

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(3),
                Gravity.TOP
            )
            max = 100
            visibility = View.GONE
            isFocusable = false
        }
        rootLayout.addView(progressBar)

        fullscreenContainer = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.BLACK)
            visibility = View.GONE
            isFocusable = false
        }
        rootLayout.addView(fullscreenContainer)

        errorOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(48), dp(48), dp(48), dp(48))
            setBackgroundColor(Color.parseColor("#090D16"))
            visibility = View.GONE
            isFocusable = false
        }

        val titleView = TextView(this).apply {
            text = config.appName
            setTextColor(Color.WHITE)
            textSize = 26f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
        }
        errorMessageView = TextView(this).apply {
            text = "Unable to load ${config.url}"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 15f
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(24))
        }
        val retryButton = Button(this).apply {
            text = "Retry"
            isFocusable = true
            isFocusableInTouchMode = true
            setOnClickListener {
                errorOverlay.visibility = View.GONE
                webView.requestFocus()
                webView.loadUrl(webView.url ?: config.url)
            }
        }
        errorOverlay.addView(titleView)
        errorOverlay.addView(errorMessageView)
        errorOverlay.addView(retryButton)
        rootLayout.addView(errorOverlay)

        cursorOverlay = VirtualCursorView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            targetWebView = webView
            cursorEnabled = if (config.remoteNavigation) startInCursor else config.enableMouseCursor
        }
        rootLayout.addView(cursorOverlay)

        setContentView(rootLayout)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.javaScriptCanOpenWindowsAutomatically = !config.blockAds
        settings.setSupportMultipleWindows(config.blockAds)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE

        if (config.customUserAgent.isNotBlank()) {
            settings.userAgentString = config.customUserAgent
        } else if (config.desktopMode) {
            settings.userAgentString = DESKTOP_USER_AGENT
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cookieManager.setAcceptThirdPartyCookies(webView, true)
        }

        if (config.blockAds) {
            hasDocStartAdScript = RemoteNav.registerDocumentStart(webView, AdBlocker.EARLY_JS) != null
        }

        if (config.remoteNavigation) {
            webView.addJavascriptInterface(Site2TVBridge(), "Site2TVNative")
            remoteDocStartScript = RemoteNav.buildDocumentStartScript(this, config, config.url)
            hasDocStartRemoteScript = RemoteNav.registerDocumentStart(webView, remoteDocStartScript) != null
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (!url.isNullOrBlank()) {
                    Uri.parse(url).host?.let { currentMainHost = it }
                }
                // Fallback for older WebViews lacking DOCUMENT_START_SCRIPT; guarded inside each script
                if (config.blockAds && !hasDocStartAdScript) {
                    view?.evaluateJavascript(AdBlocker.EARLY_JS, null)
                }
                if (config.remoteNavigation && !hasDocStartRemoteScript && remoteDocStartScript.isNotBlank()) {
                    view?.evaluateJavascript(remoteDocStartScript, null)
                }
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                if (!url.isNullOrBlank()) {
                    Uri.parse(url).host?.let { currentMainHost = it }
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val targetUri = request?.url
                if (config.blockAds && AdBlocker.isBlockedNavigation(targetUri, currentMainHost, isNewWindow = false)) {
                    return true
                }
                if (request?.isForMainFrame == true) {
                    targetUri?.host?.let { currentMainHost = it }
                }
                return false
            }

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                if (config.blockAds && request != null && !request.isForMainFrame) {
                    if (AdBlocker.isBlockedRequest(request.url, currentMainHost)) {
                        return AdBlocker.emptyResponse(request.url)
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (!url.isNullOrBlank()) {
                    Uri.parse(url).host?.let { currentMainHost = it }
                }
                if (errorOverlay.visibility != View.VISIBLE) {
                    webView.requestFocus()
                }
                progressBar.visibility = View.GONE
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    val desc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        error?.description?.toString() ?: "Connection error"
                    } else {
                        "Connection error"
                    }
                    errorMessageView.text = "Could not load page: $desc"
                    errorOverlay.visibility = View.VISIBLE
                }
            }
        }

        if (config.blockAds && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                ServiceWorkerController.getInstance().setServiceWorkerClient(
                    object : ServiceWorkerClient() {
                        override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? {
                            if (!request.isForMainFrame && AdBlocker.isBlockedRequest(request.url, currentMainHost)) {
                                return AdBlocker.emptyResponse(request.url)
                            }
                            return super.shouldInterceptRequest(request)
                        }
                    }
                )
            } catch (_: Exception) {
                // Some OEM WebViews may throw if ServiceWorkerController is unavailable
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                if (!config.blockAds) {
                    return super.onCreateWindow(view, isDialog, isUserGesture, resultMsg)
                }
                if (isUserGesture && view != null) {
                    val hit = view.hitTestResult
                    val isAnchor =
                        hit.type == WebView.HitTestResult.SRC_ANCHOR_TYPE ||
                            hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE
                    val href = hit.extra
                    if (isAnchor && !href.isNullOrBlank()) {
                        val uri = Uri.parse(href)
                        if (!AdBlocker.isBlockedNavigation(uri, currentMainHost, isNewWindow = true)) {
                            view.loadUrl(href)
                        }
                    }
                }
                return false
            }

            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (customView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
                fullscreenContainer.addView(
                    view,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
                fullscreenContainer.visibility = View.VISIBLE
                webView.visibility = View.GONE
            }

            override fun onHideCustomView() {
                val view = customView ?: return
                fullscreenContainer.removeView(view)
                fullscreenContainer.visibility = View.GONE
                webView.visibility = View.VISIBLE
                webView.requestFocus()
                customView = null
                customViewCallback?.onCustomViewHidden()
                customViewCallback = null
            }
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val keyCode = event.keyCode

        if (event.action == KeyEvent.ACTION_DOWN) {
            when (keyCode) {
                KeyEvent.KEYCODE_DPAD_UP,
                KeyEvent.KEYCODE_DPAD_DOWN,
                KeyEvent.KEYCODE_DPAD_LEFT,
                KeyEvent.KEYCODE_DPAD_RIGHT,
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_NUMPAD_ENTER -> lastRemoteKeyMs = SystemClock.uptimeMillis()
            }
        }

        // Menu / Info button toggles between TV Remote Navigation and Backup Mouse Cursor
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && (config.remoteNavigation || config.enableMouseCursor)) {
            if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_INFO) {
                toggleMouseMode()
                return true
            }
        }

        if (errorOverlay.visibility == View.VISIBLE) {
            return super.dispatchKeyEvent(event)
        }

        // Dedicated TV media and scroll keys
        when (keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    RemoteNav.media(webView, "playPause")
                }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PLAY -> {
                if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    RemoteNav.media(webView, "play")
                }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    RemoteNav.media(webView, "pause")
                }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                if (event.action == KeyEvent.ACTION_DOWN) {
                    RemoteNav.media(webView, "ff")
                }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_REWIND -> {
                if (event.action == KeyEvent.ACTION_DOWN) {
                    RemoteNav.media(webView, "rew")
                }
                return true
            }
            KeyEvent.KEYCODE_CHANNEL_UP,
            KeyEvent.KEYCODE_PAGE_UP -> {
                if (event.action == KeyEvent.ACTION_DOWN) {
                    RemoteNav.scrollPage(webView, -0.6f)
                }
                return true
            }
            KeyEvent.KEYCODE_CHANNEL_DOWN,
            KeyEvent.KEYCODE_PAGE_DOWN -> {
                if (event.action == KeyEvent.ACTION_DOWN) {
                    RemoteNav.scrollPage(webView, 0.6f)
                }
                return true
            }
        }

        // Fullscreen HTML5 video controls via D-pad + OK
        if (customView != null) {
            when (keyCode) {
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                        RemoteNav.media(webView, "playPause")
                    }
                    return true
                }
                KeyEvent.KEYCODE_DPAD_LEFT -> {
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        RemoteNav.media(webView, "rew")
                    }
                    return true
                }
                KeyEvent.KEYCODE_DPAD_RIGHT -> {
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        RemoteNav.media(webView, "ff")
                    }
                    return true
                }
                KeyEvent.KEYCODE_DPAD_UP -> {
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        RemoteNav.media(webView, "volUp")
                    }
                    return true
                }
                KeyEvent.KEYCODE_DPAD_DOWN -> {
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        RemoteNav.media(webView, "volDown")
                    }
                    return true
                }
            }
            return super.dispatchKeyEvent(event)
        }

        // Backup Virtual Mouse Cursor mode
        if (cursorOverlay.cursorEnabled) {
            if (event.action == KeyEvent.ACTION_DOWN && cursorOverlay.handleKeyDown(keyCode, event)) {
                return true
            }
            if (event.action == KeyEvent.ACTION_UP && cursorOverlay.handleKeyUp(keyCode)) {
                return true
            }
        }

        // Normalize TV remote DPAD_CENTER to KEYCODE_ENTER so WebView delivers Enter keydown + default action
        if (remoteNavActive && keyCode == KeyEvent.KEYCODE_DPAD_CENTER) {
            val enterEvent = KeyEvent(
                event.downTime,
                event.eventTime,
                event.action,
                KeyEvent.KEYCODE_ENTER,
                event.repeatCount,
                event.metaState,
                event.deviceId,
                event.scanCode,
                event.flags,
                event.source
            )
            return super.dispatchKeyEvent(enterEvent)
        }

        // D-pad arrows pass straight to WebView with zero native interception or throttling
        return super.dispatchKeyEvent(event)
    }

    private fun toggleMouseMode() {
        val nextMouse = !cursorOverlay.cursorEnabled
        cursorOverlay.cursorEnabled = nextMouse
        remoteNavActive = config.remoteNavigation && !nextMouse
        if (config.remoteNavigation) {
            RemoteNav.setEnabled(webView, remoteNavActive)
        }
        val label = if (nextMouse) "Mouse cursor: ON" else if (remoteNavActive) "TV Remote: ON" else "D-pad mode: ON"
        Toast.makeText(this, label, Toast.LENGTH_SHORT).show()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (customView != null) {
            webView.webChromeClient?.onHideCustomView()
            return
        }
        if (webView.canGoBack()) {
            errorOverlay.visibility = View.GONE
            webView.goBack()
            return
        }
        val now = SystemClock.uptimeMillis()
        if (now - lastBackPressMs < 2000L) {
            super.onBackPressed()
        } else {
            lastBackPressMs = now
            Toast.makeText(this, "Press Back again to exit", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        webView.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.requestFocus()
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
