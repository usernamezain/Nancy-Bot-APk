package com.example.service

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
import java.net.InetSocketAddress
import java.net.Socket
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

    fun recoverInterruptedSetup(context: Context): AutoSetupState? {
        val recovered = SetupStateGuard.recoverIfInterrupted(context)
        if (recovered != null) {
            _serviceRunning.value = false
            _autoSetupState.value = recovered
            runCatching { stop(context) }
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

    suspend fun startAndAwaitReady(context: Context, timeoutMs: Long = 15_000L): Result<Unit> {
        _startupError.value = null
        start(context)
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (_serviceRunning.value && isPortListening("127.0.0.1", 3000)) {
                return Result.success(Unit)
            }
            val err = _startupError.value
            if (!err.isNullOrBlank()) {
                return Result.failure(IllegalStateException(err))
            }
            delay(250L)
        }
        val finalErr = _startupError.value
            ?: "Bot did not start listening on 127.0.0.1:3000 within ${timeoutMs / 1000}s"
        stop(context)
        return Result.failure(IllegalStateException(finalErr))
    }

    fun stop(context: Context) {
        val intent = Intent(context, BotService::class.java).apply {
            action = BotService.ACTION_STOP_ENGINE
        }
        runCatching { context.startService(intent) }
        _serviceRunning.value = false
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
    private var nodeRuntimeThread: Thread? = null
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
                    if (!isEngineActive.get() && !BotServiceController.serviceRunning.value) {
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
            nodeRuntimeThread = null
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
                runtimeStatusText = "Loading libnode.so"
                whatsappLabel = "starting"
                val launchResult = try {
                    NodeBridge.startNancyBotThread(
                        context = applicationContext,
                        projectDir = projectDir,
                        onOutputLine = { line ->
                            session.appendLocalLine(line)
                            val cleanLine = line.replace(Regex("\u001B\\[[0-9;]*m"), "")
                            handleRuntimeOutputLine(cleanLine)
                        },
                        onExit = { code, err ->
                            if (!isUserStopped.get()) {
                                val exitMsg = "libnode.so exited (code=$code${if (err != null) ", $err" else ""})"
                                session.appendLocalLine("\u001B[1;33m[NODE]\u001B[0m $exitMsg")
                                failEngineStartup(exitMsg)
                            }
                        }
                    )
                } catch (t: Throwable) {
                    Result.failure(t)
                }

                launchResult.onSuccess { worker ->
                    nodeRuntimeThread = worker
                    awaitPort3000ThenPromote(
                        runtimeLabel = "libnode.so Active",
                        isRuntimeAlive = { worker.isAlive || NodeBridge.isNodeRuntimeRunning() }
                    )
                }.onFailure { err ->
                    val errText = "${err::class.java.simpleName}: ${err.message ?: "Failed loading libnode.so"}"
                    failEngineStartup(errText)
                }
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
        } catch (t: Throwable) {
            CrashLogger.recordSetupCrash(applicationContext, 5, "BotService startup", t)
            failEngineStartup("${t::class.java.simpleName}: ${t.message ?: "Bot startup error"}")
        }
    }

    private suspend fun awaitPort3000ThenPromote(
        runtimeLabel: String,
        isRuntimeAlive: () -> Boolean
    ) {
        val deadline = System.currentTimeMillis() + 15_000L
        while (!isUserStopped.get() && System.currentTimeMillis() < deadline) {
            if (BotServiceController.isPortListening("127.0.0.1", 3000)) {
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
                val err = BotServiceController.startupError.value
                    ?: "Node.js runtime stopped before port 3000 started listening."
                failEngineStartup(err)
                return
            }
            delay(250L)
        }
        if (!isUserStopped.get()) {
            failEngineStartup("Timed out waiting for Nancy-Bot bridge on 127.0.0.1:3000.")
        }
    }

    private fun failEngineStartup(reason: String) {
        isEngineActive.set(false)
        BotServiceController.setRunning(false)
        BotServiceController.setStartupError(reason)
        runtimeStatusText = "Stopped"
        whatsappLabel = "error"
        tickerJob?.cancel()
        tickerJob = null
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
        nodeRuntimeThread = null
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
