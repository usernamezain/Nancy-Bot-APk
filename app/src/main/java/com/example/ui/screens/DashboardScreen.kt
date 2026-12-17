package com.example.ui.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Article
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.LinkOff
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.Pin
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Storage
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.example.model.AppUpdateStatus
import com.example.model.ExecutionMode
import com.example.service.BotSetupManager
import com.example.service.LocalBotServer
import com.example.service.UpdateManager
import com.example.ui.components.BentoCard
import com.example.ui.components.BotSwitch
import com.example.ui.components.ScreenHeader
import com.example.ui.components.StatusPill
import com.example.ui.theme.BotBlack
import com.example.ui.theme.BotBorder
import com.example.ui.theme.BotCard
import com.example.ui.theme.BotCardElevated
import com.example.ui.theme.BotLime
import com.example.ui.theme.BotLimeDim
import com.example.ui.theme.BotTextMuted
import com.example.ui.theme.BotTextSecondary
import com.example.ui.theme.BotWhite
import com.example.ui.theme.JetBrainsMonoFontFamily
import com.example.ui.theme.LogErrorColor
import com.example.ui.theme.LogWarnColor
import com.example.viewmodel.BotUiState
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter

@Composable
fun DashboardScreen(
    state: BotUiState,
    onModeChange: (ExecutionMode) -> Unit,
    onAutoSetupAndStart: () -> Unit,
    onSetupBot: ((String) -> Unit) -> Unit,
    onDownloadBootstrap: () -> Unit,
    onToggleEngine: () -> Unit,
    onToggleTermuxBridge: () -> Unit,
    onRequestQr: () -> Unit,
    onRequestPairingCode: (String) -> Unit,
    onDisconnectWhatsApp: () -> Unit,
    onCopyText: (String, String) -> Unit,
    onProfileChange: (
        botName: String,
        prefix: String,
        ownerNumber: String,
        autoRead: Boolean,
        antiDelete: Boolean
    ) -> Unit,
    onSaveProfile: () -> Unit,
    onBatteryRefresh: () -> Unit,
    onOpenStorage: () -> Unit,
    onOpenEnvEditor: () -> Unit,
    onOpenConsole: () -> Unit,
    onDismissCrashLog: () -> Unit = {},
    onUpdateUrlChange: (String) -> Unit = {},
    onCheckUpdates: () -> Unit = {},
    onAutoUpdate: () -> Unit = {},
    onInstallDownloadedApk: () -> Unit = {},
    onRefreshInstallPermission: () -> Unit = {},
    onConsumeInstallPermissionPrompt: () -> Unit = {},
    onViewNodeLog: () -> Unit = {},
    onResetEngineState: () -> Unit = {},
    onDismissNodeLogDialog: () -> Unit = {},
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val clipboardManager = LocalClipboardManager.current
    val running = state.engineStatus.engineRunning
    val stats = state.storageStats
    var showAboutLicenses by remember { mutableStateOf(false) }
    var pendingAutoSetupPermission by remember { mutableStateOf(false) }

    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { _ ->
        if (pendingAutoSetupPermission) {
            pendingAutoSetupPermission = false
            onAutoSetupAndStart()
        } else {
            onToggleEngine()
        }
    }

    val batterySettingsLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) {
        onBatteryRefresh()
    }

    val unknownAppsSettingsLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) {
        onRefreshInstallPermission()
    }

    val openUnknownAppsSettings: () -> Unit = {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                unknownAppsSettingsLauncher.launch(UpdateManager.buildUnknownAppSourcesIntent(context))
            } catch (_: Exception) {
                try {
                    unknownAppsSettingsLauncher.launch(Intent(Settings.ACTION_SECURITY_SETTINGS))
                } catch (_: Exception) {
                }
            }
        } else {
            onRefreshInstallPermission()
        }
    }

    LaunchedEffect(state.pendingInstallPermissionPrompt) {
        if (state.pendingInstallPermissionPrompt) {
            onConsumeInstallPermissionPrompt()
            openUnknownAppsSettings()
        }
    }

    val handleEngineClick: () -> Unit = {
        pendingAutoSetupPermission = false
        if (!running && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                onToggleEngine()
            }
        } else {
            onToggleEngine()
        }
    }

    val handleAutoSetupClick: () -> Unit = {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                pendingAutoSetupPermission = true
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                onAutoSetupAndStart()
            }
        } else {
            onAutoSetupAndStart()
        }
    }

    val openBatteryExemption: () -> Unit = {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:${context.packageName}")
        }
        try {
            batterySettingsLauncher.launch(intent)
        } catch (_: Exception) {
            val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            try {
                batterySettingsLauncher.launch(fallback)
            } catch (_: Exception) {
            }
        }
    }

    val launchTermuxWithScript: (String) -> Unit = { script ->
        clipboardManager.setText(AnnotatedString(script))
        val launchIntent = context.packageManager.getLaunchIntentForPackage("com.termux")
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launchIntent)
            onCopyText(script, "Script copied & opening Termux...")
        } else {
            onCopyText(script, "Termux script copied to clipboard (install Termux to run)")
        }
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            ScreenHeader(
                title = "BOTENGINE",
                subtitle = "${state.config.profile.botName.uppercase()} • NANCY-BOT CONTROLLER",
                trailing = {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        StatusPill(
                            label = if (running) "ONLINE" else "IDLE",
                            active = running
                        )
                        IconButton(
                            onClick = { showAboutLicenses = true },
                            modifier = Modifier.testTag("dashboard_gpl_info_button")
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Info,
                                contentDescription = "About & GPLv3 Licenses",
                                tint = BotTextSecondary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }
            )
        }

        val crashLog = state.lastCrashLog
        if (!crashLog.isNullOrBlank()) {
            item {
                var copiedCrash by remember(crashLog) { mutableStateOf(false) }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = BotCardElevated,
                    border = BorderStroke(1.dp, LogErrorColor.copy(alpha = 0.65f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("crash_log_recovery_card")
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Warning,
                                    contentDescription = "Crash detected",
                                    tint = LogErrorColor,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(
                                    text = "PREVIOUS CRASH LOG SAVED",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = LogErrorColor,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = crashLog.lineSequence().take(5).joinToString("\n"),
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.bodySmall,
                            color = BotWhite,
                            maxLines = 5,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedButton(
                                onClick = {
                                    clipboardManager.setText(AnnotatedString(crashLog))
                                    copiedCrash = true
                                    onCopyText(crashLog, "Copied crash log")
                                },
                                modifier = Modifier
                                    .weight(1f)
                                    .height(48.dp)
                                    .testTag("copy_crash_log_button"),
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(
                                    1.dp,
                                    if (copiedCrash) BotLime.copy(alpha = 0.7f) else LogErrorColor.copy(alpha = 0.65f)
                                ),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = BotBlack,
                                    contentColor = if (copiedCrash) BotLime else LogErrorColor
                                )
                            ) {
                                Icon(
                                    imageVector = if (copiedCrash) Icons.Filled.Check else Icons.Filled.ContentCopy,
                                    contentDescription = "Copy Crash Log",
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = if (copiedCrash) "Copied!" else "Copy Crash Log",
                                    style = MaterialTheme.typography.labelLarge,
                                    maxLines = 1
                                )
                            }
                            OutlinedButton(
                                onClick = onDismissCrashLog,
                                modifier = Modifier
                                    .height(48.dp)
                                    .testTag("dismiss_crash_log_button"),
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, BotBorder),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = BotBlack,
                                    contentColor = BotTextSecondary
                                )
                            ) {
                                Text("Dismiss", style = MaterialTheme.typography.labelLarge)
                            }
                        }
                    }
                }
            }
        }

        // Dual-Mode Switcher + Live Storage Readout Badge
        item {
            BentoCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    ExecutionMode.entries.forEach { mode ->
                        val selected = state.executionMode == mode
                        Surface(
                            onClick = { onModeChange(mode) },
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                                .testTag("mode_toggle_${mode.name.lowercase()}"),
                            shape = RoundedCornerShape(10.dp),
                            color = if (selected) BotLimeDim else BotCardElevated,
                            border = BorderStroke(1.dp, if (selected) BotLime else BotBorder)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text(
                                    text = mode.label,
                                    style = MaterialTheme.typography.labelLarge,
                                    color = if (selected) BotLime else BotTextSecondary,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))

                Surface(
                    onClick = onOpenStorage,
                    shape = RoundedCornerShape(10.dp),
                    color = BotCardElevated,
                    border = BorderStroke(1.dp, BotBorder),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("dashboard_storage_review_button")
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Storage,
                                contentDescription = "Storage",
                                tint = if (stats.isBotSetup) BotLime else BotTextMuted,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = if (stats.isBotSetup) {
                                    "Bot Folder: ${BotSetupManager.formatBytes(stats.botFolderBytes)} / ${BotSetupManager.formatBytes(stats.availableStorageBytes)} Free"
                                } else {
                                    "Bot Folder: 0 B / ${BotSetupManager.formatBytes(stats.availableStorageBytes)} Free"
                                },
                                fontFamily = JetBrainsMonoFontFamily,
                                style = TextStyle(
                                    fontSize = 11.sp,
                                    fontFeatureSettings = "tnum"
                                ),
                                color = if (stats.isBotSetup) BotWhite else BotTextSecondary,
                                modifier = Modifier.testTag("storage_readout_badge")
                            )
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            if (stats.isBotSetup) {
                                Text(
                                    text = "${stats.pluginCount}p • ${stats.coreCount}c",
                                    fontFamily = JetBrainsMonoFontFamily,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = BotLime
                                )
                            }
                            Text(
                                text = "REVIEW >",
                                style = MaterialTheme.typography.labelSmall,
                                color = BotTextSecondary
                            )
                        }
                    }
                }
            }
        }

        // Engine Control Card (Setup Bot + Start/Stop Bot or Termux Bridge)
        item {
            if (state.executionMode == ExecutionMode.IN_APP) {
                BentoCard(highlighted = running) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = when {
                                    running -> "In-App Engine Active"
                                    stats.isBotSetup -> "Nancy-Bot Ready"
                                    else -> "Lazy Setup Required"
                                },
                                style = MaterialTheme.typography.titleLarge,
                                color = BotWhite
                            )
                            Spacer(modifier = Modifier.height(3.dp))
                            Text(
                                text = when {
                                    running -> "${state.engineStatus.runtimeMode} • WakeLock ${if (state.engineStatus.wakeLockActive) "Held" else "Idle"}"
                                    stats.isBotSetup -> "${stats.pluginCount} plugins, ${stats.coreCount} core, ${stats.helperCount} helpers in filesDir/nancy-bot"
                                    else -> "Zero auto-installs on launch. Tap Setup Bot to clone github.com/usernamezain/Nancy-Bot."
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = BotTextSecondary
                            )
                        }
                        Icon(
                            imageVector = Icons.Filled.Terminal,
                            contentDescription = "Runtime",
                            tint = if (running) BotLime else BotTextMuted,
                            modifier = Modifier.size(24.dp)
                        )
                    }

                    Spacer(modifier = Modifier.height(14.dp))

                    // Prominent One-Tap "Auto Setup & Start" Pipeline CTA
                    val autoSetup = state.autoSetupState
                    Button(
                        onClick = handleAutoSetupClick,
                        enabled = !autoSetup.isRunning,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(54.dp)
                            .testTag("auto_setup_and_start_button"),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = BotLime,
                            contentColor = BotBlack,
                            disabledContainerColor = BotLimeDim,
                            disabledContentColor = BotLime
                        )
                    ) {
                        if (autoSetup.isRunning) {
                            CircularProgressIndicator(
                                color = BotLime,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Text(
                                text = "Setting up (${autoSetup.currentStepIndex}/${autoSetup.totalSteps})...",
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Bold
                            )
                        } else {
                            Icon(Icons.Filled.Bolt, contentDescription = null, modifier = Modifier.size(20.dp))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = if (!autoSetup.circuitBreakerTripped && (autoSetup.canResume || autoSetup.errorMessage != null)) {
                                    "Resume / Retry Setup"
                                } else {
                                    "Auto Setup & Start"
                                },
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }

                    if (autoSetup.isRunning || autoSetup.previewNotice != null || autoSetup.errorMessage != null || autoSetup.circuitBreakerTripped) {
                        Spacer(modifier = Modifier.height(10.dp))
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = BotCardElevated,
                            border = BorderStroke(
                                1.dp,
                                when {
                                    autoSetup.circuitBreakerTripped || autoSetup.errorMessage != null -> LogErrorColor.copy(alpha = 0.7f)
                                    autoSetup.previewNotice != null -> LogWarnColor.copy(alpha = 0.6f)
                                    else -> BotLime.copy(alpha = 0.45f)
                                }
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("auto_setup_status_card")
                        ) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                if (autoSetup.circuitBreakerTripped) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .testTag("circuit_breaker_banner")
                                    ) {
                                        Icon(
                                            imageVector = Icons.Filled.Warning,
                                            contentDescription = "Crash Loop Guard Active",
                                            tint = LogErrorColor,
                                            modifier = Modifier.size(18.dp)
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text(
                                            text = "CRASH-LOOP GUARD STOPPED STEP 5/5 (${autoSetup.step5CrashCount}/2)",
                                            style = MaterialTheme.typography.labelLarge,
                                            color = LogErrorColor,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                    Spacer(modifier = Modifier.height(6.dp))
                                } else if (autoSetup.isRunning || autoSetup.progress > 0f) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = autoSetup.stepLabel.ifBlank { "Preparing pipeline..." },
                                            style = MaterialTheme.typography.bodySmall,
                                            color = BotWhite,
                                            modifier = Modifier.weight(1f),
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text(
                                            text = "${(autoSetup.progress * 100).toInt()}%",
                                            fontFamily = JetBrainsMonoFontFamily,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = BotLime
                                        )
                                    }
                                    Spacer(modifier = Modifier.height(8.dp))
                                    LinearProgressIndicator(
                                        progress = { autoSetup.progress.coerceIn(0f, 1f) },
                                        color = BotLime,
                                        trackColor = BotBlack,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(6.dp)
                                            .testTag("auto_setup_progress_bar")
                                    )
                                }
                                autoSetup.previewNotice?.let { notice ->
                                    Text(
                                        text = notice,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = LogWarnColor,
                                        modifier = Modifier.testTag("auto_setup_preview_notice")
                                    )
                                }
                                autoSetup.errorMessage?.let { err ->
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        text = err,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = LogErrorColor,
                                        modifier = Modifier.testTag("auto_setup_error_text")
                                    )
                                }
                                Spacer(modifier = Modifier.height(10.dp))
                                if (autoSetup.circuitBreakerTripped || autoSetup.errorMessage != null) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedButton(
                                            onClick = onViewNodeLog,
                                            modifier = Modifier
                                                .weight(1f)
                                                .height(48.dp)
                                                .testTag("view_node_log_button"),
                                            shape = RoundedCornerShape(10.dp),
                                            border = BorderStroke(1.dp, BotLime.copy(alpha = 0.65f)),
                                            colors = ButtonDefaults.outlinedButtonColors(
                                                containerColor = BotBlack,
                                                contentColor = BotLime
                                            )
                                        ) {
                                            Icon(
                                                imageVector = Icons.Filled.Article,
                                                contentDescription = "View Node Log",
                                                modifier = Modifier.size(16.dp)
                                            )
                                            Spacer(modifier = Modifier.width(6.dp))
                                            Text(
                                                text = "View Node Log",
                                                style = MaterialTheme.typography.labelLarge,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        OutlinedButton(
                                            onClick = onResetEngineState,
                                            modifier = Modifier
                                                .weight(1f)
                                                .height(48.dp)
                                                .testTag("reset_engine_state_button"),
                                            shape = RoundedCornerShape(10.dp),
                                            border = BorderStroke(1.dp, LogErrorColor.copy(alpha = 0.65f)),
                                            colors = ButtonDefaults.outlinedButtonColors(
                                                containerColor = BotBlack,
                                                contentColor = LogErrorColor
                                            )
                                        ) {
                                            Icon(
                                                imageVector = Icons.Filled.RestartAlt,
                                                contentDescription = "Reset Engine State",
                                                modifier = Modifier.size(16.dp)
                                            )
                                            Spacer(modifier = Modifier.width(6.dp))
                                            Text(
                                                text = "Reset Engine State",
                                                style = MaterialTheme.typography.labelLarge,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                    }
                                    Spacer(modifier = Modifier.height(8.dp))
                                }
                                var copiedError by remember(autoSetup.errorMessage, autoSetup.stepLabel) {
                                    mutableStateOf(false)
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    if (autoSetup.errorMessage != null) {
                                        OutlinedButton(
                                            onClick = {
                                                val payload = buildString {
                                                    appendLine("Step: ${autoSetup.stepLabel}")
                                                    appendLine("Progress: ${(autoSetup.progress * 100).toInt()}%")
                                                    appendLine("Step5CrashCount: ${autoSetup.step5CrashCount}")
                                                    append("Error: ${autoSetup.errorMessage}")
                                                }
                                                clipboardManager.setText(AnnotatedString(payload))
                                                copiedError = true
                                                onCopyText(payload, "Copied error details")
                                            },
                                            modifier = Modifier
                                                .weight(1f)
                                                .height(48.dp)
                                                .testTag("auto_setup_copy_error_button"),
                                            shape = RoundedCornerShape(10.dp),
                                            border = BorderStroke(
                                                1.dp,
                                                if (copiedError) BotLime.copy(alpha = 0.7f) else LogErrorColor.copy(alpha = 0.6f)
                                            ),
                                            colors = ButtonDefaults.outlinedButtonColors(
                                                containerColor = BotBlack,
                                                contentColor = if (copiedError) BotLime else LogErrorColor
                                            )
                                        ) {
                                            Icon(
                                                imageVector = if (copiedError) Icons.Filled.Check else Icons.Filled.ContentCopy,
                                                contentDescription = "Copy Error",
                                                modifier = Modifier.size(16.dp)
                                            )
                                            Spacer(modifier = Modifier.width(6.dp))
                                            Text(
                                                text = if (copiedError) "Copied!" else "Copy Error",
                                                style = MaterialTheme.typography.labelLarge,
                                                maxLines = 1
                                            )
                                        }
                                    }
                                    OutlinedButton(
                                        onClick = onOpenConsole,
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(48.dp)
                                            .testTag("auto_setup_open_console_button"),
                                        shape = RoundedCornerShape(10.dp),
                                        border = BorderStroke(1.dp, BotBorder),
                                        colors = ButtonDefaults.outlinedButtonColors(
                                            containerColor = BotBlack,
                                            contentColor = BotLime
                                        )
                                    ) {
                                        Icon(Icons.Filled.Terminal, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Text("Open Live Console", style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    // Primary Setup Bot button (visible until cloned/extracted)
                    if (!stats.isBotSetup) {
                        Button(
                            onClick = { onSetupBot(launchTermuxWithScript) },
                            enabled = !state.isSettingUpBot,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(52.dp)
                                .testTag("setup_bot_button"),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = BotLime,
                                contentColor = BotBlack,
                                disabledContainerColor = BotCardElevated,
                                disabledContentColor = BotTextMuted
                            )
                        ) {
                            if (state.isSettingUpBot) {
                                CircularProgressIndicator(
                                    color = BotLime,
                                    strokeWidth = 2.dp,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(10.dp))
                                Text("Cloning Nancy-Bot...", style = MaterialTheme.typography.labelLarge)
                            } else {
                                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Setup Bot", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
                            }
                        }
                        Spacer(modifier = Modifier.height(10.dp))
                    }

                    // Lazy Termux Bootstrap Installer (never auto-downloaded on launch)
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = BotCardElevated,
                        border = BorderStroke(
                            1.dp,
                            if (stats.isBootstrapInstalled) BotLime.copy(alpha = 0.45f) else BotBorder
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = if (stats.isBootstrapInstalled) {
                                        "TERMUX BOOTSTRAP READY"
                                    } else {
                                        "EMBEDDED TERMINAL BOOTSTRAP"
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (stats.isBootstrapInstalled) BotLime else BotTextSecondary,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "${stats.bootstrapArch} • ${BotSetupManager.formatBytes(stats.availableStorageBytes)} free",
                                    fontFamily = JetBrainsMonoFontFamily,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = BotTextMuted
                                )
                            }
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = if (stats.isBootstrapInstalled) {
                                    "Installed ${BotSetupManager.formatBytes(stats.bootstrapBytes)} in filesDir/usr/ (bash + chmod 755)."
                                } else {
                                    "Lazy download official termux-bootstrap (${stats.bootstrapArch}) into filesDir/usr/ with live StatFs progress in Terminal."
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = BotTextSecondary
                            )
                            Spacer(modifier = Modifier.height(10.dp))
                            OutlinedButton(
                                onClick = onDownloadBootstrap,
                                enabled = !state.isInstallingBootstrap,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(48.dp)
                                    .testTag("download_bootstrap_button"),
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(
                                    1.dp,
                                    if (stats.isBootstrapInstalled) BotBorder else BotLime.copy(alpha = 0.6f)
                                ),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = BotBlack,
                                    contentColor = if (stats.isBootstrapInstalled) BotWhite else BotLime,
                                    disabledContentColor = BotTextMuted
                                )
                            ) {
                                if (state.isInstallingBootstrap) {
                                    CircularProgressIndicator(
                                        color = BotLime,
                                        strokeWidth = 2.dp,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("Downloading Bootstrap...", style = MaterialTheme.typography.labelLarge)
                                } else {
                                    Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(
                                        text = if (stats.isBootstrapInstalled) {
                                            "Reinstall Terminal Bootstrap"
                                        } else {
                                            "Download Embedded Terminal Bootstrap"
                                        },
                                        style = MaterialTheme.typography.labelLarge
                                    )
                                }
                            }
                            state.bootstrapError?.let { err ->
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = err,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = LogErrorColor
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    // Start / Stop Bot toggle
                    Button(
                        onClick = handleEngineClick,
                        enabled = stats.isBotSetup && !state.isSettingUpBot,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp)
                            .testTag("engine_toggle_button"),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (running) BotCardElevated else if (stats.isBotSetup) BotLime else BotCardElevated,
                            contentColor = if (running) LogErrorColor else if (stats.isBotSetup) BotBlack else BotTextMuted,
                            disabledContainerColor = BotCardElevated,
                            disabledContentColor = BotTextMuted
                        ),
                        border = if (running) BorderStroke(1.dp, LogErrorColor.copy(alpha = 0.6f)) else BorderStroke(1.dp, BotBorder)
                    ) {
                        Icon(Icons.Filled.PowerSettingsNew, contentDescription = null, modifier = Modifier.size(20.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = if (running) "STOP BOT" else "START BOT",
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Bold
                        )
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    OutlinedButton(
                        onClick = openBatteryExemption,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("battery_optimization_button"),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(
                            1.dp,
                            if (state.isBatteryExempt) BotLime.copy(alpha = 0.45f) else BotBorder
                        ),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = BotCardElevated,
                            contentColor = if (state.isBatteryExempt) BotLime else BotWhite
                        )
                    ) {
                        Icon(
                            imageVector = if (state.isBatteryExempt) Icons.Filled.Check else Icons.Filled.BatteryChargingFull,
                            contentDescription = "Battery Optimization",
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = if (state.isBatteryExempt) "Battery: Unrestricted" else "Ignore Battery Optimizations",
                            style = MaterialTheme.typography.bodyMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            } else {
                // Termux Mode Card
                BentoCard(highlighted = state.termuxBridgeConnected && running) {
                    Text(
                        text = "Termux Execution Bridge",
                        style = MaterialTheme.typography.titleLarge,
                        color = BotWhite
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Run Nancy-Bot directly inside Termux and attach this UI to http://127.0.0.1:3000.",
                        style = MaterialTheme.typography.bodySmall,
                        color = BotTextSecondary
                    )

                    Spacer(modifier = Modifier.height(12.dp))

                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = BotBlack,
                        border = BorderStroke(1.dp, BotBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = state.termuxScript,
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.bodySmall,
                            color = BotLime,
                            modifier = Modifier.padding(12.dp)
                        )
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Button(
                            onClick = { onSetupBot(launchTermuxWithScript) },
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                                .testTag("termux_launch_button"),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = BotLime,
                                contentColor = BotBlack
                            )
                        ) {
                            Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Setup in Termux", style = MaterialTheme.typography.labelLarge)
                        }

                        OutlinedButton(
                            onClick = {
                                clipboardManager.setText(AnnotatedString(state.termuxScript))
                                onCopyText(state.termuxScript, "Termux script copied")
                            },
                            modifier = Modifier
                                .height(48.dp)
                                .testTag("copy_termux_script_button"),
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, BotBorder),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = BotWhite)
                        ) {
                            Icon(Icons.Filled.ContentCopy, contentDescription = "Copy script", modifier = Modifier.size(16.dp))
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    OutlinedButton(
                        onClick = onToggleTermuxBridge,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("termux_bridge_toggle"),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(
                            1.dp,
                            if (state.termuxBridgeConnected) LogErrorColor.copy(alpha = 0.6f) else BotBorder
                        ),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = BotCardElevated,
                            contentColor = if (state.termuxBridgeConnected) LogErrorColor else BotWhite
                        )
                    ) {
                        Text(
                            text = if (state.termuxBridgeConnected) "Disconnect Termux Bridge" else "Attach to Termux (:3000)",
                            style = MaterialTheme.typography.labelLarge
                        )
                    }
                }
            }
        }

        // 2x2 Bento Telemetry Grid
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    TelemetryBentoTile(
                        title = "ENGINE",
                        value = if (running) "ONLINE" else "OFFLINE",
                        subtitle = if (running) "START_STICKY • :3000" else state.executionMode.label,
                        icon = Icons.Filled.Bolt,
                        active = running,
                        accentColor = if (running) BotLime else BotTextMuted,
                        modifier = Modifier.weight(1f)
                    )
                    TelemetryBentoTile(
                        title = "WHATSAPP",
                        value = when (state.authStatus.state) {
                            "open" -> "OPEN"
                            "qr" -> "QR READY"
                            "pairing" -> "PAIRING"
                            "connecting" -> "CONNECTING"
                            else -> "OFFLINE"
                        },
                        subtitle = "Auth: ${state.authStatus.state}",
                        icon = Icons.Filled.QrCode2,
                        active = state.authStatus.state == "open",
                        accentColor = if (state.authStatus.state == "open") BotLime else LogWarnColor,
                        modifier = Modifier.weight(1f)
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    TelemetryBentoTile(
                        title = "UPTIME",
                        value = formatUptime(state.engineStatus.uptimeSeconds),
                        subtitle = if (running) "WakeLock active" else "Session idle",
                        icon = Icons.Filled.Schedule,
                        active = running,
                        accentColor = if (running) BotWhite else BotTextMuted,
                        modifier = Modifier.weight(1f)
                    )
                    TelemetryBentoTile(
                        title = "RAM USAGE",
                        value = if (running) "${state.engineStatus.ramMb} MB" else "0 MB",
                        subtitle = if (running) "Cap ${state.engineStatus.maxHeapMb} MB" else "0 B allocated",
                        icon = Icons.Filled.Memory,
                        active = running,
                        accentColor = if (running) BotWhite else BotTextMuted,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        // Link WhatsApp Bento Card
        item {
            LinkWhatsAppCard(
                state = state,
                onRequestQr = onRequestQr,
                onRequestPairingCode = onRequestPairingCode,
                onDisconnect = onDisconnectWhatsApp,
                onSwitchToTermux = { onModeChange(ExecutionMode.TERMUX) },
                onCopyCode = { code ->
                    clipboardManager.setText(AnnotatedString(code))
                    onCopyText(code, "Copied pairing code $code")
                }
            )
        }

        // Bot Profile Editor Bento Card
        item {
            val draft = state.profileDraft
            BentoCard(highlighted = state.profileDirty) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Filled.Settings,
                            contentDescription = null,
                            tint = BotLime,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "Bot Profile Editor",
                            style = MaterialTheme.typography.titleMedium,
                            color = BotWhite
                        )
                    }
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = if (state.profileDirty) BotLimeDim else BotCardElevated
                    ) {
                        Text(
                            text = if (state.profileDirty) "UNSAVED" else "config.json",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (state.profileDirty) BotLime else BotTextSecondary,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MonochromeTextField(
                        value = draft.botName,
                        onValueChange = {
                            onProfileChange(it, draft.prefix, draft.ownerNumber, draft.autoRead, draft.antiDelete)
                        },
                        label = "Bot Name",
                        placeholder = "Nancy-Bot",
                        modifier = Modifier
                            .weight(2f)
                            .testTag("bot_name_input")
                    )
                    MonochromeTextField(
                        value = draft.prefix,
                        onValueChange = {
                            onProfileChange(draft.botName, it.take(3), draft.ownerNumber, draft.autoRead, draft.antiDelete)
                        },
                        label = "Prefix",
                        placeholder = ".",
                        modifier = Modifier
                            .weight(1f)
                            .testTag("bot_prefix_input")
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                MonochromeTextField(
                    value = draft.ownerNumber,
                    onValueChange = {
                        onProfileChange(draft.botName, draft.prefix, it, draft.autoRead, draft.antiDelete)
                    },
                    label = "Owner Number",
                    placeholder = "923121492602",
                    keyboardType = KeyboardType.Phone,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("owner_number_input")
                )

                Spacer(modifier = Modifier.height(12.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Auto-Read Messages", style = MaterialTheme.typography.bodyLarge, color = BotWhite)
                        Text("Send read receipts automatically", style = MaterialTheme.typography.bodySmall, color = BotTextSecondary)
                    }
                    BotSwitch(
                        checked = draft.autoRead,
                        onCheckedChange = {
                            onProfileChange(draft.botName, draft.prefix, draft.ownerNumber, it, draft.antiDelete)
                        },
                        modifier = Modifier.testTag("auto_read_switch")
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Anti-Delete", style = MaterialTheme.typography.bodyLarge, color = BotWhite)
                        Text("Capture deleted messages locally", style = MaterialTheme.typography.bodySmall, color = BotTextSecondary)
                    }
                    BotSwitch(
                        checked = draft.antiDelete,
                        onCheckedChange = {
                            onProfileChange(draft.botName, draft.prefix, draft.ownerNumber, draft.autoRead, it)
                        },
                        modifier = Modifier.testTag("anti_delete_switch")
                    )
                }

                Spacer(modifier = Modifier.height(16.dp))

                Button(
                    onClick = onSaveProfile,
                    enabled = stats.isBotSetup,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("save_profile_button"),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (state.profileDirty) BotLime else BotWhite,
                        contentColor = BotBlack,
                        disabledContainerColor = BotCardElevated,
                        disabledContentColor = BotTextMuted
                    )
                ) {
                    Icon(Icons.Filled.Save, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Save Live to config.json", style = MaterialTheme.typography.labelLarge)
                }

                Spacer(modifier = Modifier.height(8.dp))

                OutlinedButton(
                    onClick = onOpenEnvEditor,
                    enabled = stats.isBotSetup,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, BotBorder),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = BotCardElevated,
                        contentColor = BotLime,
                        disabledContentColor = BotTextMuted
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("dashboard_open_env_editor")
                ) {
                    Icon(Icons.Filled.Terminal, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "Open Live .env Editor (${state.envSnapshot.entries.size} vars)",
                        style = MaterialTheme.typography.labelLarge
                    )
                }
            }
        }

        // Native In-App Auto Update Manager Card
        item {
            AppAutoUpdateCard(
                state = state,
                onUrlChange = onUpdateUrlChange,
                onCheckUpdates = onCheckUpdates,
                onAutoUpdate = onAutoUpdate,
                onInstallDownloadedApk = onInstallDownloadedApk,
                onOpenInstallPermissionSettings = openUnknownAppsSettings
            )
        }
    }

    if (showAboutLicenses) {
        GplLicenseAttributionDialog(onDismiss = { showAboutLicenses = false })
    }

    val nodeLogContent = state.nodeLogDialogContent
    if (nodeLogContent != null) {
        NodeOutputLogDialog(
            logContent = nodeLogContent,
            onCopy = {
                clipboardManager.setText(AnnotatedString(nodeLogContent))
                onCopyText(nodeLogContent, "Copied node_output.log")
            },
            onOpenConsole = {
                onDismissNodeLogDialog()
                onOpenConsole()
            },
            onDismiss = onDismissNodeLogDialog
        )
    }
}

@Composable
private fun NodeOutputLogDialog(
    logContent: String,
    onCopy: () -> Unit,
    onOpenConsole: () -> Unit,
    onDismiss: () -> Unit
) {
    val scrollState = rememberScrollState()
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = BotCard,
        titleContentColor = BotWhite,
        textContentColor = BotWhite,
        modifier = Modifier.testTag("node_output_log_dialog"),
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Filled.Article,
                    contentDescription = null,
                    tint = BotLime,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "node_output.log",
                    style = MaterialTheme.typography.titleMedium,
                    color = BotWhite
                )
            }
        },
        text = {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotBlack,
                border = BorderStroke(1.dp, BotBorder),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(280.dp)
            ) {
                Text(
                    text = logContent,
                    fontFamily = JetBrainsMonoFontFamily,
                    style = MaterialTheme.typography.bodySmall,
                    color = BotWhite,
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(scrollState)
                        .padding(10.dp)
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = onDismiss,
                modifier = Modifier
                    .height(48.dp)
                    .testTag("close_node_log_dialog_button")
            ) {
                Text("Close", color = BotLime)
            }
        },
        dismissButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(
                    onClick = onCopy,
                    modifier = Modifier
                        .height(48.dp)
                        .testTag("copy_node_log_dialog_button")
                ) {
                    Text("Copy Log", color = BotWhite)
                }
                TextButton(
                    onClick = onOpenConsole,
                    modifier = Modifier
                        .height(48.dp)
                        .testTag("node_log_open_console_button")
                ) {
                    Text("Console", color = BotTextSecondary)
                }
            }
        }
    )
}

