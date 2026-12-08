package com.site2tv.template

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.AttributeSet
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.webkit.WebView

/**
 * Backup virtual mouse cursor overlay with hold acceleration, edge scrolling,
 * native hover dispatch, and trusted touch taps.
 */
class VirtualCursorView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    var targetWebView: WebView? = null
    var cursorEnabled: Boolean = false
        set(value) {
            field = value
            if (value) {
                wakeCursor()
            } else {
                cursorVisible = false
                stopMoving()
                invalidate()
            }
        }

    private var cursorX = -1f
    private var cursorY = -1f
    private var cursorVisible = false

    private var activeKeyCode = 0
    private var holdStartMs = 0L

    private val handler = Handler(Looper.getMainLooper())
    private val density = resources.displayMetrics.density

    private val outerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(235, 255, 255, 255)
        style = Paint.Style.FILL
        setShadowLayer(6f * density, 0f, 2f * density, Color.argb(140, 0, 0, 0))
    }

    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(37, 99, 235)
        style = Paint.Style.STROKE
        strokeWidth = 2.5f * density
    }

    private val centerDotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(37, 99, 235)
        style = Paint.Style.FILL
    }

    private val hideRunnable = Runnable {
        cursorVisible = false
        invalidate()
    }

    private val moveRunnable = object : Runnable {
        override fun run() {
            if (activeKeyCode == 0 || !cursorEnabled) return
            stepMove(activeKeyCode)
            handler.postDelayed(this, 16L)
        }
    }

    init {
        setLayerType(LAYER_TYPE_SOFTWARE, null)
        isClickable = false
        isFocusable = false
        isFocusableInTouchMode = false
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (cursorX < 0f || cursorY < 0f) {
            cursorX = w / 2f
            cursorY = h / 2f
        } else {
            cursorX = cursorX.coerceIn(0f, w.toFloat())
            cursorY = cursorY.coerceIn(0f, h.toFloat())
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (!cursorEnabled || !cursorVisible || width == 0 || height == 0) return

        val radius = 11f * density
        canvas.drawCircle(cursorX, cursorY, radius, outerPaint)
        canvas.drawCircle(cursorX, cursorY, radius, borderPaint)
        canvas.drawCircle(cursorX, cursorY, 3f * density, centerDotPaint)
    }

    fun handleKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (!cursorEnabled) return false

        when (keyCode) {
            KeyEvent.KEYCODE_DPAD_UP,
            KeyEvent.KEYCODE_DPAD_DOWN,
            KeyEvent.KEYCODE_DPAD_LEFT,
            KeyEvent.KEYCODE_DPAD_RIGHT -> {
                wakeCursor()
                if (event.repeatCount == 0) {
                    activeKeyCode = keyCode
                    holdStartMs = SystemClock.uptimeMillis()
                    stepMove(keyCode)
                    handler.removeCallbacks(moveRunnable)
                    handler.postDelayed(moveRunnable, 80L)
                }
                return true
            }

            KeyEvent.KEYCODE_DPAD_CENTER,
            KeyEvent.KEYCODE_ENTER,
            KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                wakeCursor()
                if (event.repeatCount == 0) {
                    dispatchClickAtCursor()
                }
                return true
            }
        }
        return false
    }

    fun handleKeyUp(keyCode: Int): Boolean {
        if (!cursorEnabled) return false
        if (keyCode == activeKeyCode) {
            stopMoving()
            return true
        }
        return false
    }

    private fun stopMoving() {
        activeKeyCode = 0
        holdStartMs = 0L
        handler.removeCallbacks(moveRunnable)
    }

    private fun wakeCursor() {
        cursorVisible = true
        handler.removeCallbacks(hideRunnable)
        handler.postDelayed(hideRunnable, 6000L)
        invalidate()
    }

    private fun stepMove(keyCode: Int) {
        if (width == 0 || height == 0) return
        val elapsedMs = if (holdStartMs > 0L) (SystemClock.uptimeMillis() - holdStartMs).coerceIn(0L, 600L) else 0L
        val t = elapsedMs / 600f
        // Ramp smoothly from slow precision (4dp) up to max speed (22dp) after ~600ms
        val speed = (4f + 18f * (t * t)) * density
        val edgeMargin = 48f * density
        val scrollAmount = (28f * density).toInt()

        when (keyCode) {
            KeyEvent.KEYCODE_DPAD_UP -> {
                cursorY = (cursorY - speed).coerceAtLeast(0f)
                if (cursorY <= edgeMargin) {
                    targetWebView?.scrollBy(0, -scrollAmount)
                }
            }
            KeyEvent.KEYCODE_DPAD_DOWN -> {
                cursorY = (cursorY + speed).coerceAtMost(height.toFloat())
                if (cursorY >= height - edgeMargin) {
                    targetWebView?.scrollBy(0, scrollAmount)
                }
            }
            KeyEvent.KEYCODE_DPAD_LEFT -> {
                cursorX = (cursorX - speed).coerceAtLeast(0f)
                if (cursorX <= edgeMargin) {
                    targetWebView?.scrollBy(-scrollAmount, 0)
                }
            }
            KeyEvent.KEYCODE_DPAD_RIGHT -> {
                cursorX = (cursorX + speed).coerceAtMost(width.toFloat())
                if (cursorX >= width - edgeMargin) {
                    targetWebView?.scrollBy(scrollAmount, 0)
                }
            }
        }
        dispatchHoverAt(cursorX, cursorY)
        invalidate()
    }

    private fun dispatchHoverAt(x: Float, y: Float) {
        val webView = targetWebView ?: return
        dispatchMouseHover(webView, x, y)
    }

    private fun dispatchClickAtCursor() {
        val webView = targetWebView ?: return
        dispatchTrustedTap(webView, cursorX, cursorY)
    }

    companion object {
        fun dispatchTrustedTap(webView: WebView, x: Float, y: Float) {
            val downTime = SystemClock.uptimeMillis()
            val down = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN, x, y, 0)
            webView.dispatchTouchEvent(down)
            down.recycle()

            webView.postDelayed({
                val upTime = SystemClock.uptimeMillis()
                val up = MotionEvent.obtain(downTime, upTime, MotionEvent.ACTION_UP, x, y, 0)
                webView.dispatchTouchEvent(up)
                up.recycle()
            }, 40L)
        }

        fun dispatchMouseHover(webView: WebView, x: Float, y: Float) {
            val now = SystemClock.uptimeMillis()
            val props = arrayOf(
                MotionEvent.PointerProperties().apply {
                    id = 0
                    toolType = MotionEvent.TOOL_TYPE_MOUSE
                }
            )
            val coords = arrayOf(
                MotionEvent.PointerCoords().apply {
                    this.x = x
                    this.y = y
                }
            )
            val hover = MotionEvent.obtain(
                now,
                now,
                MotionEvent.ACTION_HOVER_MOVE,
                1,
                props,
                coords,
                0,
                0,
                1f,
                1f,
                0,
                0,
                InputDevice.SOURCE_MOUSE,
                0
            )
            webView.dispatchGenericMotionEvent(hover)
            hover.recycle()
        }
    }
}
