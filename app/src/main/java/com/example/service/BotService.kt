package com.example.service

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.example.MainActivity
import com.example.R
import com.example.model.AutoSetupState
import com.example.model.LogLevel
import com.termux.terminal.TerminalSession
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

object BotServiceController {
    private val _serviceRunning = MutableStateFlow(false)
    val serviceRunning: StateFlow<Boolean> = _serviceRunning.asStateFlow()

    private val _autoSetupState = MutableStateFlow(AutoSetupState())
    val autoSetupState: StateFlow<AutoSetupState> = _autoSetupState.asStateFlow()

    private val _startupError = MutableStateFlow<String?>(null)
    val startupError: StateFlow<String?> = _startupError.asStateFlow()

    val terminalSession: TerminalSession = TerminalSession()

    private val fallbackSetupScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    const val PORT_3000_READY_TIMEOUT_MS = 90_000L
    const val PORT_3000_POLL_INTERVAL_MS = 1_500L

    @Volatile
    internal var timedOutWhileRuntimeAlive: Boolean = false

    @Volatile
    var onAutoSetupLog: ((LogLevel, String, String) -> Unit)? = null

    internal fun setRunning(running: Boolean) {
        _serviceRunning.value = running
    }

    internal fun updateAutoSetupState(state: AutoSetupState) {
        _autoSetupState.value = state
    }

    internal fun setStartupError(message: String?) {
        _startupError.value = message
    }

    internal fun shouldPreserveRunningNodeOnTimeout(
        runtimeAlive: Boolean,
        logRecentlyUpdated: Boolean
    ): Boolean = runtimeAlive || logRecentlyUpdated

    fun isNodeProcessAlive(context: Context): Boolean {
        val procAlive = runCatching {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            am?.runningAppProcesses?.any { it.processName.endsWith(":node") } == true
        }.getOrDefault(false)
        if (procAlive) return true
        val statusText = runCatching {
            val f = NodeBridge.nodeStatusFile(context)
            if (f.exists()) f.readText(Charsets.UTF_8).trim() else ""
        }.getOrDefault("")
        if (statusText.startsWith("EXITED:") || statusText == "STOPPED") return false
        return NodeBridge.isLogRecentlyUpdated(context, windowMs = 15_000L)
    }

    fun recoverInterruptedSetup(context: Context): AutoSetupState? {
        val recovered = SetupStateGuard.recoverIfInterrupted(context)
        if (recovered != null) {
            _serviceRunning.value = false
            _autoSetupState.value = recovered
            if (isNodeProcessAlive(context) || isPortListening("127.0.0.1", 3000)) {
                runCatching { stop(context) }
            }
        }
        return recovered
    }

    fun ensureShellStarted(context: Context) {
        TermuxBootstrapInstaller.ensureWorkspaceAlias(context)
        val botDir = BotSetupManager.getBotDir(context)
        val workingDir = if (botDir.exists()) botDir else context.filesDir
        val prefixDir = TermuxBootstrapInstaller.getUsrDir(context)
        terminalSession.start(
            workingDir = workingDir,
            prefixDir = prefixDir,
            homeDir = context.filesDir
        )
    }

    fun ensureForegroundShell(context: Context) {
        ensureShellStarted(context)
    }

