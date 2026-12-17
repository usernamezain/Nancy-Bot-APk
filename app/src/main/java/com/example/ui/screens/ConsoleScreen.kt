package com.example.ui.screens

import android.graphics.Typeface
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.DeleteSweep
import androidx.compose.material.icons.filled.Keyboard
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.example.model.LogEntry
import com.example.service.BotServiceController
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
import com.termux.view.TerminalView

private data class QuickTerminalAction(
    val id: String,
    val label: String,
    val copyText: String
)

private val QUICK_ACTIONS = listOf(
    QuickTerminalAction(
        id = "clone",
        label = "Setup / Clone Nancy-Bot",
        copyText = "git clone https://github.com/usernamezain/Nancy-Bot ."
    ),
    QuickTerminalAction(
        id = "npm",
        label = "Install Packages",
        copyText = "npm install"
    ),
    QuickTerminalAction(
        id = "node",
        label = "Start Bot",
        copyText = "node index.js"
    )
)

private data class ExtraKeySpec(
    val id: String,
    val label: String,
    val payload: String? = null,
    val isCtrl: Boolean = false,
    val isAlt: Boolean = false
)

private val EXTRA_KEYS = listOf(
    ExtraKeySpec("esc", "ESC", "\u001B"),
    ExtraKeySpec("tab", "TAB", "\t"),
    ExtraKeySpec("ctrl", "CTRL", isCtrl = true),
    ExtraKeySpec("alt", "ALT", isAlt = true),
    ExtraKeySpec("up", "↑", "\u001B[A"),
    ExtraKeySpec("down", "↓", "\u001B[B"),
    ExtraKeySpec("left", "←", "\u001B[D"),
    ExtraKeySpec("right", "→", "\u001B[C"),
    ExtraKeySpec("pipe", "|", "|"),
    ExtraKeySpec("slash", "/", "/")
)

