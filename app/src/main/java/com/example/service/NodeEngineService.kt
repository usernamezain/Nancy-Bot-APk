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
import android.os.Process
import androidx.core.app.NotificationCompat
import com.example.MainActivity
import com.example.R
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Isolated `:node` Android process hosting libnode.so (`index.js`).
 * Native crashes (`SIGSEGV` / `SIGABRT`) inside V8/libnode only terminate `:node`
 * and never force-close the main BotEngine UI process.
 */
class NodeEngineService : Service() {

    companion object {
        const val ACTION_START_NODE = "com.example.action.START_NODE_PROCESS"
        const val ACTION_STOP_NODE = "com.example.action.STOP_NODE_PROCESS"
        const val EXTRA_PROJECT_DIR = "extra_project_dir"
        private const val CHANNEL_ID = "bot_engine_channel"
        private const val NOTIFICATION_ID = 3001

        fun start(context: Context, projectDir: File) {
            val statusFile = NodeBridge.nodeStatusFile(context)
            statusFile.parentFile?.mkdirs()
            statusFile.writeText("STARTING", Charsets.UTF_8)

            val intent = Intent(context, NodeEngineService::class.java).apply {
                action = ACTION_START_NODE
                putExtra(EXTRA_PROJECT_DIR, projectDir.absolutePath)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            val statusFile = NodeBridge.nodeStatusFile(context)
            runCatching { statusFile.writeText("STOPPED", Charsets.UTF_8) }
            val intent = Intent(context, NodeEngineService::class.java).apply {
                action = ACTION_STOP_NODE
            }
            runCatching { context.startService(intent) }
        }
    }

    private val running = AtomicBoolean(false)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        CrashLogger.installUncaughtExceptionHandler(applicationContext)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_NODE) {
            NodeBridge.appendNodeLogLine(applicationContext, "[NODE] Stop requested for :node PID=${Process.myPid()}")
            NodeBridge.nodeStatusFile(applicationContext).writeText("STOPPED", Charsets.UTF_8)
            NodeBridge.stopTracking()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            Process.killProcess(Process.myPid())
            return START_NOT_STICKY
        }

        ensureForeground()
        if (!running.compareAndSet(false, true)) {
            return START_NOT_STICKY
        }

        val dirPath = intent?.getStringExtra(EXTRA_PROJECT_DIR)
            ?: BotSetupManager.getBotDir(applicationContext).absolutePath
        val projectDir = File(dirPath)
        val entryScript = File(projectDir, "index.js")
        val statusFile = NodeBridge.nodeStatusFile(applicationContext)

        Thread({
            try {
                statusFile.writeText("RUNNING:${Process.myPid()}", Charsets.UTF_8)
                NodeBridge.appendNodeLogLine(
                    applicationContext,
                    "[NODE] Isolated :node process PID=${Process.myPid()} launching ${entryScript.absolutePath}"
                )
                val res = NodeBridge.runNodeSynchronously(
                    context = applicationContext,
                    projectDir = projectDir,
                    arguments = arrayOf("node", entryScript.absolutePath),
                    requireEntryScript = true
                )
                val exitCode = res.getOrDefault(-1)
                val err = res.exceptionOrNull()?.message
                val statusMsg = if (err != null) "EXITED:$exitCode:$err" else "EXITED:$exitCode"
                statusFile.writeText(statusMsg, Charsets.UTF_8)
                NodeBridge.appendNodeLogLine(applicationContext, "[NODE] Process exited ($statusMsg)")
            } catch (t: Throwable) {
                val msg = "${t::class.java.simpleName}: ${t.message ?: "Native runtime error"}"
                runCatching {
                    NodeBridge.appendNodeLogLine(applicationContext, "[NODE_CRASH] $msg")
                    statusFile.writeText("EXITED:-1:$msg", Charsets.UTF_8)
                }
            } finally {
                running.set(false)
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                Process.killProcess(Process.myPid())
            }
        }, "BotEngine-Isolated-Node").start()

        return START_NOT_STICKY
    }

    private fun ensureForeground() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_LOW
            )
            mgr.createNotificationChannel(ch)
        }
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            10,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("BotEngine Node Runtime")
            .setContentText("Running index.js in isolated :node process")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pi)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }
}
