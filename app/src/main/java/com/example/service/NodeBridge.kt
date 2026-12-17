package com.example.service

import android.content.Context
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean

object NodeBridge {
    const val LIBNODE_DETECTED_LOG = "[INFO] Native Android Bionic libnode.so detected!"
    const val LIBNODE_SO_NAME = "libnode.so"
    const val NATIVE_BRIDGE_SO_NAME = "libnative-lib.so"

    private val nodeLoaded = AtomicBoolean(false)
    private val jniBridgeLoaded = AtomicBoolean(false)
    private val runtimeRunning = AtomicBoolean(false)

    @Volatile
    private var outputListener: ((String) -> Unit)? = null

    @Volatile
    private var activeThread: Thread? = null

    fun nodeOutputLogFile(context: Context): File =
        File(CrashLogger.logsDir(context), "node_output.log")

    fun nodeStatusFile(context: Context): File =
        File(CrashLogger.logsDir(context), "node_engine_status.txt")

    fun nodePreflightFile(context: Context): File =
        File(CrashLogger.logsDir(context), "node_preflight_status.txt")

    fun readNodeOutputLog(context: Context): String {
        val logFile = nodeOutputLogFile(context)
        if (!logFile.exists() || !logFile.isFile) return ""
        return runCatching { logFile.readText(Charsets.UTF_8) }.getOrDefault("")
    }

    fun readNodeOutputTail(context: Context, maxLines: Int = 25): String {
        val full = readNodeOutputLog(context).trim()
        if (full.isEmpty()) return ""
        return full.lineSequence().toList().takeLast(maxLines).joinToString("\n")
    }

    fun appendNodeLogLine(context: Context, line: String) {
        runCatching {
            val file = nodeOutputLogFile(context)
            file.parentFile?.mkdirs()
            file.appendText(line.trimEnd() + "\n", Charsets.UTF_8)
        }
    }

    fun clearNodeOutputLog(context: Context) {
        runCatching {
            val file = nodeOutputLogFile(context)
            file.parentFile?.mkdirs()
            file.writeText("", Charsets.UTF_8)
        }
    }

    fun isLogRecentlyUpdated(context: Context, windowMs: Long = 15_000L): Boolean {
        val logFile = nodeOutputLogFile(context)
        if (!logFile.exists() || logFile.length() == 0L) return false
        val ageMs = System.currentTimeMillis() - logFile.lastModified()
        return ageMs in 0L..windowMs
    }

    fun isLibNodePresentInDir(nativeLibDir: File?): Boolean {
        if (nativeLibDir == null) return false
        val soFile = File(nativeLibDir, LIBNODE_SO_NAME)
        return soFile.exists() && soFile.isFile && soFile.length() > 0L
    }

    fun findLibNodeFile(context: Context): File? {
        val dirPath = context.applicationInfo?.nativeLibraryDir ?: return null
        val soFile = File(dirPath, LIBNODE_SO_NAME)
        return if (soFile.exists() && soFile.isFile && soFile.length() > 0L) soFile else null
    }

    fun findJniBridgeFile(context: Context): File? {
        val dirPath = context.applicationInfo?.nativeLibraryDir ?: return null
        val soFile = File(dirPath, NATIVE_BRIDGE_SO_NAME)
        return if (soFile.exists() && soFile.isFile && soFile.length() > 0L) soFile else null
    }

    fun isLibNodeAvailable(context: Context): Boolean {
        if (findLibNodeFile(context) != null) {
            return true
        }
        return tryLoadLibrary("node", nodeLoaded)
    }

    fun isJniBridgeAvailable(context: Context): Boolean {
        if (findJniBridgeFile(context) != null) {
            return true
        }
        return tryLoadLibrary("native-lib", jniBridgeLoaded)
    }

    fun isNodeRuntimeRunning(): Boolean = runtimeRunning.get()

    internal fun setNodeRuntimeRunning(running: Boolean) {
        runtimeRunning.set(running)
    }

    @JvmStatic
    fun onNativeOutputBytes(bytes: ByteArray) {
        val text = String(bytes, StandardCharsets.UTF_8).trimEnd('\r', '\n')
        if (text.isNotEmpty()) {
            outputListener?.invoke(text)
        }
    }

    @JvmStatic
    private external fun nativeSetEnv(key: String, value: String)

    @JvmStatic
    private external fun nativeChdir(path: String): Int

    @JvmStatic
    private external fun nativeSetLogFile(path: String): Boolean

    @JvmStatic
    private external fun nativeInstallCrashSignalHandlers()

    @JvmStatic
    private external fun nativeStartNodeWithArguments(arguments: Array<String>): Int

