package com.example.ui.screens

import android.graphics.BitmapFactory
import android.media.MediaDataSource
import android.media.MediaPlayer
import android.view.SurfaceHolder
import android.view.SurfaceView
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AudioFile
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.NoteAlt
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Storage
import androidx.compose.material.icons.filled.VideoFile
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.model.VaultBucket
import com.example.model.VaultItem
import com.example.model.VaultNote
import com.example.service.BotSetupManager
import com.example.ui.components.BentoCard
import com.example.ui.components.BotSwitch
import com.example.ui.components.ScreenHeader
import com.example.ui.theme.BotBlack
import com.example.ui.theme.BotBorder
import com.example.ui.theme.BotBorderSubtle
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
import com.example.viewmodel.VaultPreviewPayload
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun VaultScreen(
    state: BotUiState,
    onPreviewItem: (VaultItem) -> Unit,
    onClosePreview: () -> Unit,
    onExportItem: (VaultItem) -> Unit,
    onDeleteItem: (String) -> Unit,
    onSaveNote: (id: String?, title: String, content: String) -> Unit,
    onDeleteNote: (String) -> Unit,
    onToggleVaultSettings: (saveViewOnce: Boolean, saveDeleted: Boolean, saveMedia: Boolean) -> Unit,
    onOpenStorage: () -> Unit,
    onGoToDashboard: () -> Unit,
    modifier: Modifier = Modifier
) {
    var selectedTab by remember { mutableIntStateOf(0) }
    var searchQuery by remember { mutableStateOf("") }
    var mediaTypeFilter by remember { mutableStateOf("all") }
    var noteEditorTarget by remember { mutableStateOf<VaultNote?>(null) }
    var showNoteDialog by remember { mutableStateOf(false) }
    var deleteConfirmId by remember { mutableStateOf<String?>(null) }

    val tabs = listOf(
        VaultBucket.VIEW_ONCE,
        VaultBucket.DELETED,
        VaultBucket.SAVED_MEDIA,
        VaultBucket.NOTES
    )
    val currentBucket = tabs[selectedTab]
    val dateFmt = remember { SimpleDateFormat("MMM dd HH:mm", Locale.US) }

    val filteredItems = remember(state.vaultItems, currentBucket, searchQuery, mediaTypeFilter) {
        val q = searchQuery.trim().lowercase()
        state.vaultItems.filter { item ->
            if (item.bucket != currentBucket) return@filter false
            if (currentBucket == VaultBucket.SAVED_MEDIA && mediaTypeFilter != "all") {
                if (!item.mediaType.equals(mediaTypeFilter, ignoreCase = true)) return@filter false
            }
            if (q.isBlank()) return@filter true
            val tsText = dateFmt.format(Date(item.timestamp)).lowercase()
            item.senderName.lowercase().contains(q) ||
                item.sender.lowercase().contains(q) ||
                item.chatName.lowercase().contains(q) ||
                item.caption.lowercase().contains(q) ||
                item.text.lowercase().contains(q) ||
                item.title.lowercase().contains(q) ||
                tsText.contains(q)
        }
    }

    val filteredNotes = remember(state.vaultNotes, searchQuery) {
        val q = searchQuery.trim().lowercase()
        state.vaultNotes.filter { note ->
            if (q.isBlank()) return@filter true
            val tsText = dateFmt.format(Date(note.updatedAt)).lowercase()
            note.title.lowercase().contains(q) ||
                note.content.lowercase().contains(q) ||
                note.sender.lowercase().contains(q) ||
                note.chatName.lowercase().contains(q) ||
                tsText.contains(q)
        }
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            ScreenHeader(
                title = "VAULT",
                subtitle = "AES-256-GCM • .NOMEDIA HIDDEN STORAGE",
                trailing = {
                    OutlinedButton(
                        onClick = onOpenStorage,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, BotBorder),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = BotCardElevated,
                            contentColor = BotWhite
                        ),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                        modifier = Modifier
                            .height(48.dp)
                            .testTag("vault_open_storage_button")
                    ) {
                        Icon(Icons.Filled.Storage, contentDescription = "Storage Review", tint = BotLime, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Storage", style = MaterialTheme.typography.labelSmall)
                    }
                }
            )
        }

        if (!state.storageStats.isBotSetup) {
            item {
                BentoCard {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 22.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Icon(Icons.Filled.Lock, contentDescription = null, tint = BotTextMuted, modifier = Modifier.size(34.dp))
                        Spacer(modifier = Modifier.height(10.dp))
                        Text("Encrypted Vault uninitialized", style = MaterialTheme.typography.titleMedium, color = BotWhite)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Tap Setup Bot on Dashboard to create filesDir/nancy-bot/vault/ with .nomedia privacy guard.",
                            style = MaterialTheme.typography.bodySmall,
                            color = BotTextSecondary
                        )
                        Spacer(modifier = Modifier.height(14.dp))
                        Button(
                            onClick = onGoToDashboard,
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = BotLime, contentColor = BotBlack),
                            modifier = Modifier.height(48.dp)
                        ) {
                            Text("Go to Setup Bot", style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
            }
        } else {
            // Capture rules card synced with config.json vault.*
            item {
                val v = state.config.vault
                BentoCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        VaultCaptureChip(
                            label = "View-Once",
                            checked = v.saveViewOnce,
                            onCheckedChange = { onToggleVaultSettings(it, v.saveDeleted, v.saveMedia) },
                            modifier = Modifier.weight(1f).testTag("vault_toggle_viewonce")
                        )
                        VaultCaptureChip(
                            label = "Anti-Delete",
                            checked = v.saveDeleted,
                            onCheckedChange = { onToggleVaultSettings(v.saveViewOnce, it, v.saveMedia) },
                            modifier = Modifier.weight(1f).testTag("vault_toggle_deleted")
                        )
                        VaultCaptureChip(
                            label = "Media",
                            checked = v.saveMedia,
                            onCheckedChange = { onToggleVaultSettings(v.saveViewOnce, v.saveDeleted, it) },
                            modifier = Modifier.weight(1f).testTag("vault_toggle_media")
                        )
                    }
                }
            }

            // 4 Tabs
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    tabs.forEachIndexed { idx, bucket ->
                        val selected = selectedTab == idx
                        val count = if (bucket == VaultBucket.NOTES) {
                            state.vaultNotes.size
                        } else {
                            state.vaultItems.count { it.bucket == bucket }
                        }
                        Surface(
                            onClick = { selectedTab = idx },
                            shape = RoundedCornerShape(10.dp),
                            color = if (selected) BotLimeDim else BotCard,
                            border = BorderStroke(1.dp, if (selected) BotLime else BotBorder),
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                                .testTag("vault_tab_${bucket.dirName}")
                        ) {
                            Column(
                                modifier = Modifier.fillMaxSize(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center
                            ) {
                                Text(
                                    text = bucket.label,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (selected) BotLime else BotWhite,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "$count",
                                    fontFamily = JetBrainsMonoFontFamily,
                                    style = TextStyle(fontSize = 10.sp, fontFeatureSettings = "tnum"),
                                    color = if (selected) BotLime else BotTextMuted
                                )
                            }
                        }
                    }
                }
            }

            // Search bar + optional New Note or Media filter
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        placeholder = {
                            Text("Search sender, chat, keyword, date...", color = BotTextMuted, maxLines = 1)
                        },
                        leadingIcon = {
                            Icon(Icons.Filled.Search, contentDescription = "Search vault", tint = BotTextSecondary, modifier = Modifier.size(18.dp))
                        },
                        singleLine = true,
                        shape = RoundedCornerShape(10.dp),
                        textStyle = MaterialTheme.typography.bodyMedium.copy(color = BotWhite),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = BotLime,
                            unfocusedBorderColor = BotBorder,
                            focusedContainerColor = BotCard,
                            unfocusedContainerColor = BotCard,
                            cursorColor = BotLime
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .testTag("vault_search_input")
                    )

                    if (currentBucket == VaultBucket.NOTES) {
                        Button(
                            onClick = {
                                noteEditorTarget = null
                                showNoteDialog = true
                            },
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = BotLime, contentColor = BotBlack),
                            modifier = Modifier
                                .height(54.dp)
                                .testTag("vault_new_note_button")
                        ) {
                            Icon(Icons.Filled.Add, contentDescription = "New note", modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Note", style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
            }

            if (currentBucket == VaultBucket.SAVED_MEDIA) {
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        listOf("all", "image", "video", "sticker", "audio", "document").forEach { type ->
                            val active = mediaTypeFilter == type
                            Surface(
                                onClick = { mediaTypeFilter = type },
                                shape = RoundedCornerShape(8.dp),
                                color = if (active) BotLimeDim else BotCard,
                                border = BorderStroke(1.dp, if (active) BotLime else BotBorder),
                                modifier = Modifier.height(48.dp)
                            ) {
                                Box(
                                    modifier = Modifier.padding(horizontal = 12.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = type.uppercase(),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (active) BotLime else BotTextSecondary
                                    )
                                }
                            }
                        }
                    }
                }
            }

            if (currentBucket == VaultBucket.NOTES) {
                if (filteredNotes.isEmpty()) {
                    item {
                        VaultEmptyCard(
                            title = "No Notes or Saved Messages",
                            subtitle = "Create notes here or run .save / .note / -qnote in WhatsApp chat for instant bidirectional sync."
                        )
                    }
                } else {
                    items(filteredNotes, key = { it.id }) { note ->
                        VaultNoteCard(
                            note = note,
                            dateText = dateFmt.format(Date(note.updatedAt)),
                            onEdit = {
                                noteEditorTarget = note
                                showNoteDialog = true
                            },
                            onExport = {
                                onExportItem(
                                    VaultItem(
                                        id = note.id,
                                        bucket = VaultBucket.NOTES,
                                        mediaType = "note",
                                        sender = note.sender,
                                        senderName = note.sender,
                                        deletedBy = "",
                                        chatId = note.chatId,
                                        chatName = note.chatName,
                                        title = note.title,
                                        caption = "",
                                        text = note.content,
                                        quotedText = "",
                                        fileName = "${note.title}.txt",
                                        mimeType = "text/plain",
                                        timestamp = note.updatedAt,
                                        encryptedRelPath = "notes/${note.id}.enc",
                                        encScheme = "keystore-gcm",
                                        sizeBytes = note.content.toByteArray().size.toLong()
                                    )
                                )
                            },
                            onDelete = { deleteConfirmId = note.id }
                        )
                    }
                }
            } else {
                if (filteredItems.isEmpty()) {
                    item {
                        VaultEmptyCard(
                            title = "No ${currentBucket.label} Items",
                            subtitle = when (currentBucket) {
                                VaultBucket.VIEW_ONCE -> "Incoming WhatsApp View-Once photos, videos, and audio are encrypted here automatically."
                                VaultBucket.DELETED -> "Revoked WhatsApp messages (text, quotes & media) in DMs and groups appear here."
                                else -> "Media archived by Nancy-Bot commands (.save, .marchive) appears here hidden from Gallery."
                            }
                        )
                    }
                } else {
                    items(filteredItems, key = { it.id }) { item ->
                        VaultItemCard(
                            item = item,
                            dateText = dateFmt.format(Date(item.timestamp)),
                            onPreview = { onPreviewItem(item) },
                            onExport = { onExportItem(item) },
                            onDelete = { deleteConfirmId = item.id }
                        )
                    }
                }
            }
        }
    }

    if (state.isDecryptingPreview) {
        Dialog(onDismissRequest = {}) {
            BentoCard {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    CircularProgressIndicator(color = BotLime, strokeWidth = 2.dp, modifier = Modifier.size(22.dp))
                    Text("Decrypting AES-256-GCM payload in RAM...", style = MaterialTheme.typography.bodyMedium, color = BotWhite)
                }
            }
        }
    }

    state.activePreview?.let { preview ->
        VaultPreviewModal(
            payload = preview,
            onDismiss = onClosePreview,
            onExport = { onExportItem(preview.item) },
            onDelete = { deleteConfirmId = preview.item.id }
        )
    }

    if (showNoteDialog) {
        VaultNoteEditorDialog(
            existing = noteEditorTarget,
            onDismiss = { showNoteDialog = false },
            onSave = { title, content ->
                onSaveNote(noteEditorTarget?.id, title, content)
                showNoteDialog = false
            }
        )
    }

    deleteConfirmId?.let { targetId ->
        AlertDialog(
            onDismissRequest = { deleteConfirmId = null },
            containerColor = BotCard,
            titleContentColor = BotWhite,
            textContentColor = BotTextSecondary,
            title = { Text("Wipe Encrypted Item?", style = MaterialTheme.typography.titleMedium) },
            text = { Text("This permanently erases the AES-256-GCM file and metadata entry from disk.") },
            confirmButton = {
                Button(
                    onClick = {
                        if (selectedTab == 3) onDeleteNote(targetId) else onDeleteItem(targetId)
                        deleteConfirmId = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = LogErrorColor, contentColor = BotWhite)
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { deleteConfirmId = null }) {
                    Text("Cancel", color = BotTextSecondary)
                }
            }
        )
    }
}