    fun startAutoSetup(context: Context) {
        if (_autoSetupState.value.isRunning) return
        val appContext = context.applicationContext
        if (SetupStateGuard.isCircuitBreakerTripped(appContext)) {
            val count = SetupStateGuard.getStep5CrashCount(appContext)
            _autoSetupState.value = SetupStateGuard.recoverFromValues(
                inProgress = false,
                lastCompletedStep = 4,
                lastError = SetupStateGuard.CIRCUIT_BREAKER_MESSAGE,
                crashFallback = null,
                step5CrashCount = count
            ) ?: AutoSetupState(
                isRunning = false,
                currentStepIndex = 5,
                totalSteps = 5,
                stepLabel = "Step 5/5 Halted (Crash-Loop Circuit Breaker)",
                progress = 0.95f,
                errorMessage = SetupStateGuard.CIRCUIT_BREAKER_MESSAGE,
                canResume = false,
                step5CrashCount = count,
                circuitBreakerTripped = true
            )
            return
        }
        _autoSetupState.value = AutoSetupState(
            isRunning = true,
            currentStepIndex = 1,
            totalSteps = 5,
            stepLabel = "Starting Auto Setup...",
            progress = 0.05f
        )
        val intent = Intent(appContext, BotService::class.java).apply {
            action = BotService.ACTION_RUN_AUTO_SETUP
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                appContext.startForegroundService(intent)
            } else {
                appContext.startService(intent)
            }
        } catch (t: Throwable) {
            // Fallback strictly on Dispatchers.IO if OS denies startForegroundService from background
            fallbackSetupScope.launch {
                runAutoSetupPipelineSafely(appContext)
            }
        }
    }

    internal suspend fun runAutoSetupPipelineSafely(appContext: Context): Result<AutoSetupState> {
        return try {
            AutoSetupPipeline.run(
                context = appContext,
                onState = { st -> updateAutoSetupState(st) },
                onTerminalLine = { line -> terminalSession.appendLocalLine(line) },
                onLog = { lvl, tag, msg -> onAutoSetupLog?.invoke(lvl, tag, msg) }
            )
        } catch (ce: CancellationException) {
            SetupStateGuard.clearInProgressWithoutError(appContext)
            throw ce
        } catch (t: Throwable) {
            val err = "${t::class.java.simpleName}: ${t.message ?: "Unexpected setup error"}"
            CrashLogger.recordSetupCrash(appContext, 1, "AutoSetup", t)
            SetupStateGuard.markSetupFailed(appContext, 1, err)
            updateAutoSetupState(
                AutoSetupState(
                    isRunning = false,
                    currentStepIndex = 1,
                    totalSteps = 5,
                    stepLabel = "Auto Setup Interrupted",
                    progress = 0f,
                    errorMessage = err,
                    canResume = true
                )
            )
            Result.failure(t)
        }
    }

    fun start(context: Context) {
        _startupError.value = null
        timedOutWhileRuntimeAlive = false
        val intent = Intent(context, BotService::class.java).apply {
            action = BotService.ACTION_START_ENGINE
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        } catch (t: Throwable) {
            val msg = "Unable to start BotService: ${t::class.java.simpleName}: ${t.message}"
            _startupError.value = msg
            terminalSession.appendLocalLine("\u001B[1;31m[ERROR]\u001B[0m $msg")
        }
    }

    suspend fun startAndAwaitReady(
        context: Context,
        timeoutMs: Long = PORT_3000_READY_TIMEOUT_MS
    ): Result<Unit> {
        if (SetupStateGuard.isCircuitBreakerTripped(context)) {
            val msg = SetupStateGuard.CIRCUIT_BREAKER_MESSAGE
            _startupError.value = msg
            return Result.failure(IllegalStateException(msg))
        }
        _startupError.value = null
        timedOutWhileRuntimeAlive = false
        start(context)
        val deadline = System.currentTimeMillis() + timeoutMs + 8_000L
        while (System.currentTimeMillis() < deadline) {
            if (_serviceRunning.value && isPort3000Http200Ready()) {
                timedOutWhileRuntimeAlive = false
                SetupStateGuard.resetStep5CrashCount(context)
                return Result.success(Unit)
            }
            if (_serviceRunning.value && timedOutWhileRuntimeAlive) {
                SetupStateGuard.resetStep5CrashCount(context)
                return Result.success(Unit)
            }
            val err = _startupError.value
            if (!err.isNullOrBlank()) {
                return Result.failure(IllegalStateException(err))
            }
            delay(PORT_3000_POLL_INTERVAL_MS)
        }

        val errAfterTimeout = _startupError.value
        if (!errAfterTimeout.isNullOrBlank()) {
            return Result.failure(IllegalStateException(errAfterTimeout))
        }

        val stillAlive = shouldPreserveRunningNodeOnTimeout(
            runtimeAlive = isNodeProcessAlive(context),
            logRecentlyUpdated = NodeBridge.isLogRecentlyUpdated(context, windowMs = 15_000L)
        )
        if (stillAlive) {
            val warnMsg = "[WARN] :node is still alive after ${timeoutMs / 1000}s while loading plugins (port 3000 not bound yet). Keeping :node running — open Console to view node_output.log."
            NodeBridge.appendNodeLogLine(context, warnMsg)
            terminalSession.appendLocalLine("\u001B[1;33m$warnMsg\u001B[0m")
            onAutoSetupLog?.invoke(LogLevel.WARN, "NODE", warnMsg)
            timedOutWhileRuntimeAlive = true
            SetupStateGuard.resetStep5CrashCount(context)
            _serviceRunning.value = true
            return Result.success(Unit)
        }

        val tail = NodeBridge.readNodeOutputTail(context, 10)
        val baseErr = "Bot did not respond 200 OK on 127.0.0.1:3000 within ${timeoutMs / 1000}s"
        val finalErr = if (tail.isNotBlank() && !baseErr.contains(tail)) {
            "$baseErr\n\nnode_output.log:\n$tail"
        } else {
            baseErr
        }
        stop(context)
        return Result.failure(IllegalStateException(finalErr))
    }

    fun stop(context: Context) {
        NodeEngineService.stop(context)
        val intent = Intent(context, BotService::class.java).apply {
            action = BotService.ACTION_STOP_ENGINE
        }
        runCatching { context.startService(intent) }
        _serviceRunning.value = false
    }

    fun resetEngineState(context: Context) {
        stop(context)
        SetupStateGuard.resetEngineState(context)
        _startupError.value = null
        _autoSetupState.value = AutoSetupState()
        terminalSession.appendLocalLine("\u001B[1;32m[RESET]\u001B[0m Engine state and Step 5 crash counter cleared.")
    }

    fun isPortListening(host: String = "127.0.0.1", port: Int = 3000, connectTimeoutMs: Int = 250): Boolean {
        return try {
            Socket().use { socket ->
                socket.connect(InetSocketAddress(host, port), connectTimeoutMs)
                true
            }
        } catch (_: Throwable) {
            false
        }
    }

    fun isPort3000Http200Ready(host: String = "127.0.0.1", port: Int = 3000): Boolean {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("http://$host:$port/api/status").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 350
                readTimeout = 450
            }
            conn.responseCode == HttpURLConnection.HTTP_OK
        } catch (_: Throwable) {
            false
        } finally {
            runCatching { conn?.disconnect() }
        }
    }

    fun isNativeNodeAvailable(context: Context): Boolean {
        if (NodeBridge.isLibNodeAvailable(context)) {
            return true
        }
        val termuxNode = File(TermuxBootstrapInstaller.getUsrDir(context), "bin/node")
        return termuxNode.exists() && termuxNode.canExecute()
    }

    fun restart(context: Context) {
        _startupError.value = null
        val intent = Intent(context, BotService::class.java).apply {
            action = BotService.ACTION_RESTART_ENGINE
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        } catch (t: Throwable) {
            _startupError.value = "${t::class.java.simpleName}: ${t.message}"
        }
    }
}

