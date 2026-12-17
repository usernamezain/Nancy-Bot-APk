package com.example.service

import android.content.Context
import com.example.model.AutoSetupState
import com.example.model.LogLevel
import kotlinx.coroutines.delay
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.BufferedReader
import java.io.File
import java.io.IOException
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit

sealed class NodePreflightResult {
    data class Ready(val version: String) : NodePreflightResult()
    data class GlibcMismatch(val diagnostic: String) : NodePreflightResult()
    data class Failed(val reason: String) : NodePreflightResult()
}

object AutoSetupPipeline {
    const val PREVIEW_MODE_NOTICE =
        "Preview mode: install APK on Android to execute automatic bootstrap."
    const val NANCY_REPO_URL = "https://github.com/usernamezain/Nancy-Bot/archive/refs/heads/main.zip"
    const val NODE_TAR_GZ_URL = "https://nodejs.org/dist/v20.11.0/node-v20.11.0-linux-arm64.tar.gz"
    const val GLIBC_MISMATCH_WARN =
        "[WARN] Official nodejs.org binary requires glibc (/lib/ld-linux-aarch64.so.1). On Android, install via Termux Mode or bundle an Android/Bionic node binary (nodejs-mobile / libnode.so)."

    private const val MAX_RETRY_ATTEMPTS = 3
    private const val RETRY_DELAY_MS = 3000L

    fun hasBootstrapBinaries(usrDir: File): Boolean {
        val bash = File(usrDir, "bin/bash")
        return bash.exists()
    }

    fun hasToolchainPackages(usrDir: File): Boolean {
        val node = File(usrDir, "bin/node")
        return node.exists()
    }

    fun hasClonedBot(botDir: File): Boolean {
        return File(botDir, "index.js").exists()
    }

    fun hasNodeModules(botDir: File): Boolean {
        val modulesDir = File(botDir, "node_modules")
        return modulesDir.isDirectory &&
            (modulesDir.listFiles()?.any { it.isDirectory && !it.name.startsWith(".") } == true)
    }

    internal fun shouldSkipGlibcNodeDownload(hasBundledLibNode: Boolean): Boolean = hasBundledLibNode

    internal fun shouldUseLibNodeLaunch(hasBundledLibNode: Boolean): Boolean = hasBundledLibNode

    fun isError2OrGlibcMismatch(message: String?): Boolean {
        if (message.isNullOrBlank()) return false
        val lower = message.lowercase()
        return lower.contains("error=2") ||
            lower.contains("no such file or directory") ||
            lower.contains("ld-linux-aarch64.so.1") ||
            lower.contains("glibc")
    }

    fun hasGlibcElfInterpreter(binaryFile: File): Boolean {
        if (!binaryFile.exists() || !binaryFile.isFile || binaryFile.length() < 64L) return false
        return runCatching {
            val maxRead = minOf(binaryFile.length(), 16_384L).toInt()
            val bytes = ByteArray(maxRead)
            binaryFile.inputStream().use { it.read(bytes) }
            val ascii = String(bytes, StandardCharsets.ISO_8859_1)
            ascii.contains("/lib/ld-linux-aarch64.so.1") || ascii.contains("/lib/ld-linux-armhf.so")
        }.getOrDefault(false)
    }