@Composable
private fun AppAutoUpdateCard(
    state: BotUiState,
    onUrlChange: (String) -> Unit,
    onCheckUpdates: () -> Unit,
    onAutoUpdate: () -> Unit,
    onInstallDownloadedApk: () -> Unit,
    onOpenInstallPermissionSettings: () -> Unit
) {
    val upd = state.appUpdateState
    val isBusy = upd.status == AppUpdateStatus.CHECKING || upd.status == AppUpdateStatus.DOWNLOADING
    val hasDownloadedApk = !upd.downloadedApkPath.isNullOrBlank() &&
        (upd.status == AppUpdateStatus.DOWNLOADED || upd.status == AppUpdateStatus.AWAITING_PERMISSION)

    val pillLabel = when (upd.status) {
        AppUpdateStatus.CHECKING -> "CHECKING"
        AppUpdateStatus.UPDATE_AVAILABLE -> "UPDATE READY"
        AppUpdateStatus.DOWNLOADING -> "DOWNLOADING"
        AppUpdateStatus.DOWNLOADED -> "DOWNLOADED"
        AppUpdateStatus.AWAITING_PERMISSION -> "PERMISSION"
        AppUpdateStatus.INSTALLING -> "INSTALLING"
        AppUpdateStatus.UP_TO_DATE -> "UP TO DATE"
        AppUpdateStatus.ERROR -> "ERROR"
        AppUpdateStatus.IDLE -> "GITHUB APK"
    }
    val pillActive = upd.status == AppUpdateStatus.UPDATE_AVAILABLE ||
        upd.status == AppUpdateStatus.DOWNLOADED ||
        upd.status == AppUpdateStatus.INSTALLING ||
        upd.status == AppUpdateStatus.UP_TO_DATE

    BentoCard(highlighted = upd.updateAvailable || upd.status == AppUpdateStatus.DOWNLOADING) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(
                    imageVector = Icons.Filled.Download,
                    contentDescription = "Auto Update Manager",
                    tint = BotLime,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "App Auto-Update",
                    style = MaterialTheme.typography.titleMedium,
                    color = BotWhite
                )
            }
            StatusPill(label = pillLabel, active = pillActive)
        }

        Spacer(modifier = Modifier.height(8.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "Installed: v${upd.installedVersionName} (code ${upd.installedVersionCode})",
                fontFamily = JetBrainsMonoFontFamily,
                style = MaterialTheme.typography.bodySmall,
                color = BotTextSecondary,
                modifier = Modifier.testTag("installed_app_version_text")
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Text(
                    text = if (upd.canInstallPackages) "Unknown Apps: Allowed" else "Install Perm: Needed",
                    fontFamily = JetBrainsMonoFontFamily,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (upd.canInstallPackages) BotLime else LogWarnColor
                )
            }
        }

        if (upd.updateAvailable && !upd.remoteTag.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(10.dp))
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotLimeDim,
                border = BorderStroke(1.dp, BotLime.copy(alpha = 0.7f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("new_version_available_banner")
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "NEW VERSION AVAILABLE • ${upd.remoteTag}",
                            style = MaterialTheme.typography.labelLarge,
                            color = BotLime,
                            fontWeight = FontWeight.Bold
                        )
                        if (upd.remoteApkSizeBytes > 0L) {
                            Text(
                                text = BotSetupManager.formatBytes(upd.remoteApkSizeBytes),
                                fontFamily = JetBrainsMonoFontFamily,
                                style = MaterialTheme.typography.labelSmall,
                                color = BotWhite
                            )
                        }
                    }
                    if (!upd.releaseNotes.isNullOrBlank()) {
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = upd.releaseNotes,
                            style = MaterialTheme.typography.bodySmall,
                            color = BotWhite,
                            maxLines = 4,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.testTag("update_release_notes_text")
                        )
                    }
                }
            }
        } else if (upd.status == AppUpdateStatus.UP_TO_DATE && !upd.remoteTag.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Up to date with GitHub release ${upd.remoteTag}.",
                style = MaterialTheme.typography.bodySmall,
                color = BotLime
            )
        }

        Spacer(modifier = Modifier.height(12.dp))

        MonochromeTextField(
            value = upd.downloadUrlInput,
            onValueChange = onUrlChange,
            label = "GitHub Release APK URL",
            placeholder = UpdateManager.DEFAULT_APK_DOWNLOAD_URL,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("update_apk_url_input")
        )

        if (upd.status == AppUpdateStatus.DOWNLOADING ||
            upd.status == AppUpdateStatus.DOWNLOADED ||
            upd.status == AppUpdateStatus.AWAITING_PERMISSION ||
            upd.status == AppUpdateStatus.INSTALLING
        ) {
            Spacer(modifier = Modifier.height(12.dp))
            val pct = (upd.downloadProgress * 100f).toInt().coerceIn(0, 100)
            val downloadedMb = upd.bytesDownloaded / (1024.0 * 1024.0)
            val totalMb = upd.totalBytes / (1024.0 * 1024.0)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = when (upd.status) {
                        AppUpdateStatus.DOWNLOADING -> "Downloading APK..."
                        AppUpdateStatus.AWAITING_PERMISSION -> "Waiting for Unknown Apps permission"
                        AppUpdateStatus.INSTALLING -> "Installing via Android Package Installer..."
                        else -> "APK Ready"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = BotWhite
                )
                Text(
                    text = if (upd.totalBytes > 0L) {
                        String.format("%d%% • %.1f / %.1f MB", pct, downloadedMb, totalMb)
                    } else {
                        String.format("%.1f MB", downloadedMb)
                    },
                    fontFamily = JetBrainsMonoFontFamily,
                    style = TextStyle(fontSize = 11.sp, fontFeatureSettings = "tnum"),
                    color = BotLime,
                    modifier = Modifier.testTag("update_download_metrics_text")
                )
            }
            Spacer(modifier = Modifier.height(6.dp))
            LinearProgressIndicator(
                progress = { upd.downloadProgress.coerceIn(0f, 1f) },
                color = BotLime,
                trackColor = BotBlack,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(6.dp)
                    .testTag("update_download_progress_bar")
            )
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !upd.canInstallPackages) {
            Spacer(modifier = Modifier.height(10.dp))
            OutlinedButton(
                onClick = onOpenInstallPermissionSettings,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("grant_install_permission_button"),
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, LogWarnColor.copy(alpha = 0.7f)),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = BotCardElevated,
                    contentColor = LogWarnColor
                )
            ) {
                Icon(Icons.Filled.Warning, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("Allow 'Install Unknown Apps' in Settings", style = MaterialTheme.typography.labelLarge)
            }
        }

        upd.errorMessage?.let { err ->
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = err,
                style = MaterialTheme.typography.bodySmall,
                color = LogErrorColor,
                modifier = Modifier.testTag("update_error_text")
            )
        }

        Spacer(modifier = Modifier.height(12.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = onCheckUpdates,
                enabled = !isBusy,
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .testTag("check_updates_button"),
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, BotBorder),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = BotCardElevated,
                    contentColor = BotWhite,
                    disabledContentColor = BotTextMuted
                )
            ) {
                if (upd.status == AppUpdateStatus.CHECKING) {
                    CircularProgressIndicator(
                        color = BotLime,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Checking...", style = MaterialTheme.typography.labelLarge, maxLines = 1)
                } else {
                    Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Check Updates", style = MaterialTheme.typography.labelLarge, maxLines = 1)
                }
            }

            Button(
                onClick = {
                    if (hasDownloadedApk) {
                        onInstallDownloadedApk()
                    } else {
                        onAutoUpdate()
                    }
                },
                enabled = !isBusy,
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .testTag("auto_update_button"),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = BotLime,
                    contentColor = BotBlack,
                    disabledContainerColor = BotLimeDim,
                    disabledContentColor = BotLime
                )
            ) {
                if (upd.status == AppUpdateStatus.DOWNLOADING) {
                    CircularProgressIndicator(
                        color = BotLime,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "${(upd.downloadProgress * 100f).toInt()}%",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold
                    )
                } else {
                    Icon(Icons.Filled.Bolt, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = if (hasDownloadedApk) "Install APK" else "Auto Update",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1
                    )
                }
            }
        }
    }
}