class BotService : Service() {

    companion object {
        const val ACTION_RUN_AUTO_SETUP = "com.example.action.RUN_AUTO_SETUP"
        const val ACTION_START_ENGINE = "com.example.action.START_ENGINE"
        const val ACTION_START_SHELL_KEEPALIVE = "com.example.action.START_SHELL_KEEPALIVE"
        const val ACTION_STOP_ENGINE = "com.example.action.STOP_ENGINE"
        const val ACTION_RESTART_ENGINE = "com.example.action.RESTART_ENGINE"
        private const val CHANNEL_ID = "bot_engine_channel"
        private const val NOTIFICATION_ID = 3000
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var wakeLock: PowerManager.WakeLock? = null
    private var tickerJob: Job? = null
    private var setupJob: Job? = null
    private var engineStartJob: Job? = null
    private var logTailJob: Job? = null
    private var startTimestampMs: Long = 0L

    private val isUserStopped = AtomicBoolean(false)
    private val isEngineActive = AtomicBoolean(false)

    @Volatile
    private var botDisplayName = "Nancy-Bot"

    @Volatile
    private var whatsappLabel = "idle"

    @Volatile
    private var runtimeStatusText = "Starting"

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        CrashLogger.installUncaughtExceptionHandler(applicationContext)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_ENGINE) {
            isUserStopped.set(true)
            stopEngineAndSelf()
            return START_NOT_STICKY
        }

