/*
 * BotEngine Embedded Terminal Session
 * Architecture inspired by Termux (termux-app, GPLv3 — https://github.com/termux/termux-app).
 * Licensed under the GNU General Public License v3.0 (GPLv3).
 */
package com.termux.terminal

import android.os.Build
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.nio.charset.StandardCharsets

data class TerminalSessionState(
    val isRunning: Boolean = false,
    val shellPath: String = "/system/bin/sh",
    val usingTermuxBootstrap: Boolean = false,
    val usingPty: Boolean = false,
    val workingDirectory: String = "",
    val exitCode: Int? = null,
    val title: String = "BotEngine Terminal"
)

class TerminalSession(
    initialColumns: Int = 80,
    initialRows: Int = 24
) {
    val emulator = TerminalEmulator(initialColumns = initialColumns, initialRows = initialRows)

    private val _state = MutableStateFlow(TerminalSessionState())
    val state: StateFlow<TerminalSessionState> = _state.asStateFlow()

    private val mainHandler: Handler? = runCatching {
        Looper.getMainLooper()?.let { Handler(it) }
    }.getOrNull()
    private val writeLock = Any()
    private val lineInputBuffer = StringBuilder()
    private val outputLineAccumulator = StringBuilder()

    @Volatile
    private var process: Process? = null

    @Volatile
    private var processInput: OutputStream? = null

    @Volatile
    private var readerThread: Thread? = null

    @Volatile
    private var waiterThread: Thread? = null

    @Volatile
    private var lastWorkingDir: File? = null

    @Volatile
    private var lastPrefixDir: File? = null

    @Volatile
    private var lastHomeDir: File? = null

    @Volatile
    private var lastExtraEnv: Map<String, String> = emptyMap()

    @Volatile
    private var usingPtyMode: Boolean = false

    @Volatile
    var onSessionOutputChanged: (() -> Unit)? = null

    @Volatile
    var onOutputLine: ((String) -> Unit)? = null

    init {
        emulator.onScreenUpdated = {
            val handler = mainHandler
            if (handler != null) {
                handler.post { onSessionOutputChanged?.invoke() }
            } else {
                onSessionOutputChanged?.invoke()
            }
        }
        emulator.onTitleChanged = { nextTitle ->
            _state.value = _state.value.copy(title = nextTitle)
        }
    }

    fun start(
        workingDir: File,
        prefixDir: File,
        homeDir: File = workingDir,
        extraEnv: Map<String, String> = emptyMap(),
        printBanner: Boolean = true
    ) {
        synchronized(writeLock) {
            if (isProcessAlive(process)) {
                return
            }
            lastWorkingDir = workingDir
            lastPrefixDir = prefixDir
            lastHomeDir = homeDir
            lastExtraEnv = extraEnv
            lineInputBuffer.setLength(0)

            workingDir.mkdirs()
            val tmpDir = File(prefixDir, "tmp").apply { mkdirs() }
            val bashBin = File(prefixDir, "bin/bash")
            val shBin = File(prefixDir, "bin/sh")
            val scriptBin = File(prefixDir, "bin/script")
            val hasBootstrapBash = bashBin.exists() && bashBin.canExecute() &&
                canExecuteShellBinary(bashBin, prefixDir, homeDir)
            val hasBootstrapSh = !hasBootstrapBash && shBin.exists() && shBin.canExecute() &&
                canExecuteShellBinary(shBin, prefixDir, homeDir)

            val shellPath = when {
                hasBootstrapBash -> bashBin.absolutePath
                hasBootstrapSh -> shBin.absolutePath
                else -> "/system/bin/sh"
            }

            val usePty = hasBootstrapBash && scriptBin.exists() && scriptBin.canExecute() &&
                canExecuteShellBinary(scriptBin, prefixDir, homeDir, listOf("-qfc", "true", "/dev/null"))
            usingPtyMode = usePty

            val command = when {
                usePty -> listOf(scriptBin.absolutePath, "-qfc", "\"$shellPath\" --norc --noprofile -i", "/dev/null")
                hasBootstrapBash -> listOf(shellPath, "--norc", "--noprofile")
                else -> listOf(shellPath)
            }

            val pb = ProcessBuilder(command)
            pb.directory(workingDir)
            pb.redirectErrorStream(true)

            val env = pb.environment()
            val usrBin = File(prefixDir, "bin").absolutePath
            val usrApplets = File(prefixDir, "bin/applets").absolutePath
            val usrLib = File(prefixDir, "lib").absolutePath
            val existingPath = env["PATH"] ?: "/system/bin:/system/xbin"
            env["HOME"] = homeDir.absolutePath
            env["PREFIX"] = prefixDir.absolutePath
            env["TERM"] = "xterm-256color"
            env["COLORTERM"] = "truecolor"
            env["TMPDIR"] = tmpDir.absolutePath
            env["LANG"] = "en_US.UTF-8"
            env["PATH"] = "$usrBin:$usrApplets:$existingPath"
            val existingLd = env["LD_LIBRARY_PATH"]
            env["LD_LIBRARY_PATH"] = if (existingLd.isNullOrBlank()) usrLib else "$usrLib:$existingLd"
            val certFile = File(prefixDir, "etc/tls/cert.pem")
            if (certFile.exists()) {
                env["SSL_CERT_FILE"] = certFile.absolutePath
            }
            env["PS1"] = if (hasBootstrapBash) {
                "\\[\\e[1;32m\\]botengine\\[\\e[0m\\]:\\[\\e[1;37m\\]\\w\\[\\e[0m\\]\\$ "
            } else {
                "botengine\$ "
            }
            for ((k, v) in extraEnv) {
                env[k] = v
            }

            try {
                val proc = pb.start()
                process = proc
                processInput = proc.outputStream
                _state.value = TerminalSessionState(
                    isRunning = true,
                    shellPath = shellPath,
                    usingTermuxBootstrap = hasBootstrapBash || hasBootstrapSh,
                    usingPty = usePty,
                    workingDirectory = workingDir.absolutePath,
                    exitCode = null,
                    title = if (hasBootstrapBash) "bash (Termux)" else "sh (Android)"
                )

                if (printBanner) {
                    val shellTag = if (hasBootstrapBash) {
                        "\u001B[1;32m[PTY]\u001B[0m Termux bash active: $shellPath"
                    } else {
                        "\u001B[1;33m[SHELL]\u001B[0m Android sh active: $shellPath"
                    }
                    emulator.appendSystemLine(shellTag)
                    emulator.appendSystemLine("\u001B[90m[CWD]\u001B[0m ${workingDir.absolutePath}")
                    if (!usePty) {
                        emitPrompt()
                    }
                }

                startStreams(proc, proc.inputStream)
            } catch (e: Exception) {
                _state.value = _state.value.copy(isRunning = false, exitCode = -1)
                emulator.appendSystemLine("\u001B[1;31m[ERR]\u001B[0m Failed to start shell ($shellPath): ${e.message}")
            }
        }
    }

    private fun startStreams(proc: Process, inputStream: InputStream) {
        readerThread = Thread({
            val buf = ByteArray(4096)
            try {
                while (!Thread.currentThread().isInterrupted) {
                    val read = inputStream.read(buf)
                    if (read == -1) break
                    if (read > 0) {
                        emulator.appendBytes(buf, read)
                        dispatchLines(buf, read)
                    }
                }
            } catch (_: Exception) {
            }
        }, "BotEngine-TermReader").apply {
            isDaemon = true
            start()
        }

        waiterThread = Thread({
            val code = try {
                proc.waitFor()
            } catch (_: InterruptedException) {
                -1
            }
            if (process === proc) {
                processInput = null
                process = null
                _state.value = _state.value.copy(isRunning = false, exitCode = code)
                emulator.appendSystemLine("\r\n\u001B[1;33m[EXIT]\u001B[0m Shell exited (code $code).")
            }
        }, "BotEngine-TermWaiter").apply {
            isDaemon = true
            start()
        }
    }

    private fun dispatchLines(buf: ByteArray, len: Int) {
        val listener = onOutputLine ?: return
        val chunk = String(buf, 0, len, StandardCharsets.UTF_8)
        for (ch in chunk) {
            if (ch == '\n') {
                val clean = ANSI_STRIP_REGEX.replace(outputLineAccumulator.toString(), "").trimEnd('\r')
                outputLineAccumulator.setLength(0)
                if (clean.isNotEmpty()) {
                    listener.invoke(clean)
                }
            } else {
                if (outputLineAccumulator.length < 4096) {
                    outputLineAccumulator.append(ch)
                }
            }
        }
    }

    fun appendLocalLine(line: String) {
        emulator.appendSystemLine(line)
    }

    fun sendCommand(command: String) {
        val clean = command.trimEnd('\r', '\n')
        if (clean.isEmpty()) return
        ensureStarted()
        if (interceptAndroidShCommandIfNeeded(clean, echoCommand = true)) {
            return
        }
        if (usingPtyMode) {
            writeRaw("$clean\n")
        } else {
            emulator.appendText("$clean\r\n")
            lineInputBuffer.setLength(0)
            writeRaw("$clean\n")
        }
    }

    fun write(text: String) {
        if (text.isEmpty()) return
        ensureStarted()
        if (usingPtyMode) {
            writeRaw(text)
            return
        }

        // Non-PTY pipe input: handle local echo, backspace, Ctrl+C, and line-flush on Enter
        for (ch in text) {
            when (ch) {
                '\u0003' -> { // CTRL+C
                    handleInterrupt()
                }
                '\u0004' -> { // CTRL+D
                    lineInputBuffer.setLength(0)
                    writeRaw("exit\n")
                }
                '\u000C' -> { // CTRL+L
                    emulator.clearAll()
                    emitPrompt()
                }
                '\r', '\n' -> {
                    val cmd = lineInputBuffer.toString()
                    lineInputBuffer.setLength(0)
                    emulator.appendText("\r\n")
                    if (!interceptAndroidShCommandIfNeeded(cmd, echoCommand = false)) {
                        writeRaw("$cmd\n")
                    }
                }
                '\u007F', '\b' -> {
                    if (lineInputBuffer.isNotEmpty()) {
                        lineInputBuffer.deleteCharAt(lineInputBuffer.length - 1)
                        emulator.appendText("\b \b")
                    }
                }
                else -> {
                    if (!ch.isISOControl()) {
                        lineInputBuffer.append(ch)
                        emulator.appendText(ch.toString())
                    }
                }
            }
        }
    }

    fun writeCodePoint(prependEscape: Boolean, codePoint: Int) {
        if (codePoint <= 0) return
        val text = if (prependEscape) {
            String(intArrayOf(0x1B, codePoint), 0, 2)
        } else {
            String(intArrayOf(codePoint), 0, 1)
        }
        write(text)
    }

    fun sendInterrupt() {
        if (usingPtyMode) {
            writeRaw("\u0003")
        } else {
            handleInterrupt()
        }
    }

    private fun handleInterrupt() {
        lineInputBuffer.setLength(0)
        emulator.appendSystemLine("^C")
        val proc = process
        if (isProcessAlive(proc)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                proc?.destroyForcibly()
            } else {
                proc?.destroy()
            }
            process = null
            processInput = null
            val wd = lastWorkingDir
            val px = lastPrefixDir
            val hm = lastHomeDir ?: wd
            if (wd != null && px != null && hm != null) {
                start(wd, px, hm, lastExtraEnv, printBanner = false)
                emitPrompt()
            }
        } else {
            emitPrompt()
        }
    }

    private fun ensureStarted() {
        if (!isProcessAlive(process)) {
            val wd = lastWorkingDir
            val px = lastPrefixDir
            val hm = lastHomeDir ?: wd
            if (wd != null && px != null && hm != null) {
                start(wd, px, hm, lastExtraEnv, printBanner = true)
            }
        }
    }

    private fun emitPrompt() {
        val dirName = lastWorkingDir?.name ?: "nancy-bot"
        emulator.appendText("\u001B[1;32mbotengine\u001B[0m:\u001B[1;37m$dirName\u001B[0m\$ ")
    }

    private fun writeRaw(text: String) {
        val bytes = text.toByteArray(StandardCharsets.UTF_8)
        Thread {
            synchronized(writeLock) {
                try {
                    val out = processInput ?: return@synchronized
                    out.write(bytes)
                    out.flush()
                } catch (_: Exception) {
                }
            }
        }.start()
    }

    fun resize(columns: Int, rows: Int) {
        emulator.resize(columns, rows)
    }

    fun clearScreen() {
        emulator.clearAll()
        if (!usingPtyMode && isProcessAlive(process)) {
            emitPrompt()
        }
    }

    fun finishIfRunning() {
        synchronized(writeLock) {
            lineInputBuffer.setLength(0)
            val proc = process
            process = null
            processInput = null
            if (proc != null) {
                try {
                    proc.outputStream.close()
                } catch (_: Exception) {
                }
                proc.destroy()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && proc.isAlive) {
                    proc.destroyForcibly()
                }
            }
            readerThread?.interrupt()
            readerThread = null
            waiterThread?.interrupt()
            waiterThread = null
            _state.value = _state.value.copy(isRunning = false)
        }
    }

    private fun canExecuteShellBinary(
        binary: File,
        prefixDir: File,
        homeDir: File,
        args: List<String> = listOf("--norc", "-c", "true")
    ): Boolean {
        return try {
            val pb = ProcessBuilder(listOf(binary.absolutePath) + args)
            pb.directory(homeDir)
            pb.redirectErrorStream(true)
            val env = pb.environment()
            env["PREFIX"] = prefixDir.absolutePath
            env["HOME"] = homeDir.absolutePath
            val usrLib = File(prefixDir, "lib").absolutePath
            val existingLd = env["LD_LIBRARY_PATH"]
            env["LD_LIBRARY_PATH"] = if (existingLd.isNullOrBlank()) usrLib else "$usrLib:$existingLd"
            val proc = pb.start()
            proc.inputStream.close()
            proc.outputStream.close()
            proc.waitFor() == 0
        } catch (_: Exception) {
            false
        }
    }

    private fun isProcessAlive(proc: Process?): Boolean {
        if (proc == null) return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            proc.isAlive
        } else {
            try {
                proc.exitValue()
                false
            } catch (_: IllegalThreadStateException) {
                true
            }
        }
    }

    private fun interceptAndroidShCommandIfNeeded(rawCommand: String, echoCommand: Boolean): Boolean {
        val hint = buildAndroidShHint(rawCommand, _state.value.usingTermuxBootstrap) ?: return false
        if (echoCommand) {
            emulator.appendText("$rawCommand\r\n")
            lineInputBuffer.setLength(0)
        }
        emulator.appendSystemLine("\u001B[1;33m$hint\u001B[0m")
        if (!usingPtyMode) {
            emitPrompt()
        }
        return true
    }

    companion object {
        private val ANSI_STRIP_REGEX = Regex("\u001B\\[[0-9;?]*[ -/]*[@-~]")

        fun buildAndroidShHint(rawCommand: String, usingTermuxBootstrap: Boolean): String? {
            if (usingTermuxBootstrap) return null
            val trimmed = rawCommand.trim()
            if (trimmed.isEmpty()) return null
            val firstToken = trimmed.split(Regex("\\s+")).firstOrNull()?.lowercase() ?: return null
            return when (firstToken) {
                "node" -> "[HINT] '/system/bin/sh' has no 'node' CLI — tap 'Start Bot' above to run index.js via bundled libnode.so."
                "git" -> "[HINT] '/system/bin/sh' has no 'git' CLI — tap 'Setup / Clone Nancy-Bot' above to download via Kotlin."
                "npm", "npx" -> "[HINT] '/system/bin/sh' has no 'npm' CLI — tap 'Install Packages' above to install from package.json."
                else -> null
            }
        }
    }
}
