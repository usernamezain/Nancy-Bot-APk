package com.example.service

import android.content.Context
import android.content.SharedPreferences
import com.example.model.AutoSetupState
import com.example.model.LogLevel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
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

object SetupStateGuard {
    private const val PREFS_NAME = "bot_engine_prefs"
    const val KEY_SETUP_IN_PROGRESS = "setup_in_progress"
    const val KEY_LAST_COMPLETED_STEP = "last_completed_step"
    const val KEY_LAST_SETUP_ERROR = "last_setup_error"
    const val KEY_STEP5_CRASH_COUNT = "step5_crash_count"
    const val STEP5_CRASH_LIMIT = 2
    const val CIRCUIT_BREAKER_MESSAGE =
        "Native engine (libnode.so) crashed twice while starting index.js. Check Live Console or node_output.log."

    private fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun isSetupInProgress(context: Context): Boolean =
        prefs(context).getBoolean(KEY_SETUP_IN_PROGRESS, false)

    fun getLastCompletedStep(context: Context): Int =
        prefs(context).getInt(KEY_LAST_COMPLETED_STEP, 0)

    fun getStep5CrashCount(context: Context): Int =
        prefs(context).getInt(KEY_STEP5_CRASH_COUNT, 0)

    fun isCircuitBreakerTripped(context: Context): Boolean =
        getStep5CrashCount(context) >= STEP5_CRASH_LIMIT

    fun incrementStep5CrashCount(context: Context): Int {
        val next = getStep5CrashCount(context) + 1
        prefs(context).edit().putInt(KEY_STEP5_CRASH_COUNT, next).apply()
        return next
    }

    fun resetStep5CrashCount(context: Context) {
        prefs(context).edit().putInt(KEY_STEP5_CRASH_COUNT, 0).apply()
    }