    fun preflightCheckNodeBinary(
        usrDir: File,
        homeDir: File,
        onTerminalLine: (String) -> Unit
    ): NodePreflightResult {
        val nodeBin = File(usrDir, "bin/node")
        onTerminalLine(
            "\u001B[1;36m[PREFLIGHT]\u001B[0m node.exists()=${nodeBin.exists()} | length=${nodeBin.length()} | canExecute()=${nodeBin.canExecute()}"
        )
        if (!nodeBin.exists()) {
            return NodePreflightResult.Failed("Node.js binary missing at ${nodeBin.absolutePath}")
        }
        TermuxBootstrapInstaller.chmod755Binaries(usrDir)
        nodeBin.setExecutable(true, false)

        if (hasGlibcElfInterpreter(nodeBin)) {
            onTerminalLine("\u001B[1;33m$GLIBC_MISMATCH_WARN\u001B[0m")
            return NodePreflightResult.GlibcMismatch(GLIBC_MISMATCH_WARN)
        }

        return try {
            val pb = ProcessBuilder(nodeBin.absolutePath, "-v")
            pb.directory(homeDir)
            pb.redirectErrorStream(true)
            val env = pb.environment()
            env["HOME"] = homeDir.absolutePath
            env["PREFIX"] = usrDir.absolutePath
            env["TMPDIR"] = File(usrDir, "tmp").apply { mkdirs() }.absolutePath
            val usrLib = File(usrDir, "lib").absolutePath
            val existingLd = env["LD_LIBRARY_PATH"]
            env["LD_LIBRARY_PATH"] = if (existingLd.isNullOrBlank()) usrLib else "$usrLib:$existingLd"

            val proc = pb.start()
            val out = BufferedReader(InputStreamReader(proc.inputStream, StandardCharsets.UTF_8)).readText().trim()
            val code = proc.waitFor()
            if (code == 0 && out.isNotBlank()) {
                onTerminalLine("\u001B[1;32m[PREFLIGHT]\u001B[0m node -v passed: $out")
                NodePreflightResult.Ready(out)
            } else if (isError2OrGlibcMismatch(out)) {
                onTerminalLine("\u001B[1;33m$GLIBC_MISMATCH_WARN\u001B[0m")
                NodePreflightResult.GlibcMismatch(GLIBC_MISMATCH_WARN)
            } else {
                val msg = "node -v exited with $code${if (out.isNotBlank()) ": $out" else ""}"
                NodePreflightResult.Failed(msg)
            }
        } catch (e: IOException) {
            if (isError2OrGlibcMismatch(e.message)) {
                onTerminalLine("\u001B[1;33m$GLIBC_MISMATCH_WARN\u001B[0m")
                NodePreflightResult.GlibcMismatch(GLIBC_MISMATCH_WARN)
            } else {
                NodePreflightResult.Failed(e.message ?: "Failed executing node -v")
            }
        }
    }

    suspend fun run(
        context: Context,
        onState: (AutoSetupState) -> Unit,
        onTerminalLine: (String) -> Unit,
        onLog: (LogLevel, String, String) -> Unit
    ): Result<AutoSetupState> {
        if (!TermuxBootstrapInstaller.isArm64Device()) {
            onTerminalLine("\u001B[1;33m[PREVIEW]\u001B[0m $PREVIEW_MODE_NOTICE")
            onLog(LogLevel.WARN, "AUTO_SETUP", PREVIEW_MODE_NOTICE)
            val previewState = AutoSetupState(
                isRunning = false,
                currentStepIndex = 0,
                totalSteps = 5,
                stepLabel = "",
                progress = 0f,
                previewNotice = PREVIEW_MODE_NOTICE,
                errorMessage = null
            )
            onState(previewState)
            return Result.success(previewState)
        }

        val usrDir = TermuxBootstrapInstaller.getUsrDir(context)
        val homeDir = context.filesDir
        val nancyDir = File(homeDir, "nancy-bot")
        val hasBundledLibNode = BotSetupManager.hasBundledLibNode(context)
        val stepsAllCompletedBefore = hasBootstrapBinaries(usrDir) &&
            (hasBundledLibNode || hasToolchainPackages(usrDir)) &&
            hasClonedBot(nancyDir) &&
            hasNodeModules(nancyDir)

        if (!stepsAllCompletedBefore) {
            BotServiceController.ensureForegroundShell(context)
        }

        try {
            // ── Step 1: Termux Bootstrap (arm64-v8a) ─────────────────────────────
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 1,
                    totalSteps = 5,
                    stepLabel = "Step 1/5: Checking Termux bootstrap (arm64-v8a)...",
                    progress = 0.15f
                )
            )
            val bashMissing = !File(usrDir, "bin/bash").exists()
            if (bashMissing) {
                onTerminalLine("\u001B[1;32m[AUTO 1/5]\u001B[0m Termux bootstrap missing — downloading arm64-v8a bootstrap...")
                retryStep(
                    stepName = "Termux bootstrap download",
                    onTerminalLine = onTerminalLine,
                    onLog = onLog
                ) {
                    TermuxBootstrapInstaller.installBootstrap(context) { line ->
                        onTerminalLine(line)
                    }
                }.getOrElse { err ->
                    val failed = AutoSetupState(
                        isRunning = false,
                        currentStepIndex = 1,
                        totalSteps = 5,
                        stepLabel = "Step 1/5 Failed: Bootstrap",
                        progress = 0.15f,
                        errorMessage = err.message ?: "Termux bootstrap install failed"
                    )
                    onState(failed)
                    return Result.failure(err)
                }
                BotServiceController.terminalSession.finishIfRunning()
                BotServiceController.ensureShellStarted(context)
            } else {
                TermuxBootstrapInstaller.chmod755Binaries(usrDir)
                TermuxBootstrapInstaller.patchAllPrefixes(context, usrDir)
                onTerminalLine("\u001B[90m[AUTO 1/5] Termux bootstrap present in filesDir/usr (skipping zip download)\u001B[0m")
                onLog(LogLevel.SETUP, "AUTO_1", "Termux bootstrap present")
            }