@Composable
private fun LinkWhatsAppCard(
    state: BotUiState,
    onRequestQr: () -> Unit,
    onRequestPairingCode: (String) -> Unit,
    onDisconnect: () -> Unit,
    onSwitchToTermux: () -> Unit,
    onCopyCode: (String) -> Unit
) {
    var selectedMode by remember { mutableIntStateOf(0) }
    var phoneInput by remember(state.config.profile.ownerNumber) {
        mutableStateOf(state.config.profile.ownerNumber)
    }
    val auth = state.authStatus
    val isInAppMissingBinary = state.executionMode == ExecutionMode.IN_APP &&
        !state.isNativeNodeAvailable &&
        !state.engineStatus.nativeNodeLoaded
    val isTermuxMode = state.executionMode == ExecutionMode.TERMUX
    val canRequestAuth = !state.isRequestingAuth && !isInAppMissingBinary

    BentoCard(highlighted = auth.state == "open" || auth.state == "pairing" || auth.state == "qr") {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Link, contentDescription = null, tint = BotLime, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("Link WhatsApp", style = MaterialTheme.typography.titleMedium, color = BotWhite)
            }
            StatusPill(label = auth.state.uppercase(), active = auth.state == "open")
        }

        Spacer(modifier = Modifier.height(12.dp))

        if (isTermuxMode) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotCardElevated,
                border = BorderStroke(
                    1.dp,
                    if (state.termuxBridgeConnected && state.engineStatus.engineRunning) {
                        BotLime.copy(alpha = 0.45f)
                    } else {
                        BotBorder
                    }
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("termux_auth_bridge_banner")
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "TERMUX BAILEYS BRIDGE",
                            style = MaterialTheme.typography.labelSmall,
                            color = BotLime,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = state.bridgeUrl,
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.labelSmall,
                            color = BotWhite
                        )
                    }
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = if (state.termuxBridgeConnected && state.engineStatus.engineRunning) {
                            "Attached to live Termux Baileys process. Real pairing codes and QR updates sync here automatically."
                        } else {
                            "Run 'node index.js' inside Termux, then tap 'Attach to Termux (:3000)' so real Baileys QR/pairing codes appear here."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = BotTextSecondary
                    )
                }
            }
            Spacer(modifier = Modifier.height(12.dp))
        } else if (isInAppMissingBinary && auth.state != "open") {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotCardElevated,
                border = BorderStroke(1.dp, LogWarnColor.copy(alpha = 0.7f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("missing_libnode_warning_banner")
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Filled.Warning,
                            contentDescription = "Warning",
                            tint = LogWarnColor,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "[WARN]",
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.labelSmall,
                            color = LogWarnColor,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "Embedded Node.js binary (libnode.so) missing — switch to Termux Mode to link with real Baileys",
                        style = MaterialTheme.typography.bodySmall,
                        color = BotWhite
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    OutlinedButton(
                        onClick = onSwitchToTermux,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("switch_to_termux_button"),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, BotLime.copy(alpha = 0.6f)),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = BotBlack,
                            contentColor = BotLime
                        )
                    ) {
                        Text("Switch to Termux Mode", style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
            Spacer(modifier = Modifier.height(12.dp))
        }

        if (auth.state == "open") {
            Text(
                text = "Nancy-Bot is linked to WhatsApp Multi-Device.",
                style = MaterialTheme.typography.bodyMedium,
                color = BotLime
            )
            Spacer(modifier = Modifier.height(12.dp))
            OutlinedButton(
                onClick = onDisconnect,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("disconnect_whatsapp_button"),
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, LogErrorColor.copy(alpha = 0.5f)),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = LogErrorColor)
            ) {
                Icon(Icons.Filled.LinkOff, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("Disconnect Session", style = MaterialTheme.typography.labelLarge)
            }
            return@BentoCard
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            AuthModeTab(
                label = "Pairing Code",
                icon = Icons.Filled.Pin,
                selected = selectedMode == 0,
                onClick = { selectedMode = 0 },
                modifier = Modifier
                    .weight(1f)
                    .testTag("auth_mode_pairing")
            )
            AuthModeTab(
                label = "QR Code",
                icon = Icons.Filled.QrCode2,
                selected = selectedMode == 1,
                onClick = { selectedMode = 1 },
                modifier = Modifier
                    .weight(1f)
                    .testTag("auth_mode_qr")
            )
        }

        Spacer(modifier = Modifier.height(12.dp))

        if (selectedMode == 0) {
            MonochromeTextField(
                value = phoneInput,
                onValueChange = { phoneInput = it },
                label = "WhatsApp Number",
                placeholder = "923121492602",
                keyboardType = KeyboardType.Phone,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("pairing_phone_input")
            )

            Spacer(modifier = Modifier.height(10.dp))

            Button(
                onClick = { onRequestPairingCode(phoneInput) },
                enabled = canRequestAuth,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("get_pairing_code_button"),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = BotLime,
                    contentColor = BotBlack,
                    disabledContainerColor = BotCardElevated,
                    disabledContentColor = BotTextMuted
                )
            ) {
                if (state.isRequestingAuth) {
                    CircularProgressIndicator(color = BotLime, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                } else {
                    Text("Get Pairing Code", style = MaterialTheme.typography.labelLarge)
                }
            }

            if (auth.pairingCode.isNotBlank()) {
                Spacer(modifier = Modifier.height(12.dp))
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = BotCardElevated,
                    border = BorderStroke(1.dp, BotLime.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("8-CHAR PAIRING CODE", style = MaterialTheme.typography.labelSmall, color = BotTextSecondary)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = auth.pairingCode,
                                fontFamily = JetBrainsMonoFontFamily,
                                fontSize = 24.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 2.sp,
                                color = BotLime,
                                modifier = Modifier.testTag("pairing_code_value")
                            )
                        }
                        IconButton(
                            onClick = { onCopyCode(auth.pairingCode) },
                            modifier = Modifier.testTag("copy_pairing_code_button")
                        ) {
                            Icon(Icons.Filled.ContentCopy, contentDescription = "Copy pairing code", tint = BotWhite, modifier = Modifier.size(20.dp))
                        }
                    }
                }
            }
        } else {
            val qrBitmap = remember(auth.qr) {
                if (auth.qr.isNotBlank()) generateQrBitmap(auth.qr, 512) else null
            }

            if (qrBitmap != null) {
                Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Surface(shape = RoundedCornerShape(12.dp), color = BotWhite) {
                        Image(
                            bitmap = qrBitmap.asImageBitmap(),
                            contentDescription = "WhatsApp Multi-Device QR Code",
                            modifier = Modifier
                                .padding(12.dp)
                                .size(196.dp)
                                .testTag("whatsapp_qr_image")
                        )
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = "WhatsApp > Linked Devices > Link a Device",
                    style = MaterialTheme.typography.bodySmall,
                    color = BotTextSecondary
                )
            } else {
                Text(
                    text = when {
                        isInAppMissingBinary -> LocalBotServer.BAILEYS_INACTIVE_ERROR
                        state.engineStatus.engineRunning -> "Waiting for real Baileys QR event or tap Refresh QR Code."
                        isTermuxMode -> "Start 'node index.js' in Termux and attach bridge to stream real Baileys QR."
                        else -> "Start Bot first to connect Baileys."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = BotTextSecondary
                )
            }

            Spacer(modifier = Modifier.height(10.dp))

            OutlinedButton(
                onClick = onRequestQr,
                enabled = canRequestAuth,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("refresh_qr_button"),
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, BotBorder),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = BotCardElevated,
                    contentColor = BotWhite,
                    disabledContentColor = BotTextMuted
                )
            ) {
                Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(if (qrBitmap != null) "Refresh QR Code" else "Check Baileys QR", style = MaterialTheme.typography.labelLarge)
            }
        }

        val displayError = state.authError?.takeIf { it.isNotBlank() }
            ?: auth.error.takeIf { it.isNotBlank() && !(isInAppMissingBinary && it == LocalBotServer.BAILEYS_INACTIVE_ERROR) }
        displayError?.let { err ->
            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = err,
                style = MaterialTheme.typography.bodySmall,
                color = LogErrorColor,
                modifier = Modifier.testTag("whatsapp_auth_error")
            )
        }
    }
}

