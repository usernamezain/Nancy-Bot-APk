/*
 * BotEngine Embedded Terminal Emulator
 * Architecture inspired by Termux (termux-app, GPLv3 — https://github.com/termux/termux-app).
 * Licensed under the GNU General Public License v3.0 (GPLv3).
 */
package com.termux.terminal

import kotlin.math.max
import kotlin.math.min

class TerminalCell(
    var codePoint: Int = ' '.code,
    var fgColor: Int = DEFAULT_FG,
    var bgColor: Int = DEFAULT_BG,
    var bold: Boolean = false,
    var underline: Boolean = false,
    var inverse: Boolean = false
) {
    fun reset() {
        codePoint = ' '.code
        fgColor = DEFAULT_FG
        bgColor = DEFAULT_BG
        bold = false
        underline = false
        inverse = false
    }

    fun copyFrom(other: TerminalCell) {
        codePoint = other.codePoint
        fgColor = other.fgColor
        bgColor = other.bgColor
        bold = other.bold
        underline = other.underline
        inverse = other.inverse
    }

    companion object {
        const val DEFAULT_FG: Int = 0xFFFFFFFF.toInt()
        const val DEFAULT_BG: Int = 0xFF000000.toInt()
    }
}

class TerminalRow(cols: Int) {
    var cells: Array<TerminalCell> = Array(cols.coerceAtLeast(1)) { TerminalCell() }

    fun resize(newCols: Int) {
        val target = newCols.coerceAtLeast(1)
        if (target == cells.size) return
        val next = Array(target) { idx ->
            if (idx < cells.size) cells[idx] else TerminalCell()
        }
        cells = next
    }

    fun clear() {
        for (cell in cells) cell.reset()
    }

    fun clearRange(startCol: Int, endColExclusive: Int) {
        val from = startCol.coerceIn(0, cells.size)
        val to = endColExclusive.coerceIn(0, cells.size)
        for (i in from until to) {
            cells[i].reset()
        }
    }

    fun copyOf(): TerminalRow {
        val copy = TerminalRow(cells.size)
        for (i in cells.indices) {
            copy.cells[i].copyFrom(cells[i])
        }
        return copy
    }

    fun toPlainText(): String {
        val sb = StringBuilder()
        var lastNonSpace = -1
        for (i in cells.indices) {
            val cp = cells[i].codePoint
            if (cp != ' '.code && cp != 0) lastNonSpace = i
        }
        for (i in 0..lastNonSpace) {
            val cp = cells[i].codePoint
            sb.appendCodePoint(if (cp == 0) ' '.code else cp)
        }
        return sb.toString()
    }
}

