package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.EnvVarCategory
import com.example.model.EnvVarEntry
import com.example.service.EnvFileManager
import com.example.ui.components.BentoCard
import com.example.ui.components.BotSwitch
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
import com.example.ui.theme.LogEnvColor
import com.example.ui.theme.LogErrorColor
import com.example.ui.theme.LogSetupColor
import com.example.ui.theme.LogWarnColor
import com.example.viewmodel.BotUiState

enum class EnvFilterTab(val label: String) {
    ALL("All"),
    CORE("Core"),
    SECRETS("Secrets"),
    BOOLEANS("Booleans")
}

@OptIn(ExperimentalLayoutApi::class)
fun LazyListScope.envEditorSection(
    state: BotUiState,
    envMode: Int,
    onEnvModeChange: (Int) -> Unit,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    filterTab: EnvFilterTab,
    onFilterTabChange: (EnvFilterTab) -> Unit,
    maskCopySecrets: Boolean,
    onMaskCopyChange: (Boolean) -> Unit,
    revealedKeys: MutableMap<String, Boolean>,
    rawDraft: String,
    onRawDraftChange: (String) -> Unit,
    onOpenAddDialog: () -> Unit,
    onOpenEditDialog: (EnvVarEntry) -> Unit,
    onRequestDelete: (EnvVarEntry) -> Unit,
    onToggleBoolean: (EnvVarEntry, Boolean) -> Unit,
    onSaveRaw: (String, Boolean) -> Unit,
    onRestoreBackup: () -> Unit,
    onCopyRawText: (String, Boolean) -> Unit
) {
    val snapshot = state.envSnapshot

    // Toolbar Card: Mode Switch ([Structured | Raw .env]) + Add / Copy / Restore
    item(key = "env_toolbar_card") {
        BentoCard(highlighted = true) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf("Structured", "Raw .env").forEachIndexed { idx, label ->
                    val selected = envMode == idx
                    Surface(
                        onClick = { onEnvModeChange(idx) },
                        shape = RoundedCornerShape(10.dp),
                        color = if (selected) BotLimeDim else BotCardElevated,
                        border = BorderStroke(1.dp, if (selected) BotLime else BotBorder),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("env_mode_tab_$idx")
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelLarge,
                                color = if (selected) BotLime else BotTextSecondary
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Button(
                    onClick = onOpenAddDialog,
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = BotLime,
                        contentColor = BotBlack
                    ),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                        .testTag("env_add_var_button")
                ) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Add Variable", style = MaterialTheme.typography.labelLarge)
                }

                OutlinedButton(
                    onClick = onRestoreBackup,
                    enabled = snapshot.hasBackup && !state.isSavingEnv,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, if (snapshot.hasBackup) BotBorder else BotBorder.copy(alpha = 0.4f)),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = BotCardElevated,
                        contentColor = LogWarnColor,
                        disabledContentColor = BotTextMuted
                    ),
                    modifier = Modifier
                        .height(48.dp)
                        .testTag("env_restore_bak_button")
                ) {
                    Icon(Icons.Filled.History, contentDescription = "Restore backup", modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Restore .bak", style = MaterialTheme.typography.labelLarge)
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            // Copy .env row with Mask Secrets toggle
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = BotCardElevated,
                border = BorderStroke(1.dp, BotBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Filled.Lock, contentDescription = null, tint = BotLime, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Column {
                            Text("Mask secrets on copy", style = MaterialTheme.typography.labelMedium, color = BotWhite)
                            Text(
                                text = if (maskCopySecrets) "Replaces tokens/keys with ••••••••" else "Copies plaintext values",
                                style = MaterialTheme.typography.labelSmall,
                                color = BotTextMuted
                            )
                        }
                    }
                    BotSwitch(
                        checked = maskCopySecrets,
                        onCheckedChange = onMaskCopyChange,
                        modifier = Modifier.testTag("env_mask_copy_switch")
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    IconButton(
                        onClick = { onCopyRawText(snapshot.rawText, maskCopySecrets) },
                        modifier = Modifier.testTag("env_copy_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.ContentCopy,
                            contentDescription = "Copy .env",
                            tint = BotLime,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
            }

            state.envError?.let { err ->
                Spacer(modifier = Modifier.height(8.dp))
                Text(text = err, style = MaterialTheme.typography.bodySmall, color = LogErrorColor)
            }
        }
    }

    if (envMode == 0) {
        // Search & Filter Bar
        item(key = "env_search_filter_card") {
            BentoCard {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    placeholder = { Text("Search keys or tags...", color = BotTextMuted) },
                    leadingIcon = {
                        Icon(Icons.Filled.Search, contentDescription = "Search", tint = BotTextSecondary, modifier = Modifier.size(18.dp))
                    },
                    singleLine = true,
                    shape = RoundedCornerShape(10.dp),
                    textStyle = MaterialTheme.typography.bodyMedium.copy(
                        fontFamily = JetBrainsMonoFontFamily,
                        color = BotWhite
                    ),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = BotLime,
                        unfocusedBorderColor = BotBorder,
                        focusedContainerColor = BotCardElevated,
                        unfocusedContainerColor = BotCardElevated,
                        cursorColor = BotLime
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("env_search_input")
                )

                Spacer(modifier = Modifier.height(10.dp))

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    EnvFilterTab.entries.forEach { tab ->
                        val count = when (tab) {
                            EnvFilterTab.ALL -> snapshot.entries.size
                            EnvFilterTab.CORE -> snapshot.entries.count { it.category == EnvVarCategory.CORE }
                            EnvFilterTab.SECRETS -> snapshot.entries.count { it.category == EnvVarCategory.SECRET || it.isSecret }
                            EnvFilterTab.BOOLEANS -> snapshot.entries.count { it.category == EnvVarCategory.BOOLEAN }
                        }
                        val selected = filterTab == tab
                        FilterChip(
                            selected = selected,
                            onClick = { onFilterTabChange(tab) },
                            label = {
                                Text(
                                    text = "${tab.label} ($count)",
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
                                )
                            },
                            shape = RoundedCornerShape(8.dp),
                            colors = FilterChipDefaults.filterChipColors(
                                containerColor = BotCardElevated,
                                labelColor = BotTextSecondary,
                                selectedContainerColor = BotLimeDim,
                                selectedLabelColor = BotLime
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = selected,
                                borderColor = BotBorder,
                                selectedBorderColor = BotLime.copy(alpha = 0.6f)
                            ),
                            modifier = Modifier.testTag("env_filter_${tab.name.lowercase()}")
                        )
                    }
                }
            }
        }

        val filtered = snapshot.entries.filter { entry ->
            val tabOk = when (filterTab) {
                EnvFilterTab.ALL -> true
                EnvFilterTab.CORE -> entry.category == EnvVarCategory.CORE
                EnvFilterTab.SECRETS -> entry.category == EnvVarCategory.SECRET || entry.isSecret
                EnvFilterTab.BOOLEANS -> entry.category == EnvVarCategory.BOOLEAN
            }
            val q = searchQuery.trim()
            val queryOk = q.isBlank() ||
                entry.key.contains(q, ignoreCase = true) ||
                entry.category.label.contains(q, ignoreCase = true) ||
                (!entry.isSecret && entry.value.contains(q, ignoreCase = true))
            tabOk && queryOk
        }

        if (filtered.isEmpty()) {
            item(key = "env_empty_card") {
                BentoCard {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Icon(Icons.Filled.Key, contentDescription = null, tint = BotTextMuted, modifier = Modifier.size(30.dp))
                        Spacer(modifier = Modifier.height(8.dp))
                        Text("No matching variables", style = MaterialTheme.typography.titleMedium, color = BotWhite)
                        Text("Try clearing your search or tap Add Variable.", style = MaterialTheme.typography.bodySmall, color = BotTextSecondary)
                    }
                }
            }
        } else {
            items(filtered, key = { "${it.key}_${it.lineNumber}" }) { entry ->
                val isRevealed = revealedKeys[entry.key] == true
                EnvVarBentoCard(
                    entry = entry,
                    revealed = isRevealed,
                    onToggleReveal = { revealedKeys[entry.key] = !isRevealed },
                    onToggleBoolean = { checked -> onToggleBoolean(entry, checked) },
                    onEdit = { onOpenEditDialog(entry) },
                    onDelete = { onRequestDelete(entry) }
                )
            }
        }
    } else {
        // Raw .env Mode
        item(key = "env_raw_editor_card") {
            val (_, liveIssues) = remember(rawDraft) { EnvFileManager.parseRawEnv(rawDraft) }
            val hardErrors = remember(liveIssues) { liveIssues.filterNot { it.message.startsWith("Duplicate key") } }

            BentoCard(highlighted = hardErrors.isEmpty()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Code, contentDescription = null, tint = BotLime, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Raw .env File", style = MaterialTheme.typography.titleMedium, color = BotWhite)
                    }
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = if (hardErrors.isEmpty()) BotLimeDim else LogErrorColor.copy(alpha = 0.16f)
                    ) {
                        Text(
                            text = if (hardErrors.isEmpty()) "SYNTAX OK" else "${hardErrors.size} ERROR(S)",
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (hardErrors.isEmpty()) BotLime else LogErrorColor,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))

                OutlinedTextField(
                    value = rawDraft,
                    onValueChange = onRawDraftChange,
                    minLines = 12,
                    maxLines = 24,
                    shape = RoundedCornerShape(10.dp),
                    textStyle = TextStyle(
                        fontFamily = JetBrainsMonoFontFamily,
                        fontSize = 12.sp,
                        lineHeight = 18.sp,
                        color = BotWhite
                    ),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = if (hardErrors.isEmpty()) BotLime else LogErrorColor,
                        unfocusedBorderColor = BotBorder,
                        focusedContainerColor = BotBlack,
                        unfocusedContainerColor = BotBlack,
                        cursorColor = BotLime
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("env_raw_textfield")
                )

                if (liveIssues.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(10.dp))
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (hardErrors.isNotEmpty()) LogErrorColor.copy(alpha = 0.12f) else LogWarnColor.copy(alpha = 0.12f),
                        border = BorderStroke(1.dp, if (hardErrors.isNotEmpty()) LogErrorColor else LogWarnColor),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            liveIssues.take(4).forEach { iss ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        Icons.Filled.Warning,
                                        contentDescription = null,
                                        tint = if (hardErrors.isNotEmpty()) LogErrorColor else LogWarnColor,
                                        modifier = Modifier.size(14.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = "Line ${iss.lineNumber}: ${iss.message}",
                                        fontFamily = JetBrainsMonoFontFamily,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = BotWhite
                                    )
                                }
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Button(
                        onClick = { onSaveRaw(rawDraft, false) },
                        enabled = hardErrors.isEmpty() && !state.isSavingEnv,
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = BotLime,
                            contentColor = BotBlack,
                            disabledContainerColor = BotCardElevated,
                            disabledContentColor = BotTextMuted
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("env_save_raw_button")
                    ) {
                        Icon(Icons.Filled.Save, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Save Raw", style = MaterialTheme.typography.labelLarge)
                    }

                    OutlinedButton(
                        onClick = { onSaveRaw(rawDraft, true) },
                        enabled = hardErrors.isEmpty() && !state.isSavingEnv && state.engineStatus.engineRunning,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, BotBorder),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = BotCardElevated,
                            contentColor = BotWhite,
                            disabledContentColor = BotTextMuted
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("env_save_raw_restart_button")
                    ) {
                        Icon(Icons.Filled.RestartAlt, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Save & Restart", style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

@Composable
private fun EnvVarBentoCard(
    entry: EnvVarEntry,
    revealed: Boolean,
    onToggleReveal: () -> Unit,
    onToggleBoolean: (Boolean) -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit
) {
    val catColor = when (entry.category) {
        EnvVarCategory.CORE -> BotLime
        EnvVarCategory.SECRET -> LogWarnColor
        EnvVarCategory.BOOLEAN -> LogSetupColor
        EnvVarCategory.CUSTOM -> LogEnvColor
    }
    val isBoolean = entry.value.trim().equals("true", ignoreCase = true) ||
        entry.value.trim().equals("false", ignoreCase = true)
    val displayVal = when {
        entry.isSecret && !revealed -> if (entry.value.isBlank()) "(empty)" else "••••••••"
        entry.value.isBlank() -> "(empty)"
        else -> entry.value
    }

    BentoCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.weight(1f)
            ) {
                Text(
                    text = entry.key,
                    fontFamily = JetBrainsMonoFontFamily,
                    style = TextStyle(
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = BotWhite
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = catColor.copy(alpha = 0.14f)
                ) {
                    Text(
                        text = entry.category.label,
                        fontFamily = JetBrainsMonoFontFamily,
                        style = TextStyle(fontSize = 10.sp, fontWeight = FontWeight.Bold),
                        color = catColor,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                    )
                }
                if (entry.isCritical) {
                    Icon(
                        imageVector = Icons.Filled.Shield,
                        contentDescription = "Protected core variable",
                        tint = BotTextMuted,
                        modifier = Modifier.size(13.dp)
                    )
                }
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                if (entry.isSecret) {
                    IconButton(
                        onClick = onToggleReveal,
                        modifier = Modifier.testTag("env_reveal_${entry.key}")
                    ) {
                        Icon(
                            imageVector = if (revealed) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                            contentDescription = if (revealed) "Hide secret" else "Reveal secret",
                            tint = if (revealed) LogWarnColor else BotTextSecondary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
                IconButton(
                    onClick = onEdit,
                    modifier = Modifier.testTag("env_edit_${entry.key}")
                ) {
                    Icon(
                        imageVector = Icons.Filled.Edit,
                        contentDescription = "Edit ${entry.key}",
                        tint = BotLime,
                        modifier = Modifier.size(18.dp)
                    )
                }
                IconButton(
                    onClick = onDelete,
                    modifier = Modifier.testTag("env_delete_${entry.key}")
                ) {
                    Icon(
                        imageVector = Icons.Filled.DeleteOutline,
                        contentDescription = "Delete ${entry.key}",
                        tint = LogErrorColor,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Surface(
                shape = RoundedCornerShape(8.dp),
                color = BotCardElevated,
                border = BorderStroke(1.dp, BotBorder),
                modifier = Modifier.weight(1f)
            ) {
                Text(
                    text = displayVal,
                    fontFamily = JetBrainsMonoFontFamily,
                    style = TextStyle(
                        fontSize = 12.sp,
                        fontFeatureSettings = "tnum",
                        color = if (entry.value.isBlank()) BotTextMuted else BotTextSecondary
                    ),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
                )
            }

            if (isBoolean) {
                Spacer(modifier = Modifier.width(10.dp))
                BotSwitch(
                    checked = entry.value.trim().equals("true", ignoreCase = true),
                    onCheckedChange = onToggleBoolean,
                    modifier = Modifier.testTag("env_bool_switch_${entry.key}")
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EnvVariableEditDialog(
    initialEntry: EnvVarEntry?,
    detectedKeys: List<String>,
    existingKeys: Set<String>,
    engineRunning: Boolean,
    onDismiss: () -> Unit,
    onSave: (key: String, value: String, restartAfter: Boolean) -> Unit
) {
    val isEditing = initialEntry != null
    var keyInput by remember(initialEntry) { mutableStateOf(initialEntry?.key.orEmpty()) }
    var valueInput by remember(initialEntry) { mutableStateOf(initialEntry?.value.orEmpty()) }
    val validKey = remember(keyInput) {
        keyInput.isNotBlank() && Regex("^[A-Z0-9_]{1,64}$").matches(keyInput.trim())
    }
    val suggestedKeys = remember(detectedKeys, existingKeys) {
        detectedKeys.filter { it !in existingKeys }.take(6)
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = BotCard,
        titleContentColor = BotWhite,
        textContentColor = BotTextSecondary,
        title = {
            Text(
                text = if (initialEntry != null) "Edit ${initialEntry.key}" else "Add .env Variable",
                style = MaterialTheme.typography.titleMedium
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = keyInput,
                    onValueChange = { raw ->
                        if (!isEditing) {
                            keyInput = raw.uppercase().replace(Regex("[^A-Z0-9_]"), "")
                        }
                    },
                    enabled = !isEditing,
                    label = { Text("KEY (A-Z, 0-9, _)") },
                    placeholder = { Text("OPENAI_API_KEY", color = BotTextMuted) },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(
                        fontFamily = JetBrainsMonoFontFamily,
                        color = BotWhite
                    ),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = BotLime,
                        unfocusedBorderColor = BotBorder,
                        focusedContainerColor = BotCardElevated,
                        unfocusedContainerColor = BotCardElevated,
                        cursorColor = BotLime
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("env_dialog_key_input")
                )

                if (!isEditing && suggestedKeys.isNotEmpty()) {
                    Text("Detected Nancy-Bot keys:", style = MaterialTheme.typography.labelSmall, color = BotTextMuted)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        suggestedKeys.forEach { k ->
                            Surface(
                                onClick = { keyInput = k },
                                shape = RoundedCornerShape(6.dp),
                                color = BotCardElevated,
                                border = BorderStroke(1.dp, BotBorder),
                                modifier = Modifier.minimumInteractiveComponentSize()
                            ) {
                                Text(
                                    text = k,
                                    fontFamily = JetBrainsMonoFontFamily,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = BotLime,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                        }
                    }
                }

                OutlinedTextField(
                    value = valueInput,
                    onValueChange = { valueInput = it },
                    label = { Text("VALUE") },
                    placeholder = { Text("Enter variable value...", color = BotTextMuted) },
                    singleLine = false,
                    maxLines = 4,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(
                        fontFamily = JetBrainsMonoFontFamily,
                        color = BotWhite
                    ),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = BotLime,
                        unfocusedBorderColor = BotBorder,
                        focusedContainerColor = BotCardElevated,
                        unfocusedContainerColor = BotCardElevated,
                        cursorColor = BotLime
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("env_dialog_value_input")
                )
            }
        },
        confirmButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (engineRunning) {
                    TextButton(
                        onClick = { onSave(keyInput, valueInput, true) },
                        enabled = validKey
                    ) {
                        Text("Save & Restart", color = LogWarnColor)
                    }
                }
                Button(
                    onClick = { onSave(keyInput, valueInput, false) },
                    enabled = validKey,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = BotLime,
                        contentColor = BotBlack
                    ),
                    modifier = Modifier.testTag("env_dialog_save_button")
                ) {
                    Text("Save")
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = BotTextSecondary)
            }
        }
    )
}

@Composable
fun EnvDeleteConfirmDialog(
    entry: EnvVarEntry,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = BotCard,
        titleContentColor = BotWhite,
        textContentColor = BotTextSecondary,
        title = { Text("Delete ${entry.key}?") },
        text = {
            Text(
                if (entry.isCritical) {
                    "${entry.key} is a core Nancy-Bot variable. Deleting it may break owner or prefix matching. A backup will be kept in .env.bak."
                } else {
                    "Remove ${entry.key} from .env? Previous contents will be backed up to .env.bak."
                }
            )
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                colors = ButtonDefaults.buttonColors(
                    containerColor = LogErrorColor,
                    contentColor = BotWhite
                )
            ) {
                Text("Delete")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = BotTextSecondary)
            }
        }
    )
}
