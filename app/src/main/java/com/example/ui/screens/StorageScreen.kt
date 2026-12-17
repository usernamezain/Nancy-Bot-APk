package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CleaningServices
import androidx.compose.material.icons.filled.DeleteSweep
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.service.BotSetupManager
import com.example.ui.components.BentoCard
import com.example.ui.theme.BotBorder
import com.example.ui.theme.BotBorderSubtle
import com.example.ui.theme.BotCard
import com.example.ui.theme.BotCardElevated
import com.example.ui.theme.BotLime
import com.example.ui.theme.BotTextMuted
import com.example.ui.theme.BotTextSecondary
import com.example.ui.theme.BotWhite
import com.example.ui.theme.JetBrainsMonoFontFamily
import com.example.ui.theme.LogErrorColor
import com.example.ui.theme.LogWarnColor
import com.example.viewmodel.BotUiState

private data class PurgeConfirmation(
    val target: String,
    val title: String,
    val bytesToFree: Long,
    val description: String
)

@Composable
fun StorageScreen(
    state: BotUiState,
    onBack: () -> Unit,
    onRefresh: () -> Unit,
    onPurgeTarget: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    BackHandler(onBack = onBack)
    var pendingPurge by remember { mutableStateOf<PurgeConfirmation?>(null) }
    val bd = state.storageBreakdown

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("storage_back_button")) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                            tint = BotWhite
                        )
                    }
                    Spacer(modifier = Modifier.width(4.dp))
                    Column {
                        Text("STORAGE REVIEW", style = MaterialTheme.typography.headlineMedium, color = BotWhite)
                        Text(
                            text = "STATFS + RECURSIVE nancy-bot/ SCAN",
                            style = MaterialTheme.typography.labelSmall,
                            color = BotTextSecondary
                        )
                    }
                }
                IconButton(onClick = onRefresh, modifier = Modifier.testTag("storage_refresh_button")) {
                    Icon(Icons.Filled.Refresh, contentDescription = "Refresh storage scan", tint = BotLime)
                }
            }
        }

        // Summary Header Card
        item {
            val totalUsed = bd.totalBotBytes
            val totalAvailable = bd.freeDeviceBytes
            val denominator = (totalUsed + totalAvailable).coerceAtLeast(1L)
            val fraction = (totalUsed.toFloat() / denominator.toFloat()).coerceIn(0f, 1f)

            BentoCard(highlighted = bd.isBotSetup) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("BOT FOLDER FOOTPRINT", style = MaterialTheme.typography.labelSmall, color = BotTextSecondary)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = BotSetupManager.formatBytes(totalUsed),
                            fontFamily = JetBrainsMonoFontFamily,
                            style = TextStyle(fontSize = 26.sp, fontWeight = FontWeight.Bold, fontFeatureSettings = "tnum"),
                            color = BotWhite
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text("FREE DEVICE STORAGE", style = MaterialTheme.typography.labelSmall, color = BotTextSecondary)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = BotSetupManager.formatBytes(totalAvailable),
                            fontFamily = JetBrainsMonoFontFamily,
                            style = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
                            color = BotLime
                        )
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(8.dp)
                        .background(BotCardElevated, RoundedCornerShape(4.dp))
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(fraction.coerceAtLeast(0.02f))
                            .fillMaxHeight()
                            .background(BotLime, RoundedCornerShape(4.dp))
                    )
                }
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = "Total Partition: ${BotSetupManager.formatBytes(bd.totalDeviceBytes)}",
                    fontFamily = JetBrainsMonoFontFamily,
                    style = TextStyle(fontSize = 11.sp, fontFeatureSettings = "tnum"),
                    color = BotTextMuted
                )
            }
        }

        // Folder Breakdown Card
        item {
            BentoCard {
                Text("DIRECTORY BREAKDOWN", style = MaterialTheme.typography.labelMedium, color = BotTextSecondary)
                Spacer(modifier = Modifier.height(10.dp))

                StorageRow("node_modules/ (npm)", bd.nodeModulesBytes, BotWhite)
                StorageDivider()
                StorageRow("plugins/ (Nancy-Bot)", bd.pluginsBytes, BotLime)
                StorageDivider()
                StorageRow("commands/ (modular)", bd.commandsBytes, BotLime)
                StorageDivider()
                StorageRow("vault/view_once/ (${bd.viewOnceCount})", bd.vaultViewOnceBytes, BotLime)
                StorageDivider()
                StorageRow("vault/deleted/ (${bd.deletedCount})", bd.vaultDeletedBytes, LogWarnColor)
                StorageDivider()
                StorageRow("vault/saved_media/ (${bd.savedMediaCount})", bd.vaultSavedMediaBytes, BotWhite)
                StorageDivider()
                StorageRow("vault/notes/ (${bd.notesCount})", bd.vaultNotesBytes, BotWhite)
                StorageDivider()
                StorageRow("auth_info_baileys/ & logs", bd.authAndLogsBytes, BotTextSecondary)
            }
        }

        // Selective Purge Actions
        item {
            BentoCard {
                Text("SELECTIVE PURGE CONTROLS", style = MaterialTheme.typography.labelMedium, color = BotTextSecondary)
                Spacer(modifier = Modifier.height(10.dp))

                PurgeActionButton(
                    label = "Clear Logs",
                    sizeBytes = bd.logsFileBytes,
                    icon = Icons.Filled.CleaningServices,
                    accent = BotWhite,
                    tag = "purge_logs_button",
                    onClick = {
                        pendingPurge = PurgeConfirmation(
                            target = "logs",
                            title = "Clear Runtime & Disk Logs?",
                            bytesToFree = bd.logsFileBytes,
                            description = "Clears console log history and disk log files (~${BotSetupManager.formatBytes(bd.logsFileBytes)} freed)."
                        )
                    }
                )

                Spacer(modifier = Modifier.height(8.dp))

                PurgeActionButton(
                    label = "Purge Deleted Media",
                    sizeBytes = bd.vaultDeletedBytes,
                    icon = Icons.Filled.DeleteSweep,
                    accent = LogErrorColor,
                    tag = "purge_deleted_button",
                    onClick = {
                        pendingPurge = PurgeConfirmation(
                            target = "deleted",
                            title = "Purge Deleted Messages Cache?",
                            bytesToFree = bd.vaultDeletedBytes,
                            description = "Permanently deletes ${bd.deletedCount} anti-delete entries and frees ${BotSetupManager.formatBytes(bd.vaultDeletedBytes)}."
                        )
                    }
                )

                Spacer(modifier = Modifier.height(8.dp))

                PurgeActionButton(
                    label = "Clear View-Once Cache",
                    sizeBytes = bd.vaultViewOnceBytes,
                    icon = Icons.Filled.VisibilityOff,
                    accent = LogWarnColor,
                    tag = "purge_viewonce_button",
                    onClick = {
                        pendingPurge = PurgeConfirmation(
                            target = "view_once",
                            title = "Clear View-Once Cache?",
                            bytesToFree = bd.vaultViewOnceBytes,
                            description = "Permanently deletes ${bd.viewOnceCount} captured View-Once files and frees ${BotSetupManager.formatBytes(bd.vaultViewOnceBytes)}."
                        )
                    }
                )
            }
        }
    }

    pendingPurge?.let { req ->
        AlertDialog(
            onDismissRequest = { pendingPurge = null },
            containerColor = BotCard,
            titleContentColor = BotWhite,
            textContentColor = BotTextSecondary,
            title = { Text(req.title, style = MaterialTheme.typography.titleMedium) },
            text = { Text(req.description, style = MaterialTheme.typography.bodyMedium) },
            confirmButton = {
                Button(
                    onClick = {
                        onPurgeTarget(req.target)
                        pendingPurge = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = LogErrorColor, contentColor = BotWhite)
                ) {
                    Text("Confirm Purge")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingPurge = null }) {
                    Text("Cancel", color = BotTextSecondary)
                }
            }
        )
    }
}