    fun markSetupStarted(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_SETUP_IN_PROGRESS, true)
            .remove(KEY_LAST_SETUP_ERROR)
            .apply()
    }

    fun markStepCompleted(context: Context, stepIndex: Int) {
        prefs(context).edit()
            .putInt(KEY_LAST_COMPLETED_STEP, stepIndex.coerceIn(0, 5))
            .apply()
    }

    fun markSetupFailed(context: Context, failedStepIndex: Int, errorMessage: String) {
        val lastGood = (failedStepIndex - 1).coerceIn(0, 4)
        prefs(context).edit()
            .putBoolean(KEY_SETUP_IN_PROGRESS, false)
            .putInt(KEY_LAST_COMPLETED_STEP, lastGood)
            .putString(KEY_LAST_SETUP_ERROR, errorMessage)
            .apply()
    }

    fun markSetupFinished(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_SETUP_IN_PROGRESS, false)
            .putInt(KEY_LAST_COMPLETED_STEP, 5)
            .putInt(KEY_STEP5_CRASH_COUNT, 0)
            .remove(KEY_LAST_SETUP_ERROR)
            .apply()
    }

    fun resetEngineState(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_SETUP_IN_PROGRESS, false)
            .putInt(KEY_STEP5_CRASH_COUNT, 0)
            .remove(KEY_LAST_SETUP_ERROR)
            .apply()
    }

    fun clearInProgressWithoutError(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_SETUP_IN_PROGRESS, false)
            .apply()
    }

    fun recoverIfInterrupted(context: Context): AutoSetupState? {
        val sp = prefs(context)
        val inProgress = sp.getBoolean(KEY_SETUP_IN_PROGRESS, false)
        val lastStep = sp.getInt(KEY_LAST_COMPLETED_STEP, 0)
        val lastErr = sp.getString(KEY_LAST_SETUP_ERROR, null)
        val crashCount = sp.getInt(KEY_STEP5_CRASH_COUNT, 0)
        return recoverFromValues(
            inProgress = inProgress,
            lastCompletedStep = lastStep,
            lastError = lastErr,
            crashFallback = CrashLogger.readLastCrashLog(context)?.lineSequence()?.take(4)?.joinToString(" | "),
            step5CrashCount = crashCount
        )?.also {
            sp.edit().putBoolean(KEY_SETUP_IN_PROGRESS, false).apply()
        }
    }

    internal fun recoverFromValues(
        inProgress: Boolean,
        lastCompletedStep: Int,
        lastError: String?,
        crashFallback: String?,
        step5CrashCount: Int = 0
    ): AutoSetupState? {
        if (step5CrashCount >= STEP5_CRASH_LIMIT) {
            return AutoSetupState(
                isRunning = false,
                currentStepIndex = 5,
                totalSteps = 5,
                stepLabel = "Step 5/5 Halted (Crash-Loop Circuit Breaker)",
                progress = 0.95f,
                errorMessage = CIRCUIT_BREAKER_MESSAGE,
                canResume = false,
                step5CrashCount = step5CrashCount,
                circuitBreakerTripped = true
            )
        }
        if (!inProgress && lastError.isNullOrBlank()) return null
        val stepNum = (lastCompletedStep + 1).coerceIn(1, 5)
        val resolvedError = when {
            !lastError.isNullOrBlank() -> lastError
            !crashFallback.isNullOrBlank() -> crashFallback
            else -> "Setup was interrupted during Step $stepNum/5. Tap Resume / Retry Setup to continue cleanly."
        }
        return AutoSetupState(
            isRunning = false,
            currentStepIndex = lastCompletedStep.coerceIn(0, 5),
            totalSteps = 5,
            stepLabel = "Interrupted at Step $stepNum/5",
            progress = (lastCompletedStep.coerceIn(0, 4) / 5f),
            errorMessage = resolvedError,
            canResume = true,
            step5CrashCount = step5CrashCount,
            circuitBreakerTripped = false
        )
    }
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
        } catch (t: Throwable) {
            if (isError2OrGlibcMismatch(t.message)) {
                onTerminalLine("\u001B[1;33m$GLIBC_MISMATCH_WARN\u001B[0m")
                NodePreflightResult.GlibcMismatch(GLIBC_MISMATCH_WARN)
            } else {
                NodePreflightResult.Failed(t.message ?: "Failed executing node -v")
            }
        }
    }

    suspend fun run(
        context: Context,
        onState: (AutoSetupState) -> Unit,
        onTerminalLine: (String) -> Unit,
        onLog: (LogLevel, String, String) -> Unit
    ): Result<AutoSetupState> = withContext(Dispatchers.IO) {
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
                errorMessage = null,
                canResume = false
            )
            onState(previewState)
            return@withContext Result.success(previewState)
        }

        val appContext = context.applicationContext
        if (SetupStateGuard.isCircuitBreakerTripped(appContext)) {
            val crashCount = SetupStateGuard.getStep5CrashCount(appContext)
            SetupStateGuard.markSetupFailed(appContext, 5, SetupStateGuard.CIRCUIT_BREAKER_MESSAGE)
            val tripped = AutoSetupState(
                isRunning = false,
                currentStepIndex = 5,
                totalSteps = 5,
                stepLabel = "Step 5/5 Halted (Crash-Loop Circuit Breaker)",
                progress = 0.95f,
                errorMessage = SetupStateGuard.CIRCUIT_BREAKER_MESSAGE,
                canResume = false,
                step5CrashCount = crashCount,
                circuitBreakerTripped = true
            )
            onTerminalLine("\u001B[1;31m[CIRCUIT_BREAKER]\u001B[0m ${SetupStateGuard.CIRCUIT_BREAKER_MESSAGE}")
            onLog(LogLevel.ERROR, "AUTO_5", SetupStateGuard.CIRCUIT_BREAKER_MESSAGE)
            onState(tripped)
            return@withContext Result.failure(IllegalStateException(SetupStateGuard.CIRCUIT_BREAKER_MESSAGE))
        }

        val usrDir = TermuxBootstrapInstaller.getUsrDir(appContext)
        val homeDir = appContext.filesDir
        SetupStateGuard.markSetupStarted(appContext)

        var activeStepIndex = 1
        var activeStepName = "Environment Prep"
        var activeProgress = 0.15f

        fun failPipeline(stepIdx: Int, stepTitle: String, progress: Float, t: Throwable): Result<AutoSetupState> {
            if (t is CancellationException) throw t
            val crashCount = SetupStateGuard.getStep5CrashCount(appContext)
            val tripped = stepIdx == 5 && crashCount >= SetupStateGuard.STEP5_CRASH_LIMIT
            val detail = if (tripped) {
                SetupStateGuard.CIRCUIT_BREAKER_MESSAGE
            } else {
                "${t::class.java.simpleName}: ${t.message ?: "Unknown setup error"}"
            }
            CrashLogger.recordSetupCrash(appContext, stepIdx, stepTitle, t)
            SetupStateGuard.markSetupFailed(appContext, stepIdx, detail)
            onTerminalLine("\u001B[1;31m[CRASH_GUARD]\u001B[0m Step $stepIdx/5 ($stepTitle) failed: $detail")
            onLog(LogLevel.ERROR, "AUTO_$stepIdx", detail)
            val failed = AutoSetupState(
                isRunning = false,
                currentStepIndex = stepIdx,
                totalSteps = 5,
                stepLabel = if (tripped) {
                    "Step 5/5 Halted (Crash-Loop Circuit Breaker)"
                } else {
                    "Step $stepIdx/5 Failed: $stepTitle"
                },
                progress = progress,
                errorMessage = detail,
                canResume = !tripped,
                step5CrashCount = crashCount,
                circuitBreakerTripped = tripped
            )
            onState(failed)
            return Result.failure(t)
        }

        try {
            val hasBundledLibNode = BotSetupManager.hasBundledLibNode(appContext)

            // ── Step 1: Bootstrap / Native Environment Check ─────────────────────
            activeStepIndex = 1
            activeStepName = "Bootstrap Environment"
            activeProgress = 0.15f
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 1,
                    totalSteps = 5,
                    stepLabel = if (hasBundledLibNode) {
                        "Step 1/5: Preparing native Bionic workspace..."
                    } else {
                        "Step 1/5: Checking Termux bootstrap (arm64-v8a)..."
                    },
                    progress = 0.15f
                )
            )
            try {
                if (hasBundledLibNode) {
                    File(usrDir, "tmp").mkdirs()
                    homeDir.mkdirs()
                    TermuxBootstrapInstaller.ensureWorkspaceAlias(appContext)
                    onTerminalLine("\u001B[1;32m${NodeBridge.LIBNODE_DETECTED_LOG}\u001B[0m")
                    onTerminalLine("\u001B[90m[AUTO 1/5] Bundled libnode.so active — skipping 100MB Termux bootstrap archive\u001B[0m")
                    onLog(LogLevel.INFO, "AUTO_1", "Bundled libnode.so detected — skipped heavy bootstrap download")
                } else {
                    val bashMissing = !hasBootstrapBinaries(usrDir)
                    if (bashMissing) {
                        onTerminalLine("\u001B[1;32m[AUTO 1/5]\u001B[0m Termux bootstrap missing — downloading arm64-v8a bootstrap...")
                        retryStep(
                            stepName = "Termux bootstrap download",
                            onTerminalLine = onTerminalLine,
                            onLog = onLog
                        ) {
                            TermuxBootstrapInstaller.installBootstrap(appContext) { line ->
                                onTerminalLine(line)
                            }
                        }.getOrElse { err ->
                            return@withContext failPipeline(1, "Bootstrap", 0.15f, err)
                        }
                        BotServiceController.terminalSession.finishIfRunning()
                        BotServiceController.ensureShellStarted(appContext)
                    } else {
                        TermuxBootstrapInstaller.chmod755Binaries(usrDir)
                        TermuxBootstrapInstaller.patchAllPrefixes(appContext, usrDir)
                        onTerminalLine("\u001B[90m[AUTO 1/5] Termux bootstrap present in filesDir/usr (skipping zip download)\u001B[0m")
                        onLog(LogLevel.SETUP, "AUTO_1", "Termux bootstrap present")
                    }
                }
                SetupStateGuard.markStepCompleted(appContext, 1)
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                return@withContext failPipeline(1, "Bootstrap", 0.15f, t)
            }

            // ── Step 2: Native libnode.so Check or Standalone Node.js ARM64 Fallback ──
            activeStepIndex = 2
            activeStepName = "Node.js Runtime"
            activeProgress = 0.40f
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
            try {
                usrDir.listFiles()?.filter { it.isDirectory && it.name.startsWith("node-v") }?.forEach {
                    it.deleteRecursively()
                }
                if (shouldSkipGlibcNodeDownload(hasBundledLibNode)) {
                    val libNodePath = BotSetupManager.getLibNodePath(appContext) ?: "System.loadLibrary(\"node\")"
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
                            return@withContext failPipeline(2, "Node.js runtime", 0.40f, err)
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
                SetupStateGuard.markStepCompleted(appContext, 2)
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                return@withContext failPipeline(2, "Node.js runtime", 0.40f, t)
            }

            // ── Step 3: Pure-Kotlin GitHub Zip Clone Nancy-Bot ───────────────────
            activeStepIndex = 3
            activeStepName = "Nancy-Bot Clone"
            activeProgress = 0.65f
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 3,
                    totalSteps = 5,
                    stepLabel = "Step 3/5: Cloning Nancy-Bot repository...",
                    progress = 0.65f
                )
            )
            var activeBotDir = BotSetupManager.getBotDir(appContext)
            try {
                if (!BotSetupManager.isNancyWorkspaceValid(activeBotDir)) {
                    onTerminalLine("\u001B[1;32m[AUTO 3/5]\u001B[0m Downloading Nancy-Bot repository via pure-Kotlin GitHub zip...")
                    onLog(LogLevel.SETUP, "AUTO_3", "Downloading $NANCY_REPO_URL")
                    retryStep(
                        stepName = "Nancy-Bot zip clone",
                        onTerminalLine = onTerminalLine,
                        onLog = onLog
                    ) {
                        BotSetupManager.downloadNancyBot(appContext) { lvl, tag, msg ->
                            onTerminalLine("[$tag] $msg")
                            onLog(lvl, tag, msg)
                        }
                    }.getOrElse { err ->
                        return@withContext failPipeline(3, "Nancy-Bot clone", 0.65f, err)
                    }
                    activeBotDir = BotSetupManager.getBotDir(appContext)
                } else {
                    BotSetupManager.finalizeClonedWorkspace(appContext, activeBotDir) { lvl, tag, msg ->
                        onLog(lvl, tag, msg)
                    }
                    onTerminalLine("\u001B[90m[AUTO 3/5] Verified ${activeBotDir.name}/index.js & valid package.json (skipping clone)\u001B[0m")
                    onLog(LogLevel.SETUP, "AUTO_3", "Nancy-Bot workspace verified")
                }
                if (!BotSetupManager.isNancyWorkspaceValid(activeBotDir)) {
                    throw IllegalStateException("Workspace validation failed: index.js or package.json missing/corrupt in ${activeBotDir.absolutePath}")
                }
                SetupStateGuard.markStepCompleted(appContext, 3)
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                return@withContext failPipeline(3, "Nancy-Bot clone", 0.65f, t)
            }

            // ── Step 4: Pure-Kotlin NpmTarballInstaller (Bypasses glibc node binary) ──
            activeStepIndex = 4
            activeStepName = "npm Dependencies"
            activeProgress = 0.85f
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 4,
                    totalSteps = 5,
                    stepLabel = "Step 4/5: Installing npm dependencies (pure-Kotlin)...",
                    progress = 0.85f
                )
            )
            try {
                if (!hasNodeModules(activeBotDir)) {
                    onTerminalLine(
                        "\u001B[1;32m[AUTO 4/5]\u001B[0m Running NpmTarballInstaller on ${activeBotDir.name}/package.json..."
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
                        installer.installFromPackageJson { progressLine ->
                            onTerminalLine(progressLine)
                        }
                    }.getOrElse { err ->
                        return@withContext failPipeline(4, "npm dependencies", 0.85f, err)
                    }
                } else {
                    onTerminalLine("\u001B[90m[AUTO 4/5] node_modules already populated (skipping npm install)\u001B[0m")
                    onLog(LogLevel.SETUP, "AUTO_4", "node_modules already installed")
                }
                SetupStateGuard.markStepCompleted(appContext, 4)
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                return@withContext failPipeline(4, "npm dependencies", 0.85f, t)
            }

            // ── Step 5: Isolated :node Launch + Diagnostic Pre-Flight + Port 3000 ──
            activeStepIndex = 5
            activeStepName = "Start Bot Engine"
            activeProgress = 0.95f
            if (SetupStateGuard.isCircuitBreakerTripped(appContext)) {
                return@withContext failPipeline(
                    5,
                    "Circuit Breaker",
                    0.95f,
                    IllegalStateException(SetupStateGuard.CIRCUIT_BREAKER_MESSAGE)
                )
            }
            onState(
                AutoSetupState(
                    isRunning = true,
                    currentStepIndex = 5,
                    totalSteps = 5,
                    stepLabel = "Step 5/5: Starting Nancy-Bot & loading plugins (up to 90s)...",
                    progress = 0.95f,
                    step5CrashCount = SetupStateGuard.getStep5CrashCount(appContext)
                )
            )
            try {
                if (shouldUseLibNodeLaunch(hasBundledLibNode)) {
                    onTerminalLine("\u001B[1;32m${NodeBridge.LIBNODE_DETECTED_LOG}\u001B[0m")
                    onTerminalLine("\u001B[1;32m[AUTO 5/5]\u001B[0m Launching ${activeBotDir.name}/index.js in isolated :node process...")
                    onLog(LogLevel.INFO, "AUTO_5", NodeBridge.LIBNODE_DETECTED_LOG)

                    val startOutcome = BotServiceController.startAndAwaitReady(
                        appContext,
                        timeoutMs = BotServiceController.PORT_3000_READY_TIMEOUT_MS
                    )
                    return@withContext startOutcome.fold(
                        onSuccess = {
                            SetupStateGuard.resetStep5CrashCount(appContext)
                            SetupStateGuard.markSetupFinished(appContext)
                            val alivePending = BotServiceController.timedOutWhileRuntimeAlive
                            val doneState = AutoSetupState(
                                isRunning = false,
                                currentStepIndex = 5,
                                totalSteps = 5,
                                stepLabel = if (alivePending) {
                                    "Running (:node loading plugins on port 3000)"
                                } else {
                                    "Ready • Nancy-Bot running on port 3000"
                                },
                                progress = 1.0f,
                                previewNotice = if (alivePending) {
                                    "[WARN] :node is still alive after 90s while loading plugins. Kept running — open Live Console to view node_output.log."
                                } else {
                                    null
                                },
                                canResume = false,
                                step5CrashCount = 0,
                                circuitBreakerTripped = false
                            )
                            onState(doneState)
                            Result.success(doneState)
                        },
                        onFailure = { err ->
                            if (err is CancellationException) throw err
                            failPipeline(5, "Start Bot Engine", 0.95f, err)
                        }
                    )
                }

                when (val check = preflightCheckNodeBinary(usrDir, homeDir, onTerminalLine)) {
                    is NodePreflightResult.Ready -> {
                        onTerminalLine("\u001B[1;32m[AUTO 5/5]\u001B[0m Starting node index.js under persistent BotService...")
                        onLog(LogLevel.INFO, "AUTO_5", "Launching node index.js bound to BotService")
                        val startOutcome = BotServiceController.startAndAwaitReady(
                            appContext,
                            timeoutMs = BotServiceController.PORT_3000_READY_TIMEOUT_MS
                        )
                        return@withContext startOutcome.fold(
                            onSuccess = {
                                SetupStateGuard.resetStep5CrashCount(appContext)
                                SetupStateGuard.markSetupFinished(appContext)
                                val alivePending = BotServiceController.timedOutWhileRuntimeAlive
                                val doneState = AutoSetupState(
                                    isRunning = false,
                                    currentStepIndex = 5,
                                    totalSteps = 5,
                                    stepLabel = if (alivePending) {
                                        "Running (:node loading plugins on port 3000)"
                                    } else {
                                        "Ready • Nancy-Bot running on port 3000"
                                    },
                                    progress = 1.0f,
                                    previewNotice = if (alivePending) {
                                        "[WARN] Node process is still alive after 90s while loading plugins. Kept running — open Live Console to view node_output.log."
                                    } else {
                                        null
                                    },
                                    canResume = false,
                                    step5CrashCount = 0,
                                    circuitBreakerTripped = false
                                )
                                onState(doneState)
                                Result.success(doneState)
                            },
                            onFailure = { err ->
                                if (err is CancellationException) throw err
                                failPipeline(5, "Start Bot Engine", 0.95f, err)
                            }
                        )
                    }
                    is NodePreflightResult.GlibcMismatch -> {
                        return@withContext failPipeline(
                            5,
                            "Android Bionic Node.js required",
                            0.95f,
                            IllegalStateException(check.diagnostic)
                        )
                    }
                    is NodePreflightResult.Failed -> {
                        return@withContext failPipeline(
                            5,
                            "Node pre-flight",
                            0.95f,
                            IllegalStateException(check.reason)
                        )
                    }
                }
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                return@withContext failPipeline(5, "Start Bot Engine", 0.95f, t)
            }
        } catch (ce: CancellationException) {
            SetupStateGuard.clearInProgressWithoutError(appContext)
            onTerminalLine("\u001B[1;33m[CANCELLED]\u001B[0m Setup coroutine cancelled cleanly.")
            throw ce
        } catch (t: Throwable) {
            return@withContext failPipeline(activeStepIndex, activeStepName, activeProgress, t)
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
        } catch (t: Throwable) {
            onTerminalLine("\u001B[1;31m[ERROR]\u001B[0m Node extract failed: ${t::class.java.simpleName}: ${t.message}")
            Result.failure(t)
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
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                Result.failure(t)
            }
            if (res.isSuccess) {
                return res
            }
            lastError = res.exceptionOrNull()
            if (lastError is CancellationException) throw lastError
            val errText = lastError?.message ?: "unknown error"
            onTerminalLine("\u001B[1;31m[ERR]\u001B[0m $stepName attempt $attempt/$maxAttempts failed: $errText")
            onLog(LogLevel.ERROR, "RETRY", "$stepName attempt $attempt/$maxAttempts failed: $errText")
            if (lastError is Error || lastError is UnsatisfiedLinkError || isError2OrGlibcMismatch(errText)) {
                if (isError2OrGlibcMismatch(errText)) {
                    onTerminalLine("\u001B[1;33m$GLIBC_MISMATCH_WARN\u001B[0m")
                }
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