        if (intent?.action == ACTION_RUN_AUTO_SETUP) {
            isUserStopped.set(false)
            botDisplayName = readBotName(BotSetupManager.getBotDir(applicationContext))
            startForegroundWithNotification(
                uptimeSeconds = 0L,
                statusOverride = "Running Auto Setup on background IO..."
            )
            if (setupJob?.isActive != true) {
                setupJob = serviceScope.launch(Dispatchers.IO) {
                    BotServiceController.runAutoSetupPipelineSafely(applicationContext)
                    if (!isEngineActive.get() && !BotServiceController.serviceRunning.value && engineStartJob?.isActive != true) {
                        releaseWakeLock()
                        stopForeground(STOP_FOREGROUND_REMOVE)
                        stopSelf()
                    }
                }
            }
            return START_NOT_STICKY
        }

        if (intent?.action == ACTION_RESTART_ENGINE) {
            val projectDir = BotSetupManager.getBotDir(applicationContext)
            isUserStopped.set(false)
            isEngineActive.set(false)
            BotServiceController.setRunning(false)
            BotServiceController.setStartupError(null)
            tickerJob?.cancel()
            tickerJob = null
            engineStartJob?.cancel()
            engineStartJob = null
            logTailJob?.cancel()
            logTailJob = null
            NodeEngineService.stop(applicationContext)
            NodeBridge.stopTracking()
            releaseWakeLock()
            BotServiceController.terminalSession.finishIfRunning()
            botDisplayName = readBotName(projectDir)
            startForegroundWithNotification(uptimeSeconds = 0L, statusOverride = "Restarting Nancy-Bot...")
            engineStartJob = serviceScope.launch(Dispatchers.IO) {
                delay(250L)
                if (!isUserStopped.get()) {
                    launchBotAndAwaitPort3000(projectDir)
                }
            }
            return START_STICKY
        }

        isUserStopped.set(false)
        val projectDir = BotSetupManager.getBotDir(applicationContext)
        botDisplayName = readBotName(projectDir)

