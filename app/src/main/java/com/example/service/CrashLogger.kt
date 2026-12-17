package com.example.service

import android.content.Context
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

object CrashLogger {
    private const val PREFS_NAME = "bot_engine_prefs"
    private const val KEY_SETUP_IN_PROGRESS = "setup_in_progress"
    private const val KEY_LAST_COMPLETED_STEP = "last_completed_step"
    private const val KEY_LAST_SETUP_ERROR = "last_setup_error"

    private val installed = AtomicBoolean(false)
    private val timestampFormat = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)

    fun logsDir(context: Context): File = File(context.filesDir, "logs").apply { mkdirs() }

    fun lastCrashFile(context: Context): File = File(logsDir(context), "last_crash.txt")

    fun setupCrashFile(context: Context): File = File(logsDir(context), "setup_crash.log")

    fun installUncaughtExceptionHandler(context: Context) {
        if (!installed.compareAndSet(false, true)) return
        val appContext = context.applicationContext
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            runCatching {
                writeCrashReport(
                    file = lastCrashFile(appContext),
                    header = "Uncaught Exception on thread '${thread.name}'",
                    throwable = throwable
                )
                val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                if (prefs.getBoolean(KEY_SETUP_IN_PROGRESS, false)) {
                    val step = prefs.getInt(KEY_LAST_COMPLETED_STEP, 0) + 1
                    writeCrashReport(
                        file = setupCrashFile(appContext),
                        header = "Setup Interrupted at Step $step/5 on thread '${thread.name}'",
                        throwable = throwable,
                        append = true
                    )
                    prefs.edit()
                        .putString(
                            KEY_LAST_SETUP_ERROR,
                            "Step $step/5 crashed: ${throwable::class.java.simpleName}: ${throwable.message ?: "Fatal error"}"
                        )
                        .apply()
                }
            }
            previous?.uncaughtException(thread, throwable)
        }
    }

    fun recordSetupCrash(
        context: Context,
        stepIndex: Int,
        stepName: String,
        throwable: Throwable
    ) {
        if (throwable is kotlin.coroutines.cancellation.CancellationException) return
        runCatching {
            writeCrashReport(
                file = setupCrashFile(context),
                header = "Step $stepIndex/5 ($stepName) failed",
                throwable = throwable,
                append = true
            )
            writeCrashReport(
                file = lastCrashFile(context),
                header = "Setup Step $stepIndex/5 ($stepName) Error",
                throwable = throwable,
                append = false
            )
        }
    }

    fun readLastCrashLog(context: Context): String? {
        val file = lastCrashFile(context)
        if (!file.exists() || !file.isFile) return null
        return runCatching {
            file.readText(Charsets.UTF_8).trim().takeIf { it.isNotEmpty() }
        }.getOrNull()
    }

    fun clearLastCrashLog(context: Context) {
        runCatching {
            val file = lastCrashFile(context)
            if (file.exists()) file.delete()
        }
    }

    fun readSetupCrashLog(context: Context): String? {
        val file = setupCrashFile(context)
        if (!file.exists() || !file.isFile) return null
        return runCatching {
            file.readText(Charsets.UTF_8).trim().takeIf { it.isNotEmpty() }
        }.getOrNull()
    }

    internal fun formatCrashReport(header: String, throwable: Throwable): String {
        val ts = synchronized(timestampFormat) { timestampFormat.format(Date()) }
        return buildString {
            appendLine("=== BOTENGINE CRASH REPORT [$ts] ===")
            appendLine(header)
            appendLine("Exception: ${throwable::class.java.name}: ${throwable.message ?: "(no message)"}")
            appendLine("Stack Trace:")
            append(throwable.stackTraceToString())
        }.trimEnd()
    }

    private fun writeCrashReport(
        file: File,
        header: String,
        throwable: Throwable,
        append: Boolean = false
    ) {
        file.parentFile?.mkdirs()
        val formatted = formatCrashReport(header, throwable)
        if (append && file.exists()) {
            val existing = runCatching { file.readText(Charsets.UTF_8) }.getOrDefault("")
            val combined = if (existing.length > 32_768) {
                existing.takeLast(16_384) + "\n\n" + formatted
            } else {
                existing + "\n\n" + formatted
            }
            file.writeText(combined.trimStart() + "\n", Charsets.UTF_8)
        } else {
            file.writeText(formatted + "\n", Charsets.UTF_8)
        }
    }
}