    /**
     * Verifies native libraries, working directory, and entry script, configures
     * HOME/PREFIX/TMPDIR/NODE_PATH, redirects stdout/stderr to filesDir/logs/node_output.log,
     * and invokes libnode.so synchronously (intended to run inside an isolated :node / :node_diag process).
     */
    fun runNodeSynchronously(
        context: Context,
        projectDir: File,
        arguments: Array<String>,
        requireEntryScript: Boolean = true,
        onOutputLine: (String) -> Unit = {}
    ): Result<Int> {
        val libNodeFile = findLibNodeFile(context)
        if (!isLibNodeAvailable(context)) {
            val msg = "Native libnode.so is missing (checked ${context.applicationInfo?.nativeLibraryDir ?: "null"})"
            appendNodeLogLine(context, "[ERROR] $msg")
            return Result.failure(IllegalStateException(msg))
        }
        if (!projectDir.exists() || !projectDir.isDirectory) {
            val msg = "Bot working directory missing: ${projectDir.absolutePath}"
            appendNodeLogLine(context, "[ERROR] $msg")
            return Result.failure(IllegalStateException(msg))
        }
        if (requireEntryScript) {
            val entryScript = File(projectDir, "index.js")
            if (!entryScript.exists() || !entryScript.isFile) {
                val msg = "Entry script missing: ${entryScript.absolutePath}"
                appendNodeLogLine(context, "[ERROR] $msg")
                return Result.failure(IllegalStateException(msg))
            }
        }
        if (!tryLoadLibrary("node", nodeLoaded)) {
            val msg = "Failed to load libnode.so via System.loadLibrary(\"node\")"
            appendNodeLogLine(context, "[ERROR] $msg")
            return Result.failure(UnsatisfiedLinkError(msg))
        }
        if (!tryLoadLibrary("native-lib", jniBridgeLoaded)) {
            val msg = "libnode.so found, but JNI launcher libnative-lib.so is missing."
            appendNodeLogLine(context, "[ERROR] $msg")
            return Result.failure(UnsatisfiedLinkError(msg))
        }

        val tmpDir = File(projectDir, ".tmp").apply { mkdirs() }
        val modulesDir = File(projectDir, "node_modules")
        val logFile = nodeOutputLogFile(context)
        logFile.parentFile?.mkdirs()

        outputListener = onOutputLine
        runtimeRunning.set(true)
        return try {
            nativeSetEnv("HOME", projectDir.absolutePath)
            nativeSetEnv("PREFIX", projectDir.absolutePath)
            nativeSetEnv("TMPDIR", tmpDir.absolutePath)
            nativeSetEnv("NODE_PATH", modulesDir.absolutePath)
            nativeSetEnv("BOTENGINE_WORKSPACE", projectDir.absolutePath)
            nativeSetEnv("BOT_DIR", projectDir.absolutePath)
            nativeSetEnv("NODE_ENV", "production")

            val chdirRes = nativeChdir(projectDir.absolutePath)
            if (chdirRes != 0) {
                val msg = "chdir(${projectDir.absolutePath}) failed with errno=${-chdirRes}"
                appendNodeLogLine(context, "[ERROR] $msg")
                return Result.failure(IllegalStateException(msg))
            }

            nativeSetLogFile(logFile.absolutePath)
            nativeInstallCrashSignalHandlers()

            val diagMsg = "[NODE] CWD=${projectDir.absolutePath} | libnode=${libNodeFile?.absolutePath ?: "system"} | args=${arguments.joinToString(" ")}"
            appendNodeLogLine(context, diagMsg)
            onOutputLine(diagMsg)

            val code = nativeStartNodeWithArguments(arguments)
            Result.success(code)
        } catch (t: Throwable) {
            appendNodeLogLine(context, "[ERROR] ${t::class.java.simpleName}: ${t.message}")
            Result.failure(t)
        } finally {
            runtimeRunning.set(false)
            outputListener = null
        }
    }

    fun startNancyBotThread(
        context: Context,
        projectDir: File,
        onOutputLine: (String) -> Unit,
        onExit: (Int, String?) -> Unit = { _, _ -> }
    ): Result<Thread> {
        val entryScript = File(projectDir, "index.js")
        if (!entryScript.exists()) {
            return Result.failure(IllegalStateException("Entry script missing: ${entryScript.absolutePath}"))
        }
        if (!isLibNodeAvailable(context)) {
            return Result.failure(IllegalStateException("Native libnode.so is not packaged in this build"))
        }
        if (!isJniBridgeAvailable(context)) {
            return Result.failure(
                UnsatisfiedLinkError("libnode.so found, but JNI launcher libnative-lib.so is missing.")
            )
        }
        if (runtimeRunning.get() && activeThread?.isAlive == true) {
            outputListener = onOutputLine
            return Result.success(activeThread!!)
        }

        val worker = Thread({
            val res = runNodeSynchronously(
                context = context,
                projectDir = projectDir,
                arguments = arrayOf("node", entryScript.absolutePath),
                requireEntryScript = true,
                onOutputLine = onOutputLine
            )
            onExit(res.getOrDefault(-1), res.exceptionOrNull()?.message)
        }, "BotEngine-LibNode-Runtime").apply {
            isDaemon = false
            start()
        }
        activeThread = worker
        return Result.success(worker)
    }

    fun stopTracking() {
        runtimeRunning.set(false)
        outputListener = null
        activeThread = null
    }

    private fun tryLoadLibrary(name: String, flag: AtomicBoolean): Boolean {
        if (flag.get()) return true
        return try {
            System.loadLibrary(name)
            flag.set(true)
            true
        } catch (_: UnsatisfiedLinkError) {
            false
        } catch (_: SecurityException) {
            false
        }
    }
}