@Composable
private fun VaultCaptureChip(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = BotCardElevated,
        border = BorderStroke(1.dp, if (checked) BotLime.copy(alpha = 0.45f) else BotBorder),
        modifier = modifier
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = if (checked) BotLime else BotTextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            BotSwitch(checked = checked, onCheckedChange = onCheckedChange)
        }
    }
}

@Composable
private fun VaultItemCard(
    item: VaultItem,
    dateText: String,
    onPreview: () -> Unit,
    onExport: () -> Unit,
    onDelete: () -> Unit
) {
    val accent = when (item.bucket) {
        VaultBucket.VIEW_ONCE -> BotLime
        VaultBucket.DELETED -> LogErrorColor
        else -> BotWhite
    }
    BentoCard(highlighted = item.bucket == VaultBucket.VIEW_ONCE) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(
                    imageVector = when (item.mediaType) {
                        "image", "sticker" -> Icons.Filled.Image
                        "video" -> Icons.Filled.VideoFile
                        "audio" -> Icons.Filled.AudioFile
                        else -> if (item.bucket == VaultBucket.DELETED) Icons.Filled.Shield else Icons.Filled.VisibilityOff
                    },
                    contentDescription = item.mediaType,
                    tint = accent,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = item.senderName.ifBlank { item.sender.substringBefore("@").ifBlank { "Unknown" } },
                        style = MaterialTheme.typography.titleSmall,
                        color = BotWhite,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "${item.chatName.ifBlank { item.chatId.substringBefore("@") }} • $dateText",
                        fontFamily = JetBrainsMonoFontFamily,
                        style = TextStyle(fontSize = 11.sp, fontFeatureSettings = "tnum"),
                        color = BotTextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Surface(shape = RoundedCornerShape(6.dp), color = BotCardElevated) {
                Text(
                    text = "${item.mediaType.uppercase()} • ${BotSetupManager.formatBytes(item.sizeBytes)}",
                    fontFamily = JetBrainsMonoFontFamily,
                    style = TextStyle(fontSize = 10.sp, fontFeatureSettings = "tnum"),
                    color = accent,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                )
            }
        }

        if (item.deletedBy.isNotBlank()) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Deleted by: @${item.deletedBy.substringBefore("@")}",
                fontFamily = JetBrainsMonoFontFamily,
                style = MaterialTheme.typography.labelSmall,
                color = LogWarnColor
            )
        }

        if (item.quotedText.isNotBlank()) {
            Spacer(modifier = Modifier.height(6.dp))
            Surface(
                shape = RoundedCornerShape(6.dp),
                color = BotBlack,
                border = BorderStroke(1.dp, BotBorderSubtle),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "Quoted: ${item.quotedText}",
                    style = MaterialTheme.typography.bodySmall,
                    color = BotTextMuted,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(8.dp)
                )
            }
        }

        val bodyPreview = item.text.ifBlank { item.caption }
        if (bodyPreview.isNotBlank()) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = bodyPreview,
                style = MaterialTheme.typography.bodyMedium,
                color = BotWhite,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis
            )
        }

        Spacer(modifier = Modifier.height(10.dp))
        HorizontalDivider(color = BotBorderSubtle)
        Spacer(modifier = Modifier.height(8.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = onPreview,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, BotBorder),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = BotLime),
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .testTag("vault_preview_${item.id}")
            ) {
                Icon(Icons.Filled.Visibility, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Preview", style = MaterialTheme.typography.labelSmall)
            }

            OutlinedButton(
                onClick = onExport,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, BotBorder),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = BotWhite),
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .testTag("vault_export_${item.id}")
            ) {
                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Export", style = MaterialTheme.typography.labelSmall)
            }

            IconButton(
                onClick = onDelete,
                modifier = Modifier.testTag("vault_delete_${item.id}")
            ) {
                Icon(
                    imageVector = Icons.Filled.DeleteForever,
                    contentDescription = "Delete from vault",
                    tint = LogErrorColor,
                    modifier = Modifier.size(20.dp)
                )
            }
        }
    }
}