@Composable
fun ConsoleScreen(
    state: BotUiState,
    onRunCommand: (String) -> Unit,
    onQuickSetupClone: () -> Unit,
    onQuickInstallPackages: () -> Unit,
    onQuickStartBot: () -> Unit,
    onSendInterrupt: () -> Unit,
    onClearTerminal: () -> Unit,
    onRestartShell: () -> Unit,
    onCopyFeedback: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val clipboardManager = LocalClipboardManager.current
    var commandDraft by remember { mutableStateOf("") }
    var ctrlLatched by remember { mutableStateOf(false) }
    var altLatched by remember { mutableStateOf(false) }
    var showGplDialog by remember { mutableStateOf(false) }
    var terminalViewRef by remember { mutableStateOf<TerminalView?>(null) }

    val termState = state.terminalState
    val session = BotServiceController.terminalSession

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 14.dp, vertical = 12.dp)
    ) {
        var copiedAllLogs by remember { mutableStateOf(false) }
        ScreenHeader(
            title = "TERMINAL",
            subtitle = "${termState.shellPath} • ${if (termState.usingTermuxBootstrap) "TERMUX PTY" else "ANDROID SH"}",
            trailing = {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Surface(
                        onClick = {
                            val dump = buildTimestampedLogDump(state.logs, session.emulator.exportAllText())
                            clipboardManager.setText(AnnotatedString(dump))
                            copiedAllLogs = true
                            onCopyFeedback("Copied all timestamped logs")
                        },
                        shape = RoundedCornerShape(10.dp),
                        color = BotCard,
                        border = BorderStroke(
                            1.dp,
                            if (copiedAllLogs) BotLime else BotBorder
                        ),
                        modifier = Modifier
                            .height(48.dp)
                            .testTag("copy_all_logs_top_button")
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 10.dp)
                        ) {
                            Icon(
                                imageVector = if (copiedAllLogs) Icons.Filled.Check else Icons.Filled.ContentCopy,
                                contentDescription = "Copy All Logs",
                                tint = if (copiedAllLogs) BotLime else BotWhite,
                                modifier = Modifier.size(15.dp)
                            )
                            Spacer(modifier = Modifier.width(5.dp))
                            Text(
                                text = if (copiedAllLogs) "Copied!" else "Copy All Logs",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (copiedAllLogs) BotLime else BotWhite,
                                maxLines = 1
                            )
                        }
                    }
                    StatusPill(
                        label = when {
                            termState.isRunning && termState.usingTermuxBootstrap -> "PTY"
                            termState.isRunning -> "SH"
                            else -> "STOPPED"
                        },
                        active = termState.isRunning
                    )
                    IconButton(
                        onClick = { showGplDialog = true },
                        modifier = Modifier.testTag("terminal_gpl_info_button")
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Info,
                            contentDescription = "Terminal License & Info",
                            tint = BotTextSecondary,
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }
            }
        )

        // One-tap real action bar (Setup / Clone, Install Packages, Start Bot)
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            contentPadding = PaddingValues(vertical = 2.dp),
            modifier = Modifier
                .fillMaxWidth()
                .testTag("one_tap_command_bar")
        ) {
            items(QUICK_ACTIONS, key = { it.id }) { item ->
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = BotCard,
                    border = BorderStroke(
                        1.dp,
                        if (item.id == "node") BotLime.copy(alpha = 0.5f) else BotBorder
                    )
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.height(48.dp)
                    ) {
                        Surface(
                            onClick = {
                                when (item.id) {
                                    "clone" -> onQuickSetupClone()
                                    "npm" -> onQuickInstallPackages()
                                    "node" -> onQuickStartBot()
                                }
                            },
                            color = BotCard,
                            modifier = Modifier
                                .height(48.dp)
                                .testTag("run_cmd_${item.id}")
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(start = 10.dp, end = 6.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.PlayArrow,
                                    contentDescription = "Run ${item.label}",
                                    tint = BotLime,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(5.dp))
                                Text(
                                    text = item.label,
                                    fontFamily = JetBrainsMonoFontFamily,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = BotWhite,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                        IconButton(
                            onClick = {
                                clipboardManager.setText(AnnotatedString(item.copyText))
                                onCopyFeedback("Copied: ${item.copyText}")
                            },
                            modifier = Modifier.testTag("copy_cmd_${item.id}")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.ContentCopy,
                                contentDescription = "Copy ${item.copyText}",
                                tint = BotTextSecondary,
                                modifier = Modifier.size(15.dp)
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        // Utility toolbar (Keyboard, Ctrl+C, Copy Output, Clear, Restart Shell)
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                onClick = { terminalViewRef?.showSoftKeyboard() },
                shape = RoundedCornerShape(10.dp),
                color = BotCard,
                border = BorderStroke(1.dp, BotBorder),
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .testTag("terminal_keyboard_button")
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center
                ) {
                    Icon(
                        imageVector = Icons.Filled.Keyboard,
                        contentDescription = "Open Keyboard",
                        tint = BotLime,
                        modifier = Modifier.size(17.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Keyboard",
                        style = MaterialTheme.typography.labelMedium,
                        color = BotWhite
                    )
                }
            }

            Surface(
                onClick = onSendInterrupt,
                shape = RoundedCornerShape(10.dp),
                color = BotCard,
                border = BorderStroke(1.dp, LogErrorColor.copy(alpha = 0.5f)),
                modifier = Modifier
                    .height(48.dp)
                    .testTag("terminal_ctrl_c_button")
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier.padding(horizontal = 12.dp)
                ) {
                    Text(
                        text = "^C",
                        fontFamily = JetBrainsMonoFontFamily,
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                        color = LogErrorColor
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotCard,
                border = BorderStroke(1.dp, BotBorder)
            ) {
                IconButton(
                    onClick = {
                        val txt = session.emulator.exportAllText()
                        clipboardManager.setText(AnnotatedString(txt))
                        onCopyFeedback("Copied terminal output")
                    },
                    modifier = Modifier.testTag("copy_all_logs_button")
                ) {
                    Icon(
                        imageVector = Icons.Filled.ContentCopy,
                        contentDescription = "Copy terminal text",
                        tint = BotWhite,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotCard,
                border = BorderStroke(1.dp, BotBorder)
            ) {
                IconButton(
                    onClick = onClearTerminal,
                    modifier = Modifier.testTag("clear_logs_button")
                ) {
                    Icon(
                        imageVector = Icons.Filled.DeleteSweep,
                        contentDescription = "Clear terminal",
                        tint = BotWhite,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotCard,
                border = BorderStroke(1.dp, BotBorder)
            ) {
                IconButton(
                    onClick = onRestartShell,
                    modifier = Modifier.testTag("restart_shell_button")
                ) {
                    Icon(
                        imageVector = Icons.Filled.Refresh,
                        contentDescription = "Restart shell",
                        tint = BotLime,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        val autoSetup = state.autoSetupState
        if (autoSetup.isRunning || autoSetup.previewNotice != null || autoSetup.errorMessage != null) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotCardElevated,
                border = BorderStroke(
                    1.dp,
                    when {
                        autoSetup.errorMessage != null -> LogErrorColor.copy(alpha = 0.6f)
                        autoSetup.previewNotice != null -> LogWarnColor.copy(alpha = 0.6f)
                        else -> BotLime.copy(alpha = 0.5f)
                    }
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("console_auto_setup_progress")
            ) {
                Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                    if (autoSetup.isRunning || autoSetup.progress > 0f) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = autoSetup.stepLabel.ifBlank { "Auto Setup Pipeline" },
                                fontFamily = JetBrainsMonoFontFamily,
                                style = MaterialTheme.typography.labelSmall,
                                color = BotWhite,
                                modifier = Modifier.weight(1f),
                                maxLines = 1,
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
                        Spacer(modifier = Modifier.height(6.dp))
                        LinearProgressIndicator(
                            progress = { autoSetup.progress.coerceIn(0f, 1f) },
                            color = BotLime,
                            trackColor = BotBlack,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(5.dp)
                        )
                    }
                    autoSetup.previewNotice?.let { notice ->
                        Text(
                            text = notice,
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.labelSmall,
                            color = LogWarnColor
                        )
                    }
                    autoSetup.errorMessage?.let { err ->
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = err,
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.labelSmall,
                            color = LogErrorColor
                        )
                    }
                }
            }
            Spacer(modifier = Modifier.height(8.dp))
        }

        // Embedded Termux TerminalView (OLED pure black + lime green cursor)
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            shape = RoundedCornerShape(14.dp),
            color = BotBlack,
            border = BorderStroke(1.dp, BotBorder)
        ) {
            AndroidView(
                factory = { ctx ->
                    TerminalView(ctx).apply {
                        setBackgroundColor(android.graphics.Color.BLACK)
                        setCursorColor(0xFF7ED321.toInt())
                        setTypeface(Typeface.MONOSPACE)
                        setTextSizeSp(12.5f)
                        val pad = dpToPx(8f)
                        setPadding(pad, pad, pad, pad)
                        attachSession(session)
                        onModifiersConsumed = {
                            ctrlLatched = false
                            altLatched = false
                        }
                        terminalViewRef = this
                    }
                },
                update = { view ->
                    view.attachSession(session)
                    view.setModifierState(ctrlLatched, altLatched)
                    terminalViewRef = view
                },
                modifier = Modifier
                    .fillMaxSize()
                    .testTag("embedded_terminal_view")
            )
        }

        Spacer(modifier = Modifier.height(8.dp))

        // Extra Keys Row (ESC, TAB, CTRL, ALT, ↑, ↓, ←, →, |, /)
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier
                .fillMaxWidth()
                .testTag("terminal_extra_keys_row")
        ) {
            items(EXTRA_KEYS, key = { it.id }) { key ->
                val isLatched = (key.isCtrl && ctrlLatched) || (key.isAlt && altLatched)
                Surface(
                    onClick = {
                        when {
                            key.isCtrl -> {
                                ctrlLatched = !ctrlLatched
                                terminalViewRef?.setModifierState(ctrlLatched, altLatched)
                            }
                            key.isAlt -> {
                                altLatched = !altLatched
                                terminalViewRef?.setModifierState(ctrlLatched, altLatched)
                            }
                            key.payload != null -> {
                                val text = if (altLatched && key.payload.length == 1) {
                                    "\u001B${key.payload}"
                                } else {
                                    key.payload
                                }
                                session.write(text)
                                ctrlLatched = false
                                altLatched = false
                                terminalViewRef?.setModifierState(false, false)
                            }
                        }
                    },
                    shape = RoundedCornerShape(8.dp),
                    color = if (isLatched) BotLimeDim else BotCardElevated,
                    border = BorderStroke(1.dp, if (isLatched) BotLime else BotBorder),
                    modifier = Modifier
                        .height(48.dp)
                        .testTag("extra_key_${key.id}")
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier.padding(horizontal = 12.dp)
                    ) {
                        Text(
                            text = key.label,
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = if (isLatched) BotLime else BotWhite
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        // Direct command input bar
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = commandDraft,
                onValueChange = { commandDraft = it },
                placeholder = {
                    Text(
                        text = "Enter shell command (e.g. node index.js)...",
                        fontFamily = JetBrainsMonoFontFamily,
                        style = MaterialTheme.typography.bodySmall,
                        color = BotTextMuted
                    )
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(
                    onSend = {
                        if (commandDraft.isNotBlank()) {
                            onRunCommand(commandDraft)
                            commandDraft = ""
                        }
                    }
                ),
                shape = RoundedCornerShape(10.dp),
                textStyle = MaterialTheme.typography.bodyMedium.copy(
                    fontFamily = JetBrainsMonoFontFamily,
                    color = BotWhite
                ),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = BotLime,
                    unfocusedBorderColor = BotBorder,
                    focusedContainerColor = BotCard,
                    unfocusedContainerColor = BotCard,
                    cursorColor = BotLime
                ),
                modifier = Modifier
                    .weight(1f)
                    .testTag("terminal_command_input")
            )

            Surface(
                onClick = {
                    if (commandDraft.isNotBlank()) {
                        onRunCommand(commandDraft)
                        commandDraft = ""
                    } else {
                        session.write("\r")
                    }
                },
                shape = RoundedCornerShape(10.dp),
                color = BotLime,
                modifier = Modifier
                    .size(48.dp)
                    .testTag("terminal_send_command_button")
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.Send,
                        contentDescription = "Send command",
                        tint = BotBlack,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }
    }

    if (showGplDialog) {
        GplLicenseAttributionDialog(onDismiss = { showGplDialog = false })
    }
}

@Composable
fun GplLicenseAttributionDialog(onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = BotCard,
        titleContentColor = BotWhite,
        textContentColor = BotTextSecondary,
        title = {
            Text(
                text = "About & Open Source Licenses",
                style = MaterialTheme.typography.titleMedium,
                color = BotWhite
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "BotEngine embeds terminal emulator components inspired by Termux (termux-app: terminal-emulator & terminal-view), licensed under the GNU General Public License v3.0 (GPLv3).",
                    style = MaterialTheme.typography.bodySmall,
                    color = BotWhite
                )
                Text(
                    text = "• Termux App (GPLv3): https://github.com/termux/termux-app\n" +
                        "• Termux Packages Bootstrap: https://github.com/termux/termux-packages\n" +
                        "• Nancy-Bot: https://github.com/usernamezain/Nancy-Bot",
                    fontFamily = JetBrainsMonoFontFamily,
                    style = MaterialTheme.typography.labelSmall,
                    color = BotLime
                )
                Text(
                    text = "Real WhatsApp Multi-Device QR codes and pairing codes are generated exclusively by Baileys inside your terminal session.",
                    style = MaterialTheme.typography.bodySmall,
                    color = BotTextSecondary
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = onDismiss,
                modifier = Modifier.testTag("close_gpl_dialog_button")
            ) {
                Text("Close", color = BotLime)
            }
        }
    )
}

internal fun buildTimestampedLogDump(logs: List<LogEntry>, terminalOutput: String): String {
    return buildString {
        if (logs.isNotEmpty()) {
            appendLine("=== BOTENGINE TIMESTAMPED LOGS (${logs.size}) ===")
            logs.forEach { entry ->
                appendLine("[${entry.ts}] [${entry.level.label}/${entry.tag}] ${entry.msg}")
            }
        }
        val cleanTerm = terminalOutput.trimEnd()
        if (cleanTerm.isNotBlank()) {
            if (isNotEmpty()) appendLine()
            appendLine("=== LIVE TERMINAL OUTPUT ===")
            appendLine(cleanTerm)
        }
        if (isEmpty()) {
            append("No logs recorded yet.")
        }
    }.trimEnd()
}