@Composable
private fun StorageRow(label: String, bytes: Long, accent: Color) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            fontFamily = JetBrainsMonoFontFamily,
            style = MaterialTheme.typography.bodyMedium,
            color = BotWhite
        )
        Text(
            text = BotSetupManager.formatBytes(bytes),
            fontFamily = JetBrainsMonoFontFamily,
            style = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
            color = accent
        )
    }
}

@Composable
private fun StorageDivider() {
    HorizontalDivider(color = BotBorderSubtle.copy(alpha = 0.7f))
}

@Composable
private fun PurgeActionButton(
    label: String,
    sizeBytes: Long,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    accent: Color,
    tag: String,
    onClick: () -> Unit
) {
    OutlinedButton(
        onClick = onClick,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, BotBorder),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = BotCardElevated,
            contentColor = accent
        ),
        modifier = Modifier
            .fillMaxWidth()
            .height(48.dp)
            .testTag(tag)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(label, style = MaterialTheme.typography.labelLarge)
            }
            Surface(shape = RoundedCornerShape(6.dp), color = BotCard) {
                Text(
                    text = BotSetupManager.formatBytes(sizeBytes),
                    fontFamily = JetBrainsMonoFontFamily,
                    style = TextStyle(fontSize = 11.sp, fontFeatureSettings = "tnum"),
                    color = accent,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                )
            }
        }
    }
}
