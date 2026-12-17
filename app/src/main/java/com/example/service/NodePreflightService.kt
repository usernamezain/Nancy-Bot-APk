package com.example.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.Process
import androidx.core.app.NotificationCompat
import com.example.R
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Runs a 1-second diagnostic `node -e "console.log('NODE_OK', process.version)"` smoke test
 * in its own isolated `:node_diag` process so V8 initialization never collides with `:node`
 * and native crashes cannot force-close the main UI process.
 */
class NodePreflightService : Service() {

    companion object {
        const val ACTION_RUN_PREFLIGHT = "com.example.action.RUN_NODE_PREFLIGHT"
        const val EXTRA_PROJECT_DIR = "extra_project_dir"
        private const val CHANNEL_ID = "bot_engine_channel"
        private const val NOTIFICATION_ID = 3002

        fun startPreflight(context: Context, projectDir: File) {
            val statusFile = NodeBridge.nodePreflightFile(context)
            statusFile.parentFile?.mkdirs()
            statusFile.writeText("RUNNING", Charsets.UTF_8)

            val intent = Intent(context, NodePreflightService::class.java).apply {
                action = ACTION_RUN_PREFLIGHT
                putExtra(EXTRA_PROJECT_DIR, projectDir.absolutePath)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }

    private val started = AtomicBoolean(false)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureForeground()
        if (!started.compareAndSet(false, true)) {
            return START_NOT_STICKY
        }

        val dirPath = intent?.getStringExtra(EXTRA_PROJECT_DIR)
            ?: BotSetupManager.getBotDir(applicationContext).absolutePath
        val projectDir = File(dirPath)

        Thread({
            val statusFile = NodeBridge.nodePreflightFile(applicationContext)
            try {
                NodeBridge.appendNodeLogLine(
                    applicationContext,
                    "[PREFLIGHT] PID=${Process.myPid()} running node -e smoke test..."
                )
                val res = NodeBridge.runNodeSynchronously(
                    context = applicationContext,
                    projectDir = projectDir,
                    arguments = arrayOf("node", "-e", "console.log('NODE_OK', process.version)"),
                    requireEntryScript = false
                )
                res.onSuccess { code ->
                    if (code == 0) {
                        statusFile.writeText("OK", Charsets.UTF_8)
                    } else {
                        statusFile.writeText("FAILED:exit=$code", Charsets.UTF_8)
                    }
                }.onFailure { err ->
                    statusFile.writeText(
                        "FAILED:${err::class.java.simpleName}: ${err.message ?: "preflight error"}",
                        Charsets.UTF_8
                    )
                }
            } catch (t: Throwable) {
                runCatching {
                    NodeBridge.appendNodeLogLine(
                        applicationContext,
                        "[PREFLIGHT_ERROR] ${t::class.java.simpleName}: ${t.message}"
                    )
                    statusFile.writeText("FAILED:${t::class.java.simpleName}: ${t.message}", Charsets.UTF_8)
                }
            } finally {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                Process.killProcess(Process.myPid())
            }
        }, "BotEngine-Node-Preflight").start()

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
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("BotEngine Diagnostic")
            .setContentText("Checking libnode.so runtime...")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }
}
