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
import java.util.concurrent.atomic.AtomicBoolean

object BotServiceController {
    private val _serviceRunning = MutableStateFlow(false)
    val serviceRunning: StateFlow<Boolean> = _serviceRunning.asStateFlow()

    val terminalSession: TerminalSession = TerminalSession()

    internal fun setRunning(running: Boolean) {
        _serviceRunning.value = running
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
        if (_serviceRunning.value) return
        val intent = Intent(context, BotService::class.java).apply {
            action = BotService.ACTION_START_SHELL_KEEPALIVE
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
    }

    fun start(context: Context) {
        val intent = Intent(context, BotService::class.java).apply {
            action = BotService.ACTION_START_ENGINE
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
    }

    fun stop(context: Context) {
        val intent = Intent(context, BotService::class.java).apply {
            action = BotService.ACTION_STOP_ENGINE
        }
        context.startService(intent)
    }

    fun isNativeNodeAvailable(context: Context): Boolean {
        if (NodeBridge.isLibNodeAvailable(context)) {
            return true
        }
        val termuxNode = File(TermuxBootstrapInstaller.getUsrDir(context), "bin/node")
        return termuxNode.exists() && termuxNode.canExecute()
    }

    fun restart(context: Context) {
        val intent = Intent(context, BotService::class.java).apply {
            action = BotService.ACTION_RESTART_ENGINE
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
    }
}

class BotService : Service() {

    companion object {
        const val ACTION_START_ENGINE = "com.example.action.START_ENGINE"
        const val ACTION_START_SHELL_KEEPALIVE = "com.example.action.START_SHELL_KEEPALIVE"
        const val ACTION_STOP_ENGINE = "com.example.action.STOP_ENGINE"
        const val ACTION_RESTART_ENGINE = "com.example.action.RESTART_ENGINE"
        private const val CHANNEL_ID = "bot_engine_channel"
        private const val NOTIFICATION_ID = 3000
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var wakeLock: PowerManager.WakeLock? = null
    private var tickerJob: Job? = null
    private var nodeRuntimeThread: Thread? = null
    private var startTimestampMs: Long = 0L

    private val isUserStopped = AtomicBoolean(false)
    private val isEngineActive = AtomicBoolean(false)

    @Volatile
    private var botDisplayName = "Nancy-Bot"

    @Volatile
    private var whatsappLabel = "terminal"

    @Volatile
    private var runtimeStatusText = "PTY Active"

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_ENGINE) {
            isUserStopped.set(true)
            stopEngineAndSelf()
            return START_NOT_STICKY
        }

        if (intent?.action == ACTION_RESTART_ENGINE) {
            val projectDir = BotSetupManager.getBotDir(applicationContext)
            isUserStopped.set(false)
            isEngineActive.set(false)
            tickerJob?.cancel()
            tickerJob = null
            nodeRuntimeThread = null
            NodeBridge.stopTracking()
            BotServiceController.terminalSession.finishIfRunning()
            botDisplayName = readBotName(projectDir)
            startForegroundWithNotification(uptimeSeconds = 0L)
            serviceScope.launch {
                delay(250L)
                if (!isUserStopped.get()) {
                    startPersistentTerminalEngine(projectDir, autoLaunchBot = true)
                }
            }
            return START_STICKY
        }

        val launchBot = intent?.action != ACTION_START_SHELL_KEEPALIVE
        isUserStopped.set(false)
        val projectDir = BotSetupManager.getBotDir(applicationContext)
        botDisplayName = readBotName(projectDir)

        if (!isEngineActive.get()) {
            startForegroundWithNotification(uptimeSeconds = 0L)
            startPersistentTerminalEngine(projectDir, autoLaunchBot = launchBot)
        } else if (launchBot && BotSetupManager.isBotSetup(applicationContext)) {
            launchNancyInTerminal(projectDir)
        }
        return START_STICKY
    }

    private fun startPersistentTerminalEngine(projectDir: File, autoLaunchBot: Boolean) {
        isEngineActive.set(true)
        startTimestampMs = System.currentTimeMillis()
        BotServiceController.setRunning(true)
        acquireWakeLock()

        val session = BotServiceController.terminalSession
        session.onOutputLine = { cleanLine ->
            handleRuntimeOutputLine(cleanLine)
        }

        BotServiceController.ensureShellStarted(applicationContext)
        val termState = session.state.value
        runtimeStatusText = if (termState.usingTermuxBootstrap) "Termux PTY" else "Shell Active"
        whatsappLabel = if (autoLaunchBot) "starting" else "shell"

        if (autoLaunchBot) {
            launchNancyInTerminal(projectDir)
        }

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

    private fun launchNancyInTerminal(projectDir: File) {
        val session = BotServiceController.terminalSession
        if (!projectDir.exists() || !File(projectDir, "index.js").exists()) {
            session.appendLocalLine(
                "\u001B[1;33m[WARN]\u001B[0m Nancy-Bot workspace not initialized. Run Setup Bot or 'git clone https://github.com/usernamezain/Nancy-Bot'."
            )
            return
        }

        if (NodeBridge.isLibNodeAvailable(applicationContext)) {
            runtimeStatusText = "libnode.so Active"
            whatsappLabel = "starting"
            val launchResult = NodeBridge.startNancyBotThread(
                context = applicationContext,
                projectDir = projectDir,
                onOutputLine = { line ->
                    session.appendLocalLine(line)
                    val cleanLine = line.replace(Regex("\u001B\\[[0-9;]*m"), "")
                    handleRuntimeOutputLine(cleanLine)
                },
                onExit = { code, err ->
                    if (!isUserStopped.get()) {
                        runtimeStatusText = if (code == 0) "libnode.so Exited" else "libnode.so Error ($code)"
                        whatsappLabel = "disconnected"
                        session.appendLocalLine(
                            "\u001B[1;33m[NODE]\u001B[0m libnode.so process exited (code=$code${if (err != null) ", $err" else ""})"
                        )
                    }
                }
            )
            launchResult.onSuccess { worker ->
                nodeRuntimeThread = worker
            }.onFailure { err ->
                runtimeStatusText = "JNI Bridge Error"
                whatsappLabel = "error"
                session.appendLocalLine("\u001B[1;31m[ERROR]\u001B[0m ${err.message}")
            }
            return
        }

        val usrDir = TermuxBootstrapInstaller.getUsrDir(applicationContext)
        val usrNode = File(usrDir, "bin/node")
        if (!usrNode.exists()) {
            session.appendLocalLine(
                "\u001B[1;33m[WARN]\u001B[0m Node.js binary not found in filesDir/usr/bin/node."
            )
            session.appendLocalLine(
                "\u001B[90m[HINT]\u001B[0m Run Auto Setup & Start or switch to Termux Mode to run 'node index.js'."
            )
            return
        }
        when (val check = AutoSetupPipeline.preflightCheckNodeBinary(usrDir, applicationContext.filesDir) { line ->
            session.appendLocalLine(line)
        }) {
            is NodePreflightResult.Ready -> {
                runtimeStatusText = "Node.js PTY"
                session.sendCommand("cd \"${projectDir.absolutePath}\" && \"${usrNode.absolutePath}\" index.js")
            }
            is NodePreflightResult.GlibcMismatch -> {
                runtimeStatusText = "Bionic Node Needed"
                whatsappLabel = "blocked"
            }
            is NodePreflightResult.Failed -> {
                session.appendLocalLine("\u001B[1;31m[ERROR]\u001B[0m ${check.reason}")
                runtimeStatusText = "Node Error"
            }
        }
    }

    private fun stopEngineAndSelf() {
        isUserStopped.set(true)
        isEngineActive.set(false)
        BotServiceController.setRunning(false)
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

    private fun startForegroundWithNotification(uptimeSeconds: Long) {
        val notification = buildNotification(uptimeSeconds)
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

    private fun buildNotification(uptimeSeconds: Long): Notification {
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
        val statusText = "$runtimeStatusText • WA: $whatsappLabel • Uptime $formattedUptime"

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
        tickerJob?.cancel()
        if (isUserStopped.get()) {
            releaseWakeLock()
        }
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