@Composable
private fun VaultNoteCard(
    note: VaultNote,
    dateText: String,
    onEdit: () -> Unit,
    onExport: () -> Unit,
    onDelete: () -> Unit
) {
    BentoCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(Icons.Filled.NoteAlt, contentDescription = null, tint = BotLime, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                    Text(note.title, style = MaterialTheme.typography.titleMedium, color = BotWhite)
                    Text(
                        text = buildString {
                            append(dateText)
                            if (note.tags.isNotEmpty()) append(" • ${note.tags.joinToString(",")}")
                        },
                        fontFamily = JetBrainsMonoFontFamily,
                        style = TextStyle(fontSize = 11.sp, fontFeatureSettings = "tnum"),
                        color = BotTextSecondary
                    )
                }
            }
            Row {
                IconButton(onClick = onEdit, modifier = Modifier.testTag("vault_note_edit_${note.id}")) {
                    Icon(Icons.Filled.Edit, contentDescription = "Edit note", tint = BotWhite, modifier = Modifier.size(18.dp))
                }
                IconButton(onClick = onExport, modifier = Modifier.testTag("vault_note_export_${note.id}")) {
                    Icon(Icons.Filled.Download, contentDescription = "Export note", tint = BotLime, modifier = Modifier.size(18.dp))
                }
                IconButton(onClick = onDelete, modifier = Modifier.testTag("vault_note_delete_${note.id}")) {
                    Icon(Icons.Filled.DeleteForever, contentDescription = "Delete note", tint = LogErrorColor, modifier = Modifier.size(18.dp))
                }
            }
        }
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = note.content,
            style = MaterialTheme.typography.bodyMedium,
            color = BotTextSecondary,
            maxLines = 4,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun VaultEmptyCard(title: String, subtitle: String) {
    BentoCard {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Icon(Icons.Filled.Lock, contentDescription = null, tint = BotTextMuted, modifier = Modifier.size(30.dp))
            Spacer(modifier = Modifier.height(8.dp))
            Text(title, style = MaterialTheme.typography.titleMedium, color = BotWhite)
            Spacer(modifier = Modifier.height(4.dp))
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = BotTextSecondary)
        }
    }
}

