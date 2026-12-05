package com.site2tv.template

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.AttributeSet
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.webkit.WebView
import kotlin.math.min

/**
 * Transparent overlay providing a TV remote D-pad controlled virtual mouse cursor.
 */
class VirtualCursorView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    var targetWebView: WebView? = null
    var cursorEnabled: Boolean = true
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
    private var cursorVisible = true

    private var activeKeyCode = 0
    private var holdSteps = 0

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
            holdSteps = min(holdSteps + 1, 20)
            handler.postDelayed(this, 16L)
        }
    }

    init {
        setLayerType(LAYER_TYPE_SOFTWARE, null)
        isClickable = false
        isFocusable = false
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
                    holdSteps = 0
                    stepMove(keyCode)
                    handler.removeCallbacks(moveRunnable)
                    handler.postDelayed(moveRunnable, 90L)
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
        holdSteps = 0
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
        val speed = (7f + holdSteps * 1.1f) * density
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
        invalidate()
    }

    private fun dispatchClickAtCursor() {
        val webView = targetWebView ?: return
        val now = SystemClock.uptimeMillis()
        val down = MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, cursorX, cursorY, 0)
        val up = MotionEvent.obtain(now, now + 45L, MotionEvent.ACTION_UP, cursorX, cursorY, 0)
        webView.dispatchTouchEvent(down)
        webView.dispatchTouchEvent(up)
        down.recycle()
        up.recycle()
    }
}
