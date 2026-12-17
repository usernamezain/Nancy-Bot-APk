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

    fun isLibNodePresentInDir(nativeLibDir: File?): Boolean {
        if (nativeLibDir == null) return false
        val soFile = File(nativeLibDir, LIBNODE_SO_NAME)
        return soFile.exists() && soFile.isFile && soFile.length() > 0L
    }

    fun findLibNodeFile(context: Context): File? {
        val dirPath = context.applicationInfo?.nativeLibraryDir ?: return null
        val soFile = File(dirPath, LIBNODE_SO_NAME)
        return if (soFile.exists() && soFile.isFile) soFile else null
    }

    fun isLibNodeAvailable(context: Context): Boolean {
        if (findLibNodeFile(context) != null) {
            return true
        }
        return tryLoadLibrary("node", nodeLoaded)
    }

    fun isJniBridgeAvailable(context: Context): Boolean {
        val dirPath = context.applicationInfo?.nativeLibraryDir
        if (!dirPath.isNullOrBlank() && File(dirPath, NATIVE_BRIDGE_SO_NAME).exists()) {
            return true
        }
        return tryLoadLibrary("native-lib", jniBridgeLoaded)
    }

    fun isNodeRuntimeRunning(): Boolean = runtimeRunning.get()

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
    private external fun nativeStartNodeWithArguments(arguments: Array<String>): Int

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
        if (!tryLoadLibrary("node", nodeLoaded)) {
            return Result.failure(UnsatisfiedLinkError("Failed to load libnode.so via System.loadLibrary(\"node\")"))
        }
        if (!tryLoadLibrary("native-lib", jniBridgeLoaded)) {
            return Result.failure(
                UnsatisfiedLinkError(
                    "libnode.so found, but JNI launcher libnative-lib.so is missing (rebuild with Android NDK/CMake enabled)."
                )
            )
        }

        if (runtimeRunning.get() && activeThread?.isAlive == true) {
            outputListener = onOutputLine
            onOutputLine("\u001B[90m[NODE]\u001B[0m Embedded libnode.so runtime already active on ${activeThread?.name}")
            return Result.success(activeThread!!)
        }

        outputListener = onOutputLine
        val usrDir = TermuxBootstrapInstaller.getUsrDir(context)
        val tmpDir = File(context.cacheDir, "node-tmp").apply { mkdirs() }
        val modulesDir = File(projectDir, "node_modules")

        val worker = Thread({
            runtimeRunning.set(true)
            var exitCode = -1
            var failureMessage: String? = null
            try {
                nativeSetEnv("HOME", context.filesDir.absolutePath)
                nativeSetEnv("PREFIX", usrDir.absolutePath)
                nativeSetEnv("TMPDIR", tmpDir.absolutePath)
                nativeSetEnv("NODE_PATH", modulesDir.absolutePath)
                nativeSetEnv("BOTENGINE_WORKSPACE", projectDir.absolutePath)
                nativeSetEnv("BOT_DIR", projectDir.absolutePath)
                nativeSetEnv("NODE_ENV", "production")

                onOutputLine("\u001B[1;32m$LIBNODE_DETECTED_LOG\u001B[0m")
                onOutputLine(
                    "\u001B[1;36m[NODE]\u001B[0m Launching ${entryScript.absolutePath} on ${Thread.currentThread().name}..."
                )
                exitCode = nativeStartNodeWithArguments(arrayOf("node", entryScript.absolutePath))
            } catch (t: Throwable) {
                failureMessage = t.message ?: t::class.java.simpleName
                onOutputLine("\u001B[1;31m[ERROR]\u001B[0m libnode.so runtime error: $failureMessage")
            } finally {
                runtimeRunning.set(false)
                onExit(exitCode, failureMessage)
            }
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