@Composable
private fun VaultPreviewModal(
    payload: VaultPreviewPayload,
    onDismiss: () -> Unit,
    onExport: () -> Unit,
    onDelete: () -> Unit
) {
    val item = payload.item
    val bytes = payload.decryptedBytes

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            shape = RoundedCornerShape(14.dp),
            color = BotCard,
            border = BorderStroke(1.dp, BotBorder)
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = item.senderName.ifBlank { item.title.ifBlank { item.bucket.label } },
                            style = MaterialTheme.typography.titleMedium,
                            color = BotWhite
                        )
                        Text(
                            text = "In-memory RAM decryption • ${BotSetupManager.formatBytes(bytes.size.toLong())}",
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.labelSmall,
                            color = BotLime
                        )
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Filled.Close, contentDescription = "Close preview", tint = BotWhite)
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                when (item.mediaType) {
                    "image", "sticker" -> {
                        val bmp = remember(item.id) {
                            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                        }
                        if (bmp != null) {
                            Image(
                                bitmap = bmp.asImageBitmap(),
                                contentDescription = "Decrypted Vault Image",
                                contentScale = ContentScale.Fit,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(280.dp)
                                    .background(BotBlack, RoundedCornerShape(10.dp))
                            )
                        } else {
                            Text("Unable to decode image stream.", color = LogErrorColor)
                        }
                    }

                    "audio" -> {
                        InMemoryMediaPlayerBox(bytes = bytes, isVideo = false)
                    }

                    "video" -> {
                        InMemoryMediaPlayerBox(bytes = bytes, isVideo = true)
                    }

                    else -> {
                        val text = remember(item.id) { String(bytes, Charsets.UTF_8) }
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = BotBlack,
                            border = BorderStroke(1.dp, BotBorder),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(220.dp)
                        ) {
                            Text(
                                text = text.ifBlank { item.text.ifBlank { "(No text payload)" } },
                                fontFamily = JetBrainsMonoFontFamily,
                                style = MaterialTheme.typography.bodyMedium,
                                color = BotWhite,
                                modifier = Modifier
                                    .padding(12.dp)
                                    .verticalScroll(rememberScrollState())
                            )
                        }
                    }
                }

                if (item.caption.isNotBlank() && item.mediaType in setOf("image", "video")) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(item.caption, style = MaterialTheme.typography.bodySmall, color = BotTextSecondary)
                }

                Spacer(modifier = Modifier.height(14.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = onExport,
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = BotLime, contentColor = BotBlack),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                    ) {
                        Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Export", style = MaterialTheme.typography.labelLarge)
                    }
                    OutlinedButton(
                        onClick = onDelete,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, LogErrorColor.copy(alpha = 0.6f)),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = LogErrorColor),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                    ) {
                        Icon(Icons.Filled.DeleteForever, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Wipe", style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
        }
    }
}