        if (!isEngineActive.get() && engineStartJob?.isActive != true) {
            BotServiceController.setStartupError(null)
            startForegroundWithNotification(uptimeSeconds = 0L, statusOverride = "Starting runtime...")
            engineStartJob = serviceScope.launch(Dispatchers.IO) {
                launchBotAndAwaitPort3000(projectDir)
            }
        }
        return START_STICKY
    }

    private suspend fun launchBotAndAwaitPort3000(projectDir: File) {
        val session = BotServiceController.terminalSession
        try {
            if (!projectDir.exists() || !File(projectDir, "index.js").exists()) {
                failEngineStartup("Nancy-Bot workspace not initialized (missing index.js in ${projectDir.absolutePath}).")
                return
            }

            if (NodeBridge.isLibNodeAvailable(applicationContext)) {
                if (SetupStateGuard.isCircuitBreakerTripped(applicationContext)) {
                    failEngineStartup(SetupStateGuard.CIRCUIT_BREAKER_MESSAGE)
                    return
                }
                val libNodeFile = NodeBridge.findLibNodeFile(applicationContext)
                if (libNodeFile == null || !NodeBridge.isJniBridgeAvailable(applicationContext)) {
                    failEngineStartup("libnode.so or JNI bridge libnative-lib.so is missing in nativeLibraryDir.")
                    return
                }

                runtimeStatusText = "Pre-flight Check"
                whatsappLabel = "starting"
                NodeBridge.clearNodeOutputLog(applicationContext)
                NodeBridge.appendNodeLogLine(
                    applicationContext,
                    "[BOOT] Verified libnode=${libNodeFile.absolutePath} (${libNodeFile.length()} bytes) | workspace=${projectDir.absolutePath}"
                )
                startTailingNodeOutputLog()

                // 1-second diagnostic smoke test in isolated :node_diag process
                val preflightResult = runIsolatedDiagnosticPreflight(projectDir)
                if (preflightResult.isFailure) {
                    val crashCount = SetupStateGuard.incrementStep5CrashCount(applicationContext)
                    val preErr = preflightResult.exceptionOrNull()?.message ?: "libnode.so diagnostic pre-flight failed"
                    val tail = NodeBridge.readNodeOutputTail(applicationContext, 12)
                    val diag = if (crashCount >= SetupStateGuard.STEP5_CRASH_LIMIT) {
                        SetupStateGuard.CIRCUIT_BREAKER_MESSAGE
                    } else if (tail.isNotBlank()) {
                        "$preErr\n\nnode_output.log:\n$tail"
                    } else {
                        preErr
                    }
                    failEngineStartup(diag)
                    return
                }

                // Increment Step 5 crash counter right before starting :node; reset ONLY after 200 OK on :3000
                val attemptCrashCount = SetupStateGuard.incrementStep5CrashCount(applicationContext)
                runtimeStatusText = "Starting :node"
                session.appendLocalLine(
                    "\u001B[1;36m[NODE]\u001B[0m Launching isolated :node process (guard attempt $attemptCrashCount/${SetupStateGuard.STEP5_CRASH_LIMIT})..."
                )
                NodeEngineService.start(applicationContext, projectDir)

                val statusFile = NodeBridge.nodeStatusFile(applicationContext)
                var sawNodeProcessAlive = false
                awaitPort3000ThenPromote(
                    runtimeLabel = "libnode.so (:node)",
                    timeoutMs = BotServiceController.PORT_3000_READY_TIMEOUT_MS,
                    pollIntervalMs = BotServiceController.PORT_3000_POLL_INTERVAL_MS,
                    isRuntimeAlive = {
                        val procAlive = isProcessRunningSuffix(":node")
                        if (procAlive) sawNodeProcessAlive = true
                        val statusText = runCatching {
                            if (statusFile.exists()) statusFile.readText(Charsets.UTF_8).trim() else ""
                        }.getOrDefault("")
                        val logActive = NodeBridge.isLogRecentlyUpdated(applicationContext, windowMs = 15_000L)
                        when {
                            statusText.startsWith("EXITED:") || statusText == "STOPPED" -> false
                            procAlive || logActive -> true
                            statusText.startsWith("RUNNING:") -> false
                            sawNodeProcessAlive -> false
                            else -> true // still starting up
                        }
                    },
                    onFailureCleanup = {
                        NodeEngineService.stop(applicationContext)
                    }
                )
                return
            }

            // Fallback: Termux /usr/bin/node executable
            val usrDir = TermuxBootstrapInstaller.getUsrDir(applicationContext)
            val usrNode = File(usrDir, "bin/node")
            if (!usrNode.exists()) {
                failEngineStartup("Node.js runtime unavailable (libnode.so and filesDir/usr/bin/node are both missing).")
                return
            }
            when (val check = AutoSetupPipeline.preflightCheckNodeBinary(usrDir, applicationContext.filesDir) { line ->
                session.appendLocalLine(line)
            }) {
                is NodePreflightResult.Ready -> {
                    BotServiceController.ensureShellStarted(applicationContext)
                    session.onOutputLine = { cleanLine -> handleRuntimeOutputLine(cleanLine) }
                    session.sendCommand("cd \"${projectDir.absolutePath}\" && \"${usrNode.absolutePath}\" index.js")
                    awaitPort3000ThenPromote(
                        runtimeLabel = "Node.js PTY",
                        timeoutMs = BotServiceController.PORT_3000_READY_TIMEOUT_MS,
                        pollIntervalMs = BotServiceController.PORT_3000_POLL_INTERVAL_MS,
                        isRuntimeAlive = { session.state.value.isRunning }
                    )
                }
                is NodePreflightResult.GlibcMismatch -> {
                    failEngineStartup(check.diagnostic)
                }
                is NodePreflightResult.Failed -> {
                    failEngineStartup(check.reason)
                }
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (t: Throwable) {
            CrashLogger.recordSetupCrash(applicationContext, 5, "BotService startup", t)
            failEngineStartup("${t::class.java.simpleName}: ${t.message ?: "Bot startup error"}")
        }
    }

    private suspend fun runIsolatedDiagnosticPreflight(projectDir: File): Result<Unit> {
        val preflightFile = NodeBridge.nodePreflightFile(applicationContext)
        runCatching { preflightFile.delete() }
        NodePreflightService.startPreflight(applicationContext, projectDir)
        val deadline = System.currentTimeMillis() + 3_500L
        var sawDiagProc = false
        while (System.currentTimeMillis() < deadline && !isUserStopped.get()) {
            val status = runCatching {
                if (preflightFile.exists()) preflightFile.readText(Charsets.UTF_8).trim() else ""
            }.getOrDefault("")
            if (status == "OK") {
                return Result.success(Unit)
            }
            if (status.startsWith("FAILED:")) {
                return Result.failure(IllegalStateException(status.removePrefix("FAILED:")))
            }
            val diagAlive = isProcessRunningSuffix(":node_diag")
            if (diagAlive) {
                sawDiagProc = true
            } else if (sawDiagProc && status == "RUNNING") {
                return Result.failure(
                    IllegalStateException("libnode.so diagnostic process (:node_diag) crashed before returning NODE_OK.")
                )
            }
            delay(150L)
        }
        val finalLog = NodeBridge.readNodeOutputLog(applicationContext)
        return if (finalLog.contains("NODE_OK")) {
            Result.success(Unit)
        } else {
            Result.failure(IllegalStateException("libnode.so diagnostic smoke test timed out or crashed."))
        }
    }

    private suspend fun awaitPort3000ThenPromote(
        runtimeLabel: String,
        timeoutMs: Long = BotServiceController.PORT_3000_READY_TIMEOUT_MS,
        pollIntervalMs: Long = BotServiceController.PORT_3000_POLL_INTERVAL_MS,
        isRuntimeAlive: () -> Boolean,
        onFailureCleanup: () -> Unit = {}
    ) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (!isUserStopped.get() && System.currentTimeMillis() < deadline) {
            if (BotServiceController.isPort3000Http200Ready("127.0.0.1", 3000)) {
                BotServiceController.timedOutWhileRuntimeAlive = false
                SetupStateGuard.resetStep5CrashCount(applicationContext)
                isEngineActive.set(true)
                startTimestampMs = System.currentTimeMillis()
                runtimeStatusText = runtimeLabel
                acquireWakeLock()
                BotServiceController.setStartupError(null)
                BotServiceController.setRunning(true)
                updateNotificationNow(0L)
                startNotificationTicker()
                return
            }
            if (!isRuntimeAlive()) {
                delay(200L)
                if (!isRuntimeAlive()) {
                    onFailureCleanup()
                    val statusText = runCatching {
                        val f = NodeBridge.nodeStatusFile(applicationContext)
                        if (f.exists()) f.readText(Charsets.UTF_8).trim() else ""
                    }.getOrDefault("")
                    val tail = NodeBridge.readNodeOutputTail(applicationContext, 12)
                    val crashCount = SetupStateGuard.getStep5CrashCount(applicationContext)
                    val reason = if (crashCount >= SetupStateGuard.STEP5_CRASH_LIMIT) {
                        SetupStateGuard.CIRCUIT_BREAKER_MESSAGE
                    } else {
                        buildString {
                            append("Isolated :node runtime stopped before port 3000 responded 200 OK")
                            if (statusText.startsWith("EXITED:")) {
                                append(" (${statusText.removePrefix("EXITED:")})")
                            }
                            if (tail.isNotBlank()) {
                                append("\n\nnode_output.log:\n")
                                append(tail)
                            }
                        }
                    }
                    failEngineStartup(reason)
                    return
                }
            }
            delay(pollIntervalMs)
        }
        if (!isUserStopped.get()) {
            val stillAlive = BotServiceController.shouldPreserveRunningNodeOnTimeout(
                runtimeAlive = isRuntimeAlive(),
                logRecentlyUpdated = NodeBridge.isLogRecentlyUpdated(applicationContext, windowMs = 15_000L)
            )
            if (stillAlive) {
                val warnMsg = "[WARN] :node is still alive after ${timeoutMs / 1000}s while loading plugins (port 3000 not bound yet). Keeping :node running — open Console to view node_output.log."
                NodeBridge.appendNodeLogLine(applicationContext, warnMsg)
                BotServiceController.terminalSession.appendLocalLine("\u001B[1;33m$warnMsg\u001B[0m")
                BotServiceController.onAutoSetupLog?.invoke(LogLevel.WARN, "NODE", warnMsg)
                BotServiceController.timedOutWhileRuntimeAlive = true
                SetupStateGuard.resetStep5CrashCount(applicationContext)
                isEngineActive.set(true)
                startTimestampMs = System.currentTimeMillis()
                runtimeStatusText = "$runtimeLabel (loading)"
                acquireWakeLock()
                BotServiceController.setStartupError(null)
                BotServiceController.setRunning(true)
                updateNotificationNow(0L)
                startNotificationTicker()
                return
            }

            onFailureCleanup()
            val tail = NodeBridge.readNodeOutputTail(applicationContext, 12)
            val crashCount = SetupStateGuard.getStep5CrashCount(applicationContext)
            val msg = if (crashCount >= SetupStateGuard.STEP5_CRASH_LIMIT) {
                SetupStateGuard.CIRCUIT_BREAKER_MESSAGE
            } else if (tail.isNotBlank()) {
                "Timed out waiting for index.js on 127.0.0.1:3000 (${timeoutMs / 1000}s).\n\nnode_output.log:\n$tail"
            } else {
                "Timed out waiting for Nancy-Bot bridge on 127.0.0.1:3000 (${timeoutMs / 1000}s)."
            }
            failEngineStartup(msg)
        }
    }

    private fun startTailingNodeOutputLog() {
        logTailJob?.cancel()
        val logFile = NodeBridge.nodeOutputLogFile(applicationContext)
        logTailJob = serviceScope.launch(Dispatchers.IO) {
            var offset = 0L
            val session = BotServiceController.terminalSession
            while (isActive && !isUserStopped.get()) {
                runCatching {
                    if (logFile.exists()) {
                        val len = logFile.length()
                        if (len < offset) offset = 0L
                        if (len > offset) {
                            RandomAccessFile(logFile, "r").use { raf ->
                                raf.seek(offset)
                                val delta = ByteArray((len - offset).toInt().coerceAtMost(65_536))
                                val read = raf.read(delta)
                                if (read > 0) {
                                    offset += read
                                    val chunk = String(delta, 0, read, Charsets.UTF_8)
                                    chunk.lineSequence().forEach { rawLine ->
                                        val line = rawLine.trimEnd('\r')
                                        if (line.isNotEmpty()) {
                                            session.appendLocalLine(line)
                                            val clean = line.replace(Regex("\u001B\\[[0-9;]*m"), "")
                                            handleRuntimeOutputLine(clean)
                                            val level = when {
                                                clean.contains("FATAL", ignoreCase = true) ||
                                                    clean.contains("ERROR", ignoreCase = true) -> LogLevel.ERROR
                                                clean.contains("WARN", ignoreCase = true) -> LogLevel.WARN
                                                else -> LogLevel.INFO
                                            }
                                            BotServiceController.onAutoSetupLog?.invoke(level, "NODE", clean)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                delay(200L)
            }
        }
    }

    private fun isProcessRunningSuffix(suffix: String): Boolean {
        return runCatching {
            val am = getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            am?.runningAppProcesses?.any { it.processName.endsWith(suffix) } == true
        }.getOrDefault(false)
    }

    private fun failEngineStartup(reason: String) {
        isEngineActive.set(false)
        BotServiceController.setRunning(false)
        BotServiceController.setStartupError(reason)
        runtimeStatusText = "Stopped"
        whatsappLabel = "error"
        tickerJob?.cancel()
        tickerJob = null
        logTailJob?.cancel()
        logTailJob = null
        releaseWakeLock()
        BotServiceController.terminalSession.appendLocalLine("\u001B[1;31m[ERROR]\u001B[0m $reason")
        stopForeground(STOP_FOREGROUND_REMOVE)
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.cancel(NOTIFICATION_ID)
        stopSelf()
    }

    private fun startNotificationTicker() {
        tickerJob?.cancel()
        tickerJob = serviceScope.launch {
            while (isActive && isEngineActive.get() && !isUserStopped.get()) {
                if (BotServiceController.timedOutWhileRuntimeAlive &&
                    BotServiceController.isPort3000Http200Ready("127.0.0.1", 3000)
                ) {
                    BotServiceController.timedOutWhileRuntimeAlive = false
                    runtimeStatusText = runtimeStatusText.removeSuffix(" (loading)")
                }
                val uptime = ((System.currentTimeMillis() - startTimestampMs) / 1000L).coerceAtLeast(0L)
                updateNotificationNow(uptime)
                delay(1000L)
            }
        }
    }

    private fun handleRuntimeOutputLine(cleanLine: String) {
        when {
            cleanLine.contains("NANCY BOT CONNECTED", ignoreCase = true) -> {
                whatsappLabel = "open"
                runtimeStatusText = "Baileys Open"
            }
            cleanLine.contains("Pairing Code:", ignoreCase = true) -> {
                whatsappLabel = "pairing"
                runtimeStatusText = "Pairing Ready"
            }
            cleanLine.contains("[DISCONNECT]", ignoreCase = true) -> {
                whatsappLabel = "disconnected"
                runtimeStatusText = "Reconnecting"
            }
        }
    }

    private fun stopEngineAndSelf() {
        isUserStopped.set(true)
        isEngineActive.set(false)
        BotServiceController.setRunning(false)
        setupJob?.cancel()
        setupJob = null
        engineStartJob?.cancel()
        engineStartJob = null
        tickerJob?.cancel()
        tickerJob = null
        logTailJob?.cancel()
        logTailJob = null
        NodeEngineService.stop(applicationContext)
        NodeBridge.stopTracking()
        BotServiceController.terminalSession.onOutputLine = null
        BotServiceController.terminalSession.finishIfRunning()
        releaseWakeLock()
        stopForeground(STOP_FOREGROUND_REMOVE)
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.cancel(NOTIFICATION_ID)
        stopSelf()
    }

    private fun startForegroundWithNotification(
        uptimeSeconds: Long,
        statusOverride: String? = null
    ) {
        val notification = buildNotification(uptimeSeconds, statusOverride)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotificationNow(uptimeSeconds: Long) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification(uptimeSeconds))
    }

    private fun buildNotification(
        uptimeSeconds: Long,
        statusOverride: String? = null
    ): Notification {
        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            this,
            0,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, BotService::class.java).apply {
            action = ACTION_STOP_ENGINE
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val formattedUptime = formatDuration(uptimeSeconds)
        val statusText = statusOverride ?: "$runtimeStatusText • WA: $whatsappLabel • Uptime $formattedUptime"

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("$botDisplayName • BotEngine")
            .setContentText(statusText)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(contentPendingIntent)
            .addAction(
                android.R.drawable.ic_media_pause,
                "Stop Engine",
                stopPendingIntent
            )
            .build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = getString(R.string.notification_channel_desc)
                setShowBadge(false)
            }
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
    }

    private fun readBotName(projectDir: File): String {
        return runCatching {
            val cfg = File(projectDir, "config.json")
            if (cfg.exists()) JSONObject(cfg.readText()).optString("botName", "Nancy-Bot") else "Nancy-Bot"
        }.getOrDefault("Nancy-Bot")
    }

    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = powerManager.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "BotEngine::EngineWakeLock"
        ).apply {
            setReferenceCounted(false)
            acquire()
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
            }
        } catch (_: Exception) {
        }
        wakeLock = null
    }

    override fun onDestroy() {
        isEngineActive.set(false)
        BotServiceController.setRunning(false)
        setupJob?.cancel()
        engineStartJob?.cancel()
        tickerJob?.cancel()
        logTailJob?.cancel()
        releaseWakeLock()
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun formatDuration(totalSeconds: Long): String {
        val hours = totalSeconds / 3600
        val minutes = (totalSeconds % 3600) / 60
        val seconds = totalSeconds % 60
        return String.format("%02d:%02d:%02d", hours, minutes, seconds)
    }
}