class TerminalEmulator(
    initialColumns: Int = 80,
    initialRows: Int = 24,
    private val maxScrollback: Int = 2000
) {
    private val lock = Any()

    var columns: Int = initialColumns.coerceAtLeast(20)
        private set
    var rows: Int = initialRows.coerceAtLeast(6)
        private set

    var cursorRow: Int = 0
        private set
    var cursorCol: Int = 0
        private set
    var cursorVisible: Boolean = true
        private set
    var title: String = "BotEngine Terminal"
        private set

    private var currentFg: Int = TerminalCell.DEFAULT_FG
    private var currentBg: Int = TerminalCell.DEFAULT_BG
    private var currentBold: Boolean = false
    private var currentUnderline: Boolean = false
    private var currentInverse: Boolean = false

    private var primaryScreen: MutableList<TerminalRow> = MutableList(rows) { TerminalRow(columns) }
    private var altScreen: MutableList<TerminalRow>? = null
    private val scrollback = ArrayDeque<TerminalRow>()

    private var savedCursorRow = 0
    private var savedCursorCol = 0

    private enum class EscapeState {
        NONE, ESC, CSI, OSC, OSC_ESC
    }

    private var escState = EscapeState.NONE
    private val escBuffer = StringBuilder()
    private var pendingUtf8Bytes = ByteArray(4)
    private var pendingUtf8Len = 0
    private var expectedUtf8Len = 0

    var onScreenUpdated: (() -> Unit)? = null
    var onTitleChanged: ((String) -> Unit)? = null

    private fun activeScreen(): MutableList<TerminalRow> = altScreen ?: primaryScreen

    fun resize(newColumns: Int, newRows: Int) {
        val targetCols = newColumns.coerceIn(20, 320)
        val targetRows = newRows.coerceIn(6, 160)
        synchronized(lock) {
            if (targetCols == columns && targetRows == rows) return
            columns = targetCols
            rows = targetRows

            primaryScreen.forEach { it.resize(targetCols) }
            while (primaryScreen.size < targetRows) {
                primaryScreen.add(TerminalRow(targetCols))
            }
            while (primaryScreen.size > targetRows) {
                val top = primaryScreen.removeAt(0)
                pushScrollback(top)
            }

            altScreen?.let { alt ->
                alt.forEach { it.resize(targetCols) }
                while (alt.size < targetRows) alt.add(TerminalRow(targetCols))
                while (alt.size > targetRows) alt.removeAt(0)
            }

            cursorRow = cursorRow.coerceIn(0, rows - 1)
            cursorCol = cursorCol.coerceIn(0, columns - 1)
        }
        onScreenUpdated?.invoke()
    }

    fun clearAll() {
        synchronized(lock) {
            scrollback.clear()
            activeScreen().forEach { it.clear() }
            cursorRow = 0
            cursorCol = 0
        }
        onScreenUpdated?.invoke()
    }

    fun appendSystemLine(line: String) {
        val normalized = line.replace("\r\n", "\n").replace("\n", "\r\n") + "\r\n"
        appendText(normalized)
    }

    fun appendText(text: String) {
        val bytes = text.toByteArray(Charsets.UTF_8)
        appendBytes(bytes, bytes.size)
    }

    fun appendBytes(buffer: ByteArray, length: Int) {
        var titleUpdated: String? = null
        synchronized(lock) {
            var i = 0
            while (i < length) {
                val b = buffer[i].toInt() and 0xFF
                i++
                if (expectedUtf8Len > 0) {
                    if ((b and 0xC0) == 0x80) {
                        pendingUtf8Bytes[pendingUtf8Len++] = b.toByte()
                        if (pendingUtf8Len == expectedUtf8Len) {
                            val decoded = String(pendingUtf8Bytes, 0, pendingUtf8Len, Charsets.UTF_8)
                            expectedUtf8Len = 0
                            pendingUtf8Len = 0
                            for (cp in decoded.codePoints().toArray()) {
                                processCodePoint(cp)?.let { titleUpdated = it }
                            }
                        }
                        continue
                    } else {
                        expectedUtf8Len = 0
                        pendingUtf8Len = 0
                    }
                }

                when {
                    b < 0x80 -> processCodePoint(b)?.let { titleUpdated = it }
                    (b and 0xE0) == 0xC0 -> {
                        pendingUtf8Bytes[0] = b.toByte()
                        pendingUtf8Len = 1
                        expectedUtf8Len = 2
                    }
                    (b and 0xF0) == 0xE0 -> {
                        pendingUtf8Bytes[0] = b.toByte()
                        pendingUtf8Len = 1
                        expectedUtf8Len = 3
                    }
                    (b and 0xF8) == 0xF0 -> {
                        pendingUtf8Bytes[0] = b.toByte()
                        pendingUtf8Len = 1
                        expectedUtf8Len = 4
                    }
                    else -> processCodePoint(0xFFFD)
                }
            }
        }
        titleUpdated?.let { onTitleChanged?.invoke(it) }
        onScreenUpdated?.invoke()
    }

    private fun processCodePoint(cp: Int): String? {
        var changedTitle: String? = null
        when (escState) {
            EscapeState.NONE -> {
                when (cp) {
                    0x1B -> {
                        escState = EscapeState.ESC
                        escBuffer.setLength(0)
                    }
                    0x07 -> Unit // BEL
                    0x08 -> {
                        if (cursorCol > 0) cursorCol--
                    }
                    0x09 -> {
                        val nextTab = ((cursorCol / 8) + 1) * 8
                        cursorCol = min(nextTab, columns - 1)
                    }
                    0x0A -> {
                        cursorCol = 0
                        lineFeed()
                    }
                    0x0D -> cursorCol = 0
                    else -> {
                        if (cp >= 0x20) {
                            emitPrintable(cp)
                        }
                    }
                }
            }
            EscapeState.ESC -> {
                when (cp) {
                    '['.code -> {
                        escState = EscapeState.CSI
                        escBuffer.setLength(0)
                    }
                    ']'.code -> {
                        escState = EscapeState.OSC
                        escBuffer.setLength(0)
                    }
                    '7'.code -> {
                        savedCursorRow = cursorRow
                        savedCursorCol = cursorCol
                        escState = EscapeState.NONE
                    }
                    '8'.code -> {
                        cursorRow = savedCursorRow.coerceIn(0, rows - 1)
                        cursorCol = savedCursorCol.coerceIn(0, columns - 1)
                        escState = EscapeState.NONE
                    }
                    'c'.code -> {
                        resetAttributes()
                        activeScreen().forEach { it.clear() }
                        cursorRow = 0
                        cursorCol = 0
                        escState = EscapeState.NONE
                    }
                    else -> escState = EscapeState.NONE
                }
            }
            EscapeState.CSI -> {
                if (cp in 0x40..0x7E) {
                    handleCsi(escBuffer.toString(), cp)
                    escState = EscapeState.NONE
                } else {
                    if (escBuffer.length < 128) escBuffer.appendCodePoint(cp)
                }
            }
            EscapeState.OSC -> {
                when (cp) {
                    0x07 -> {
                        changedTitle = handleOsc(escBuffer.toString())
                        escState = EscapeState.NONE
                    }
                    0x1B -> escState = EscapeState.OSC_ESC
                    else -> if (escBuffer.length < 256) escBuffer.appendCodePoint(cp)
                }
            }
            EscapeState.OSC_ESC -> {
                if (cp == '\\'.code) {
                    changedTitle = handleOsc(escBuffer.toString())
                }
                escState = EscapeState.NONE
            }
        }
        return changedTitle
    }

    private fun handleOsc(seq: String): String? {
        val semi = seq.indexOf(';')
        if (semi > 0) {
            val code = seq.substring(0, semi)
            if (code == "0" || code == "2") {
                title = seq.substring(semi + 1).ifBlank { "BotEngine Terminal" }
                return title
            }
        }
        return null
    }

    private fun handleCsi(rawParams: String, finalChar: Int) {
        val isPrivate = rawParams.startsWith("?")
        val paramStr = if (isPrivate) rawParams.substring(1) else rawParams
        val params = if (paramStr.isEmpty()) emptyList() else paramStr.split(';').map {
            it.toIntOrNull() ?: 0
        }
        fun param(index: Int, default: Int): Int {
            val v = params.getOrNull(index) ?: return default
            return if (v == 0) default else v
        }

        val screen = activeScreen()
        when (finalChar) {
            'A'.code -> cursorRow = max(0, cursorRow - param(0, 1))
            'B'.code -> cursorRow = min(rows - 1, cursorRow + param(0, 1))
            'C'.code -> cursorCol = min(columns - 1, cursorCol + param(0, 1))
            'D'.code -> cursorCol = max(0, cursorCol - param(0, 1))
            'E'.code -> {
                cursorRow = min(rows - 1, cursorRow + param(0, 1))
                cursorCol = 0
            }
            'F'.code -> {
                cursorRow = max(0, cursorRow - param(0, 1))
                cursorCol = 0
            }
            'G'.code -> cursorCol = (param(0, 1) - 1).coerceIn(0, columns - 1)
            'H'.code, 'f'.code -> {
                cursorRow = (param(0, 1) - 1).coerceIn(0, rows - 1)
                cursorCol = (param(1, 1) - 1).coerceIn(0, columns - 1)
            }
            'J'.code -> {
                val mode = params.getOrNull(0) ?: 0
                when (mode) {
                    0 -> {
                        screen[cursorRow].clearRange(cursorCol, columns)
                        for (r in cursorRow + 1 until rows) screen[r].clear()
                    }
                    1 -> {
                        for (r in 0 until cursorRow) screen[r].clear()
                        screen[cursorRow].clearRange(0, cursorCol + 1)
                    }
                    2, 3 -> {
                        if (mode == 3) scrollback.clear()
                        screen.forEach { it.clear() }
                        cursorRow = 0
                        cursorCol = 0
                    }
                }
            }
            'K'.code -> {
                val mode = params.getOrNull(0) ?: 0
                when (mode) {
                    0 -> screen[cursorRow].clearRange(cursorCol, columns)
                    1 -> screen[cursorRow].clearRange(0, cursorCol + 1)
                    2 -> screen[cursorRow].clear()
                }
            }
            's'.code -> {
                savedCursorRow = cursorRow
                savedCursorCol = cursorCol
            }
            'u'.code -> {
                cursorRow = savedCursorRow.coerceIn(0, rows - 1)
                cursorCol = savedCursorCol.coerceIn(0, columns - 1)
            }
            'h'.code -> if (isPrivate) {
                for (p in params) {
                    when (p) {
                        25 -> cursorVisible = true
                        1049, 47 -> if (altScreen == null) {
                            altScreen = MutableList(rows) { TerminalRow(columns) }
                            cursorRow = 0
                            cursorCol = 0
                        }
                    }
                }
            }
            'l'.code -> if (isPrivate) {
                for (p in params) {
                    when (p) {
                        25 -> cursorVisible = false
                        1049, 47 -> {
                            altScreen = null
                            cursorRow = cursorRow.coerceIn(0, rows - 1)
                            cursorCol = cursorCol.coerceIn(0, columns - 1)
                        }
                    }
                }
            }
            'm'.code -> applySgr(if (params.isEmpty()) listOf(0) else params)
        }
    }

    private fun applySgr(codes: List<Int>) {
        var idx = 0
        while (idx < codes.size) {
            when (val code = codes[idx]) {
                0 -> resetAttributes()
                1 -> currentBold = true
                4 -> currentUnderline = true
                7 -> currentInverse = true
                22 -> currentBold = false
                24 -> currentUnderline = false
                27 -> currentInverse = false
                in 30..37 -> currentFg = ANSI_COLORS[code - 30]
                38 -> {
                    val mode = codes.getOrNull(idx + 1)
                    if (mode == 5 && idx + 2 < codes.size) {
                        currentFg = xterm256Color(codes[idx + 2])
                        idx += 2
                    } else if (mode == 2 && idx + 4 < codes.size) {
                        currentFg = argbColor(codes[idx + 2], codes[idx + 3], codes[idx + 4])
                        idx += 4
                    }
                }
                39 -> currentFg = TerminalCell.DEFAULT_FG
                in 40..47 -> currentBg = ANSI_COLORS[code - 40]
                48 -> {
                    val mode = codes.getOrNull(idx + 1)
                    if (mode == 5 && idx + 2 < codes.size) {
                        currentBg = xterm256Color(codes[idx + 2])
                        idx += 2
                    } else if (mode == 2 && idx + 4 < codes.size) {
                        currentBg = argbColor(codes[idx + 2], codes[idx + 3], codes[idx + 4])
                        idx += 4
                    }
                }
                49 -> currentBg = TerminalCell.DEFAULT_BG
                in 90..97 -> currentFg = ANSI_BRIGHT_COLORS[code - 90]
                in 100..107 -> currentBg = ANSI_BRIGHT_COLORS[code - 100]
            }
            idx++
        }
    }

    private fun resetAttributes() {
        currentFg = TerminalCell.DEFAULT_FG
        currentBg = TerminalCell.DEFAULT_BG
        currentBold = false
        currentUnderline = false
        currentInverse = false
    }

    private fun emitPrintable(cp: Int) {
        if (cursorCol >= columns) {
            cursorCol = 0
            lineFeed()
        }
        val cell = activeScreen()[cursorRow].cells[cursorCol]
        cell.codePoint = cp
        cell.fgColor = currentFg
        cell.bgColor = currentBg
        cell.bold = currentBold
        cell.underline = currentUnderline
        cell.inverse = currentInverse
        cursorCol++
    }

    private fun lineFeed() {
        val screen = activeScreen()
        if (cursorRow < rows - 1) {
            cursorRow++
        } else {
            val evicted = screen.removeAt(0)
            if (altScreen == null) {
                pushScrollback(evicted)
            }
            screen.add(TerminalRow(columns))
        }
    }

    private fun pushScrollback(row: TerminalRow) {
        scrollback.addLast(row.copyOf())
        while (scrollback.size > maxScrollback) {
            scrollback.removeFirst()
        }
    }

    data class ScreenSnapshot(
        val columns: Int,
        val rows: Int,
        val scrollbackCount: Int,
        val visibleRows: List<TerminalRow>,
        val cursorRow: Int,
        val cursorCol: Int,
        val cursorVisible: Boolean
    )

    fun snapshot(scrollOffsetRowsFromBottom: Int = 0): ScreenSnapshot {
        synchronized(lock) {
            val screen = activeScreen()
            val sbCount = if (altScreen == null) scrollback.size else 0
            val clampedOffset = scrollOffsetRowsFromBottom.coerceIn(0, sbCount)
            val visible = ArrayList<TerminalRow>(rows)
            if (clampedOffset == 0) {
                for (r in 0 until rows) visible.add(screen[r].copyOf())
            } else {
                val combinedStart = sbCount - clampedOffset
                for (i in 0 until rows) {
                    val idx = combinedStart + i
                    val src = if (idx < sbCount) scrollback[idx] else screen[idx - sbCount]
                    visible.add(src.copyOf())
                }
            }
            return ScreenSnapshot(
                columns = columns,
                rows = rows,
                scrollbackCount = sbCount,
                visibleRows = visible,
                cursorRow = if (clampedOffset == 0) cursorRow else -1,
                cursorCol = cursorCol,
                cursorVisible = cursorVisible && clampedOffset == 0
            )
        }
    }

    fun exportAllText(): String {
        synchronized(lock) {
            val lines = ArrayList<String>(scrollback.size + rows)
            for (row in scrollback) lines.add(row.toPlainText())
            for (row in activeScreen()) lines.add(row.toPlainText())
            while (lines.isNotEmpty() && lines.last().isEmpty()) {
                lines.removeAt(lines.lastIndex)
            }
            return lines.joinToString("\n")
        }
    }

    companion object {
        private val ANSI_COLORS = intArrayOf(
            0xFF000000.toInt(),
            0xFFFF453A.toInt(),
            0xFF7ED321.toInt(),
            0xFFF5A623.toInt(),
            0xFF38BDF8.toInt(),
            0xFFC084FC.toInt(),
            0xFF2DD4BF.toInt(),
            0xFFE5E5E5.toInt()
        )

        private val ANSI_BRIGHT_COLORS = intArrayOf(
            0xFF666666.toInt(),
            0xFFFF6961.toInt(),
            0xFF9BE74A.toInt(),
            0xFFFFD60A.toInt(),
            0xFF60A5FA.toInt(),
            0xFFD8B4FE.toInt(),
            0xFF5EEAD4.toInt(),
            0xFFFFFFFF.toInt()
        )

        private fun xterm256Color(idx: Int): Int {
            val n = idx.coerceIn(0, 255)
            return when {
                n < 8 -> ANSI_COLORS[n]
                n < 16 -> ANSI_BRIGHT_COLORS[n - 8]
                n < 232 -> {
                    val v = n - 16
                    val r = (v / 36)
                    val g = (v % 36) / 6
                    val b = v % 6
                    fun c(step: Int) = if (step == 0) 0 else 55 + step * 40
                    argbColor(c(r), c(g), c(b))
                }
                else -> {
                    val gray = 8 + (n - 232) * 10
                    argbColor(gray, gray, gray)
                }
            }
        }

        private fun argbColor(r: Int, g: Int, b: Int): Int {
            val rr = r.coerceIn(0, 255)
            val gg = g.coerceIn(0, 255)
            val bb = b.coerceIn(0, 255)
            return (0xFF shl 24) or (rr shl 16) or (gg shl 8) or bb
        }
    }
}