@Composable
private fun InMemoryMediaPlayerBox(bytes: ByteArray, isVideo: Boolean) {
    var isPlaying by remember { mutableStateOf(false) }
    var playerError by remember { mutableStateOf<String?>(null) }

    val mediaPlayer = remember(bytes) { MediaPlayer() }
    val dataSource = remember(bytes) {
        object : MediaDataSource() {
            override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
                if (position >= bytes.size) return -1
                val available = (bytes.size - position).toInt().coerceAtMost(size)
                System.arraycopy(bytes, position.toInt(), buffer, offset, available)
                return available
            }

            override fun getSize(): Long = bytes.size.toLong()
            override fun close() {}
        }
    }

    DisposableEffect(bytes) {
        try {
            mediaPlayer.reset()
            mediaPlayer.setDataSource(dataSource)
            mediaPlayer.setOnCompletionListener { isPlaying = false }
            mediaPlayer.prepare()
        } catch (e: Exception) {
            playerError = e.message ?: "Codec unsupported"
        }
        onDispose {
            runCatching { mediaPlayer.release() }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (isVideo) {
            AndroidView(
                factory = { ctx ->
                    SurfaceView(ctx).apply {
                        holder.addCallback(object : SurfaceHolder.Callback {
                            override fun surfaceCreated(holder: SurfaceHolder) {
                                runCatching { mediaPlayer.setDisplay(holder) }
                            }

                            override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {}
                            override fun surfaceDestroyed(holder: SurfaceHolder) {
                                runCatching { mediaPlayer.setDisplay(null) }
                            }
                        })
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f)
                    .background(BotBlack, RoundedCornerShape(10.dp))
            )
        }

        if (playerError != null) {
            Text(
                text = "Preview unavailable ($playerError) — use Export to play via system player.",
                style = MaterialTheme.typography.bodySmall,
                color = LogWarnColor
            )
        } else {
            OutlinedButton(
                onClick = {
                    if (isPlaying) {
                        runCatching { mediaPlayer.pause() }
                        isPlaying = false
                    } else {
                        runCatching {
                            mediaPlayer.start()
                            isPlaying = true
                        }
                    }
                },
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, BotLime),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = BotLime),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
            ) {
                Icon(
                    imageVector = if (isPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                    contentDescription = if (isPlaying) "Pause" else "Play"
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(if (isPlaying) "Pause In-Memory Stream" else "Play In-Memory Stream")
            }
        }
    }
}

@Composable
private fun VaultNoteEditorDialog(
    existing: VaultNote?,
    onDismiss: () -> Unit,
    onSave: (title: String, content: String) -> Unit
) {
    var title by remember(existing) { mutableStateOf(existing?.title ?: "") }
    var content by remember(existing) { mutableStateOf(existing?.content ?: "") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = BotCard,
        titleContentColor = BotWhite,
        title = {
            Text(
                text = if (existing == null) "New Encrypted Note" else "Edit Encrypted Note",
                style = MaterialTheme.typography.titleMedium
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Title", color = BotTextSecondary) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = BotLime,
                        unfocusedBorderColor = BotBorder,
                        focusedTextColor = BotWhite,
                        unfocusedTextColor = BotWhite
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = content,
                    onValueChange = { content = it },
                    label = { Text("Note Content (synced with .note / .getnote)", color = BotTextSecondary) },
                    minLines = 4,
                    maxLines = 8,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = BotLime,
                        unfocusedBorderColor = BotBorder,
                        focusedTextColor = BotWhite,
                        unfocusedTextColor = BotWhite
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(title, content) },
                enabled = title.isNotBlank() || content.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = BotLime, contentColor = BotBlack)
            ) {
                Text("Save Note")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = BotTextSecondary)
            }
        }
    )
}