@Composable
private fun AuthModeTab(
    label: String,
    icon: ImageVector,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        onClick = onClick,
        modifier = modifier.height(48.dp),
        shape = RoundedCornerShape(10.dp),
        color = if (selected) BotLimeDim else BotCardElevated,
        border = BorderStroke(1.dp, if (selected) BotLime else BotBorder)
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 10.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(icon, contentDescription = null, tint = if (selected) BotLime else BotTextSecondary, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text(label, style = MaterialTheme.typography.labelLarge, color = if (selected) BotLime else BotTextSecondary, maxLines = 1)
        }
    }
}

@Composable
private fun TelemetryBentoTile(
    title: String,
    value: String,
    subtitle: String,
    icon: ImageVector,
    active: Boolean,
    accentColor: Color,
    modifier: Modifier = Modifier
) {
    BentoCard(
        modifier = modifier,
        highlighted = active && accentColor == BotLime
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(title, style = MaterialTheme.typography.labelMedium, color = BotTextSecondary)
            Icon(icon, contentDescription = title, tint = accentColor, modifier = Modifier.size(16.dp))
        }
        Spacer(modifier = Modifier.height(8.dp))
        Text(
            text = value,
            style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum"),
            color = accentColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Spacer(modifier = Modifier.height(2.dp))
        Text(
            text = subtitle,
            style = MaterialTheme.typography.bodySmall,
            color = BotTextMuted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun MonochromeTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    placeholder: String,
    modifier: Modifier = Modifier,
    keyboardType: KeyboardType = KeyboardType.Text
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label, style = MaterialTheme.typography.bodySmall) },
        placeholder = { Text(placeholder, color = BotTextMuted) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        modifier = modifier,
        shape = RoundedCornerShape(10.dp),
        textStyle = MaterialTheme.typography.bodyLarge.copy(color = BotWhite),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = BotLime,
            unfocusedBorderColor = BotBorder,
            focusedLabelColor = BotLime,
            unfocusedLabelColor = BotTextSecondary,
            cursorColor = BotLime,
            focusedContainerColor = BotCardElevated,
            unfocusedContainerColor = BotCardElevated
        )
    )
}

private fun generateQrBitmap(content: String, sizePx: Int): Bitmap? {
    return runCatching {
        val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx)
        val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.RGB_565)
        for (x in 0 until sizePx) {
            for (y in 0 until sizePx) {
                bmp.setPixel(x, y, if (matrix[x, y]) AndroidColor.BLACK else AndroidColor.WHITE)
            }
        }
        bmp
    }.getOrNull()
}

private fun formatUptime(totalSeconds: Long): String {
    val hrs = totalSeconds / 3600
    val mins = (totalSeconds % 3600) / 60
    val secs = totalSeconds % 60
    return String.format("%02d:%02d:%02d", hrs, mins, secs)
}
