/*
 * BotEngine Embedded TerminalView
 * Architecture inspired by Termux (termux-app, GPLv3 — https://github.com/termux/termux-app).
 * Licensed under the GNU General Public License v3.0 (GPLv3).
 */
package com.termux.view

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.text.InputType
import android.util.AttributeSet
import android.util.TypedValue
import android.view.GestureDetector
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import com.termux.terminal.TerminalCell
import com.termux.terminal.TerminalSession
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToInt

class TerminalView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var currentSession: TerminalSession? = null
    private var ctrlLatched: Boolean = false
    private var altLatched: Boolean = false
    private var scrollOffsetRows: Int = 0
    private var scrollRemainderPx: Float = 0f

    private var textSizeSp: Float = 12.5f
    private var charWidth: Float = 16f
    private var rowHeight: Float = 32f
    private var fontAscent: Float = -24f

    private val bgPaint = Paint().apply {
        color = 0xFF000000.toInt()
        style = Paint.Style.FILL
    }

    private val cellBgPaint = Paint().apply {
        style = Paint.Style.FILL
    }

    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.MONOSPACE
        color = TerminalCell.DEFAULT_FG
    }

    private val cursorPaint = Paint().apply {
        color = 0xFF7ED321.toInt()
        style = Paint.Style.FILL
    }

    private val cursorStrokePaint = Paint().apply {
        color = 0xFF7ED321.toInt()
        style = Paint.Style.STROKE
        strokeWidth = 2f
    }

    var onModifiersConsumed: (() -> Unit)? = null

    private val gestureDetector = GestureDetector(
        context,
        object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean = true

            override fun onSingleTapUp(e: MotionEvent): Boolean {
                requestFocus()
                showSoftKeyboard()
                return true
            }

            override fun onScroll(
                e1: MotionEvent?,
                e2: MotionEvent,
                distanceX: Float,
                distanceY: Float
            ): Boolean {
                val session = currentSession ?: return false
                val snapshot = session.emulator.snapshot(scrollOffsetRows)
                if (snapshot.scrollbackCount == 0) return false
                scrollRemainderPx += distanceY
                val rowDelta = (scrollRemainderPx / rowHeight).toInt()
                if (rowDelta != 0) {
                    scrollRemainderPx -= rowDelta * rowHeight
                    // Dragging down (distanceY < 0) moves up into older scrollback
                    scrollOffsetRows = (scrollOffsetRows - rowDelta).coerceIn(0, snapshot.scrollbackCount)
                    invalidate()
                }
                return true
            }
        }
    )

    private val scaleDetector = ScaleGestureDetector(
        context,
        object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                val nextSize = (textSizeSp * detector.scaleFactor).coerceIn(9f, 22f)
                if (nextSize != textSizeSp) {
                    setTextSizeSp(nextSize)
                }
                return true
            }
        }
    )

    init {
        isFocusable = true
        isFocusableInTouchMode = true
        setBackgroundColor(0xFF000000.toInt())
        updateFontMetrics()
    }

    fun attachSession(session: TerminalSession?) {
        if (currentSession === session) return
        currentSession?.onSessionOutputChanged = null
        currentSession = session
        session?.onSessionOutputChanged = {
            scrollOffsetRows = 0
            invalidate()
        }
        resizeEmulatorToView()
        invalidate()
    }

    fun setTypeface(tf: Typeface) {
        textPaint.typeface = tf
        updateFontMetrics()
        resizeEmulatorToView()
        invalidate()
    }

    fun setTextSizeSp(sp: Float) {
        textSizeSp = sp.coerceIn(9f, 22f)
        updateFontMetrics()
        resizeEmulatorToView()
        invalidate()
    }

    fun setCursorColor(color: Int) {
        cursorPaint.color = color
        cursorStrokePaint.color = color
        invalidate()
    }

    fun setModifierState(ctrlActive: Boolean, altActive: Boolean) {
        ctrlLatched = ctrlActive
        altLatched = altActive
    }

    fun scrollToBottom() {
        scrollOffsetRows = 0
        invalidate()
    }

    fun showSoftKeyboard() {
        requestFocus()
        val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        imm?.showSoftInput(this, InputMethodManager.SHOW_IMPLICIT)
    }

    private fun updateFontMetrics() {
        val px = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_SP,
            textSizeSp,
            resources.displayMetrics
        )
        textPaint.textSize = px
        val fm = textPaint.fontMetrics
        rowHeight = max(16f, (fm.descent - fm.ascent + fm.leading))
        fontAscent = fm.ascent
        charWidth = max(8f, textPaint.measureText("M"))
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        resizeEmulatorToView()
    }

    private fun resizeEmulatorToView() {
        val session = currentSession ?: return
        val usableW = (width - paddingLeft - paddingRight).coerceAtLeast(1)
        val usableH = (height - paddingTop - paddingBottom).coerceAtLeast(1)
        if (usableW <= 1 || usableH <= 1) return
        val cols = floor(usableW / charWidth).toInt().coerceIn(24, 240)
        val rows = floor(usableH / rowHeight).toInt().coerceIn(8, 120)
        session.resize(cols, rows)
    }

    override fun onCheckIsTextEditor(): Boolean = true

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection {
        outAttrs.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        outAttrs.imeOptions = EditorInfo.IME_FLAG_NO_FULLSCREEN or EditorInfo.IME_ACTION_NONE
        return object : BaseInputConnection(this, true) {
            override fun commitText(text: CharSequence?, newCursorPosition: Int): Boolean {
                val str = text?.toString().orEmpty()
                if (str.isNotEmpty()) {
                    handleCommittedText(str)
                }
                return true
            }

            override fun deleteSurroundingText(beforeLength: Int, afterLength: Int): Boolean {
                repeat(beforeLength.coerceAtLeast(1)) {
                    currentSession?.write("\u007F")
                }
                return true
            }

            override fun sendKeyEvent(event: KeyEvent): Boolean {
                if (event.action == KeyEvent.ACTION_DOWN) {
                    if (handleKeyCode(event.keyCode, event)) return true
                }
                return super.sendKeyEvent(event)
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (handleKeyCode(keyCode, event)) return true
        return super.onKeyDown(keyCode, event)
    }

    private fun handleCommittedText(str: String) {
        val session = currentSession ?: return
        scrollOffsetRows = 0
        if ((ctrlLatched || altLatched) && str.length == 1) {
            sendModifiedCodePoint(str[0].code)
            return
        }
        session.write(str)
    }

    private fun sendModifiedCodePoint(codePoint: Int) {
        val session = currentSession ?: return
        var resulting = codePoint
        if (ctrlLatched) {
            resulting = when (resulting) {
                in 'a'.code..'z'.code -> resulting - 'a'.code + 1
                in 'A'.code..'Z'.code -> resulting - 'A'.code + 1
                ' '.code, '@'.code -> 0
                '['.code -> 27
                '\\'.code -> 28
                ']'.code -> 29
                '^'.code -> 30
                '_'.code -> 31
                else -> resulting
            }
        }
        val useAlt = altLatched
        ctrlLatched = false
        altLatched = false
        onModifiersConsumed?.invoke()
        if (resulting == 3) {
            session.sendInterrupt()
        } else {
            session.writeCodePoint(prependEscape = useAlt, codePoint = resulting)
        }
    }

    private fun handleKeyCode(keyCode: Int, event: KeyEvent): Boolean {
        val session = currentSession ?: return false
        scrollOffsetRows = 0
        val effectiveCtrl = ctrlLatched || event.isCtrlPressed
        val effectiveAlt = altLatched || event.isAltPressed

        when (keyCode) {
            KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                session.write("\r")
                return true
            }
            KeyEvent.KEYCODE_DEL -> {
                session.write("\u007F")
                return true
            }
            KeyEvent.KEYCODE_TAB -> {
                session.write("\t")
                return true
            }
            KeyEvent.KEYCODE_ESCAPE -> {
                session.write("\u001B")
                return true
            }
            KeyEvent.KEYCODE_DPAD_UP -> {
                session.write("\u001B[A")
                return true
            }
            KeyEvent.KEYCODE_DPAD_DOWN -> {
                session.write("\u001B[B")
                return true
            }
            KeyEvent.KEYCODE_DPAD_RIGHT -> {
                session.write("\u001B[C")
                return true
            }
            KeyEvent.KEYCODE_DPAD_LEFT -> {
                session.write("\u001B[D")
                return true
            }
        }

        val unicode = event.unicodeChar
        if (unicode > 0) {
            if (effectiveCtrl || effectiveAlt) {
                ctrlLatched = effectiveCtrl
                altLatched = effectiveAlt
                sendModifiedCodePoint(unicode)
            } else {
                session.writeCodePoint(prependEscape = false, codePoint = unicode)
            }
            return true
        }
        return false
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(event)
        gestureDetector.onTouchEvent(event)
        return true
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), bgPaint)

        val session = currentSession ?: return
        val snapshot = session.emulator.snapshot(scrollOffsetRows)
        val startX = paddingLeft.toFloat()
        val startY = paddingTop.toFloat()

        val singleChar = CharArray(2)
        for (rowIdx in snapshot.visibleRows.indices) {
            val row = snapshot.visibleRows[rowIdx]
            val cellTop = startY + rowIdx * rowHeight
            val cellBottom = cellTop + rowHeight
            val baseline = cellTop - fontAscent

            for (colIdx in row.cells.indices) {
                val cell = row.cells[colIdx]
                val x = startX + colIdx * charWidth
                val isCursor = snapshot.cursorVisible &&
                    rowIdx == snapshot.cursorRow &&
                    colIdx == snapshot.cursorCol

                var fg = if (cell.inverse) cell.bgColor else cell.fgColor
                var bg = if (cell.inverse) cell.fgColor else cell.bgColor

                if (bg != TerminalCell.DEFAULT_BG) {
                    cellBgPaint.color = bg
                    canvas.drawRect(x, cellTop, x + charWidth + 0.5f, cellBottom, cellBgPaint)
                }

                if (isCursor) {
                    if (hasFocus()) {
                        canvas.drawRect(x, cellTop + 1f, x + charWidth, cellBottom - 1f, cursorPaint)
                        fg = 0xFF000000.toInt()
                    } else {
                        canvas.drawRect(x, cellTop + 1f, x + charWidth, cellBottom - 1f, cursorStrokePaint)
                    }
                }

                val cp = cell.codePoint
                if (cp != ' '.code && cp != 0) {
                    textPaint.color = fg
                    textPaint.isFakeBoldText = cell.bold
                    textPaint.isUnderlineText = cell.underline
                    val count = Character.toChars(cp, singleChar, 0)
                    canvas.drawText(singleChar, 0, count, x, baseline, textPaint)
                }
            }
        }

        if (scrollOffsetRows > 0) {
            val indicatorText = "SCROLL -$scrollOffsetRows"
            textPaint.color = 0xFF7ED321.toInt()
            textPaint.isFakeBoldText = true
            val tw = textPaint.measureText(indicatorText)
            val badgeX = (width - paddingRight - tw - 24f).coerceAtLeast(startX)
            cellBgPaint.color = 0xDD141414.toInt()
            canvas.drawRoundRect(
                badgeX,
                startY + 4f,
                badgeX + tw + 16f,
                startY + rowHeight + 4f,
                8f,
                8f,
                cellBgPaint
            )
            canvas.drawText(indicatorText, badgeX + 8f, startY - fontAscent + 4f, textPaint)
        }
    }

    fun dpToPx(dp: Float): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            dp,
            resources.displayMetrics
        ).roundToInt()
    }
}