            // ── Step 2: Native libnode.so Check or Standalone Node.js ARM64 Fallback ──
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 2,
                    totalSteps = 5,
                    stepLabel = if (hasBundledLibNode) {
                        "Step 2/5: Native Android Bionic libnode.so detected"
                    } else {
                        "Step 2/5: Installing Node.js ARM64 runtime..."
                    },
                    progress = 0.40f
                )
            )
            // Clean up any legacy nested node-v* folder from older extractors
            usrDir.listFiles()?.filter { it.isDirectory && it.name.startsWith("node-v") }?.forEach {
                it.deleteRecursively()
            }
            if (shouldSkipGlibcNodeDownload(hasBundledLibNode)) {
                val libNodePath = BotSetupManager.getLibNodePath(context) ?: "System.loadLibrary(\"node\")"
                onTerminalLine("\u001B[1;32m${NodeBridge.LIBNODE_DETECTED_LOG}\u001B[0m")
                onTerminalLine("\u001B[90m[AUTO 2/5] Skipping glibc nodejs.org download — using $libNodePath\u001B[0m")
                onLog(LogLevel.INFO, "AUTO_2", NodeBridge.LIBNODE_DETECTED_LOG)
            } else {
                val nodeBin = File(usrDir, "bin/node")
                if (!nodeBin.exists()) {
                    onTerminalLine("\u001B[1;32m[AUTO 2/5]\u001B[0m Downloading standalone Node.js v20.11.0 (arm64)...")
                    onLog(LogLevel.SETUP, "AUTO_2", "Downloading standalone Node.js archive")
                    retryStep(
                        stepName = "Node.js standalone download",
                        onTerminalLine = onTerminalLine,
                        onLog = onLog
                    ) {
                        downloadAndExtractNode(usrDir, onTerminalLine)
                    }.getOrElse { err ->
                        val failed = AutoSetupState(
                            isRunning = false,
                            currentStepIndex = 2,
                            totalSteps = 5,
                            stepLabel = "Step 2/5 Failed: Node.js runtime",
                            progress = 0.40f,
                            errorMessage = err.message ?: "Node.js download failed"
                        )
                        onState(failed)
                        return Result.failure(err)
                    }
                } else {
                    TermuxBootstrapInstaller.chmod755Binaries(usrDir)
                    nodeBin.setExecutable(true, false)
                    onTerminalLine("\u001B[90m[AUTO 2/5] Node.js binary present at usr/bin/node (skipping download)\u001B[0m")
                    onLog(LogLevel.SETUP, "AUTO_2", "Node.js already present")
                }
                onTerminalLine(
                    "\u001B[1;36m[NODE]\u001B[0m node.exists()=${nodeBin.exists()} | length=${nodeBin.length()} | canExecute()=${nodeBin.canExecute()}"
                )
            }

            // ── Step 3: Pure-Kotlin GitHub Zip Clone Nancy-Bot ───────────────────
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 3,
                    totalSteps = 5,
                    stepLabel = "Step 3/5: Cloning Nancy-Bot repository...",
                    progress = 0.65f
                )
            )
            var activeBotDir = BotSetupManager.getBotDir(context)
            if (!hasClonedBot(activeBotDir)) {
                onTerminalLine("\u001B[1;32m[AUTO 3/5]\u001B[0m Downloading Nancy-Bot repository via pure-Kotlin GitHub zip...")
                onLog(LogLevel.SETUP, "AUTO_3", "Downloading $NANCY_REPO_URL")
                retryStep(
                    stepName = "Nancy-Bot zip clone",
                    onTerminalLine = onTerminalLine,
                    onLog = onLog
                ) {
                    BotSetupManager.runLazySetupInApp(context) { lvl, tag, msg ->
                        onTerminalLine("[$tag] $msg")
                        onLog(lvl, tag, msg)
                    }
                }.getOrElse { err ->
                    val failed = AutoSetupState(
                        isRunning = false,
                        currentStepIndex = 3,
                        totalSteps = 5,
                        stepLabel = "Step 3/5 Failed: Nancy-Bot clone",
                        progress = 0.65f,
                        errorMessage = err.message ?: "Nancy-Bot clone failed"
                    )
                    onState(failed)
                    return Result.failure(err)
                }
                activeBotDir = BotSetupManager.getBotDir(context)
            } else {
                BotSetupManager.finalizeClonedWorkspace(context, activeBotDir) { lvl, tag, msg ->
                    onLog(lvl, tag, msg)
                }
                onTerminalLine("\u001B[90m[AUTO 3/5] Nancy-Bot already present in ${activeBotDir.name} (skipping clone)\u001B[0m")
                onLog(LogLevel.SETUP, "AUTO_3", "Nancy-Bot already cloned")
            }

            // ── Step 4: Pure-Kotlin NpmTarballInstaller (Bypasses glibc node binary) ──
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 4,
                    totalSteps = 5,
                    stepLabel = "Step 4/5: Installing npm dependencies (pure-Kotlin)...",
                    progress = 0.85f
                )
            )
            if (!hasNodeModules(activeBotDir)) {
                onTerminalLine(
                    "\u001B[1;32m[AUTO 4/5]\u001B[0m Running NpmTarballInstaller on ${activeBotDir.name}/package.json (zero ProcessBuilder error=2)..."
                )
                onLog(LogLevel.SETUP, "AUTO_4", "Installing npm dependencies via pure-Kotlin NpmTarballInstaller")
                retryStep(
                    stepName = "pure-Kotlin npm install",
                    onTerminalLine = onTerminalLine,
                    onLog = onLog
                ) {
                    val installer = NpmTarballInstaller(activeBotDir) { lvl, tag, msg ->
                        onLog(lvl, tag, msg)
                    }
                    installer.installDependenciesFromPackageJson { progressLine ->
                        onTerminalLine(progressLine)
                    }
                }.getOrElse { err ->
                    val failed = AutoSetupState(
                        isRunning = false,
                        currentStepIndex = 4,
                        totalSteps = 5,
                        stepLabel = "Step 4/5 Failed: npm dependencies",
                        progress = 0.85f,
                        errorMessage = err.message ?: "npm dependency install failed"
                    )
                    onState(failed)
                    return Result.failure(err)
                }
            } else {
                onTerminalLine("\u001B[90m[AUTO 4/5] node_modules already populated (skipping npm install)\u001B[0m")
                onLog(LogLevel.SETUP, "AUTO_4", "node_modules already installed")
            }

            // ── Step 5: Launch via Bundled libnode.so or Real Pre-Flight Check ──
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 5,
                    totalSteps = 5,
                    stepLabel = "Step 5/5: Pre-flight check & starting Nancy-Bot...",
                    progress = 0.95f
                )
            )
            if (shouldUseLibNodeLaunch(hasBundledLibNode)) {
                onTerminalLine("\u001B[1;32m${NodeBridge.LIBNODE_DETECTED_LOG}\u001B[0m")
                onTerminalLine("\u001B[1;32m[AUTO 5/5]\u001B[0m Starting ${activeBotDir.name}/index.js on dedicated BotService libnode.so thread...")
                onLog(LogLevel.INFO, "AUTO_5", NodeBridge.LIBNODE_DETECTED_LOG)
                onLog(LogLevel.INFO, "AUTO_5", "Launching filesDir/${activeBotDir.name}/index.js via libnode.so bound to BotService")
                BotServiceController.start(context)

                val doneState = AutoSetupState(
                    isRunning = false,
                    currentStepIndex = 5,
                    totalSteps = 5,
                    stepLabel = "Ready • Nancy-Bot running via native libnode.so",
                    progress = 1.0f
                )
                onState(doneState)
                return Result.success(doneState)
            }

            when (val check = preflightCheckNodeBinary(usrDir, homeDir, onTerminalLine)) {
                is NodePreflightResult.Ready -> {
                    onTerminalLine("\u001B[1;32m[AUTO 5/5]\u001B[0m Starting node index.js under persistent BotService...")
                    onLog(LogLevel.INFO, "AUTO_5", "Launching node index.js bound to BotService")
                    BotServiceController.start(context)

                    val doneState = AutoSetupState(
                        isRunning = false,
                        currentStepIndex = 5,
                        totalSteps = 5,
                        stepLabel = "Ready • Nancy-Bot running in Console",
                        progress = 1.0f
                    )
                    onState(doneState)
                    return Result.success(doneState)
                }
                is NodePreflightResult.GlibcMismatch -> {
                    onLog(LogLevel.WARN, "AUTO_5", check.diagnostic)
                    val warnState = AutoSetupState(
                        isRunning = false,
                        currentStepIndex = 5,
                        totalSteps = 5,
                        stepLabel = "Step 5/5: Android Bionic Node.js required",
                        progress = 0.95f,
                        errorMessage = check.diagnostic
                    )
                    onState(warnState)
                    return Result.failure(IllegalStateException(check.diagnostic))
                }
                is NodePreflightResult.Failed -> {
                    onLog(LogLevel.ERROR, "AUTO_5", check.reason)
                    val errState = AutoSetupState(
                        isRunning = false,
                        currentStepIndex = 5,
                        totalSteps = 5,
                        stepLabel = "Step 5/5 Failed: Node pre-flight",
                        progress = 0.95f,
                        errorMessage = check.reason
                    )
                    onState(errState)
                    return Result.failure(IllegalStateException(check.reason))
                }
            }
        } catch (e: Exception) {
            onTerminalLine("\u001B[1;31m[AUTO_ERROR]\u001B[0m ${e.message}")
            onLog(LogLevel.ERROR, "AUTO_SETUP", e.message ?: "Pipeline error")
            val errState = AutoSetupState(
                isRunning = false,
                currentStepIndex = 0,
                totalSteps = 5,
                stepLabel = "Auto Setup Failed",
                progress = 0f,
                errorMessage = e.message ?: "Auto setup failed"
            )
            onState(errState)
            return Result.failure(e)
        }
    }

    private fun downloadAndExtractNode(usrDir: File, onTerminalLine: (String) -> Unit): Result<Unit> {
        usrDir.mkdirs()
        val client = OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()

        val req = Request.Builder().url(NODE_TAR_GZ_URL).header("User-Agent", "BotEngine-Android/1.0").build()
        return try {
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return Result.failure(IllegalStateException("Node download HTTP ${resp.code}"))
                val body = resp.body ?: return Result.failure(IllegalStateException("Empty Node.js response"))
                val totalBytes = body.contentLength()
                onTerminalLine(
                    "\u001B[1;32m[NODE]\u001B[0m Downloading standalone Node.js (${if (totalBytes > 0) BotSetupManager.formatBytes(totalBytes) else "tar.gz"})..."
                )
                body.byteStream().use { gzipStream ->
                    BotSetupManager.extractNodeTarGz(gzipStream, usrDir, onTerminalLine)
                }
            }
            val nodeBin = File(usrDir, "bin/node")
            if (nodeBin.exists()) {
                TermuxBootstrapInstaller.chmod755Binaries(usrDir)
                nodeBin.setExecutable(true, false)
                onTerminalLine(
                    "\u001B[1;32m[NODE]\u001B[0m Verified usr/bin/node: exists=${nodeBin.exists()}, length=${nodeBin.length()}, canExecute=${nodeBin.canExecute()}"
                )
                Result.success(Unit)
            } else {
                Result.failure(IllegalStateException("node binary not found at ${nodeBin.absolutePath} after extraction"))
            }
        } catch (e: Exception) {
            onTerminalLine("\u001B[1;31m[ERROR]\u001B[0m Node extract failed: ${e.message}")
            Result.failure(e)
        }
    }

    internal suspend fun <T> retryStep(
        stepName: String,
        maxAttempts: Int = MAX_RETRY_ATTEMPTS,
        delayMs: Long = RETRY_DELAY_MS,
        onTerminalLine: (String) -> Unit,
        onLog: (LogLevel, String, String) -> Unit,
        block: suspend () -> Result<T>
    ): Result<T> {
        var lastError: Throwable? = null
        for (attempt in 1..maxAttempts) {
            val res = try {
                block()
            } catch (e: Exception) {
                Result.failure(e)
            }
            if (res.isSuccess) {
                return res
            }
            lastError = res.exceptionOrNull()
            val errText = lastError?.message ?: "unknown error"
            onTerminalLine("\u001B[1;31m[ERR]\u001B[0m $stepName attempt $attempt/$maxAttempts failed: $errText")
            onLog(LogLevel.ERROR, "RETRY", "$stepName attempt $attempt/$maxAttempts failed: $errText")
            if (isError2OrGlibcMismatch(errText)) {
                onTerminalLine("\u001B[1;33m$GLIBC_MISMATCH_WARN\u001B[0m")
                return Result.failure(lastError ?: IllegalStateException(GLIBC_MISMATCH_WARN))
            }
            if (attempt < maxAttempts) {
                onTerminalLine("\u001B[1;33m[RETRY]\u001B[0m Waiting ${delayMs / 1000}s before retry...")
                delay(delayMs)
            }
        }
        return Result.failure(lastError ?: IllegalStateException("$stepName failed after $maxAttempts attempts"))
    }
}
