package com.example.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Extension
import androidx.compose.material.icons.filled.Forum
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.SportsEsports
import androidx.compose.material.icons.filled.Update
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.EnvVarEntry
import com.example.model.FeatureCategory
import com.example.model.PluginInstallStatus
import com.example.model.StorePluginItem
import com.example.service.EnvFileManager
import com.example.ui.components.BentoCard
import com.example.ui.components.BotSwitch
import com.example.ui.components.ScreenHeader
import com.example.ui.components.StatusPill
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

@Composable
fun TogglesScreen(
    state: BotUiState,
    initialSubTab: Int = 0,
    onConsumeInitialSubTab: () -> Unit = {},
    onToggleCategory: (categoryKey: String, enabled: Boolean) -> Unit,
    onToggleFeature: (categoryKey: String, featureKey: String, enabled: Boolean) -> Unit,
    onRefreshManifest: (String?) -> Unit,
    onInstallStorePlugin: (StorePluginItem) -> Unit,
    onRemoveStorePlugin: (StorePluginItem) -> Unit,
    onSaveEnvVar: (key: String, value: String, restartAfter: Boolean) -> Unit,
    onSaveRawEnv: (rawText: String, restartAfter: Boolean) -> Unit,
    onDeleteEnvVar: (key: String) -> Unit,
    onRestoreEnvBackup: () -> Unit,
    onEnvCopyFeedback: (String) -> Unit,
    onGoToDashboard: () -> Unit,
    modifier: Modifier = Modifier
) {
    val clipboardManager = LocalClipboardManager.current
    var activeSubTab by remember { mutableIntStateOf(initialSubTab) }
    var remoteUrlInput by remember { mutableStateOf("") }

    // .env Editor local UI state
    var envMode by remember { mutableIntStateOf(0) }
    var envSearchQuery by remember { mutableStateOf("") }
    var envFilterTab by remember { mutableStateOf(EnvFilterTab.ALL) }
    var maskCopySecrets by remember { mutableStateOf(true) }
    val revealedSecretKeys = remember { mutableStateMapOf<String, Boolean>() }
    var rawDraft by remember(state.envSnapshot.rawText) { mutableStateOf(state.envSnapshot.rawText) }
    var showAddEditDialog by remember { mutableStateOf(false) }
    var editingEntry by remember { mutableStateOf<EnvVarEntry?>(null) }
    var pendingDeleteEntry by remember { mutableStateOf<EnvVarEntry?>(null) }

    LaunchedEffect(initialSubTab) {
        if (initialSubTab in 0..2) {
            activeSubTab = initialSubTab
            onConsumeInitialSubTab()
        }
    }

    val activeCategories = state.config.categories.count { it.enabled }
    val totalPlugins = state.config.categories.sumOf { it.features.size }
    val installedStoreCount = state.storePlugins.count { it.status != PluginInstallStatus.NOT_INSTALLED }

    if (showAddEditDialog) {
        EnvVariableEditDialog(
            initialEntry = editingEntry,
            detectedKeys = state.envSnapshot.detectedKeys,
            existingKeys = state.envSnapshot.entries.map { it.key }.toSet(),
            engineRunning = state.engineStatus.engineRunning,
            onDismiss = {
                showAddEditDialog = false
                editingEntry = null
            },
            onSave = { k, v, restart ->
                onSaveEnvVar(k, v, restart)
                showAddEditDialog = false
                editingEntry = null
            }
        )
    }

    pendingDeleteEntry?.let { entry ->
        EnvDeleteConfirmDialog(
            entry = entry,
            onDismiss = { pendingDeleteEntry = null },
            onConfirm = {
                onDeleteEnvVar(entry.key)
                pendingDeleteEntry = null
            }
        )
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            ScreenHeader(
                title = "MODULES",
                subtitle = when (activeSubTab) {
                    0 -> if (state.storageStats.isBotSetup) "$totalPlugins SCANNED • plugins/ & commands/" else "WAITING FOR LAZY SETUP"
                    1 -> "plugins-manifest.json • LAZY SINGLE-FILE INSTALL"
                    else -> "nancy-bot/.env • LIVE HOT-RELOAD SYNC"
                },
                trailing = {
                    StatusPill(
                        label = when (activeSubTab) {
                            0 -> "$activeCategories/${state.config.categories.size} ON"
                            1 -> "$installedStoreCount/${state.storePlugins.size} STORE"
                            else -> "${state.envSnapshot.entries.size} VARS"
                        },
                        active = when (activeSubTab) {
                            0 -> state.engineStatus.engineRunning && state.storageStats.isBotSetup
                            1 -> installedStoreCount > 0
                            else -> state.storageStats.isBotSetup
                        }
                    )
                }
            )
        }

        // Top Segmented Switch: Toggles | Store | .env
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf("Toggles", "Store", ".env").forEachIndexed { idx, label ->
                    val selected = activeSubTab == idx
                    Surface(
                        onClick = { activeSubTab = idx },
                        shape = RoundedCornerShape(10.dp),
                        color = if (selected) BotLimeDim else BotCard,
                        border = BorderStroke(1.dp, if (selected) BotLime else BotBorder),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("modules_subtab_$idx")
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelLarge,
                                color = if (selected) BotLime else BotTextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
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
                        Icon(
                            imageVector = Icons.Filled.Extension,
                            contentDescription = null,
                            tint = BotTextMuted,
                            modifier = Modifier.size(34.dp)
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = "Nancy-Bot workspace not initialized",
                            style = MaterialTheme.typography.titleMedium,
                            color = BotWhite
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Tap Setup Bot on Dashboard to clone plugins/, organize commands/<category>/, and enable Plugin Store.",
                            style = MaterialTheme.typography.bodySmall,
                            color = BotTextSecondary
                        )
                        Spacer(modifier = Modifier.height(14.dp))
                        Button(
                            onClick = onGoToDashboard,
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = BotLime,
                                contentColor = BotBlack
                            ),
                            modifier = Modifier.height(48.dp)
                        ) {
                            Text("Go to Setup Bot", style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
            }
        } else if (activeSubTab == 0) {
            items(state.config.categories, key = { it.key }) { category ->
                CategoryBentoCard(
                    category = category,
                    onToggleCategory = { onToggleCategory(category.key, it) },
                    onToggleFeature = { featureKey, enabled ->
                        onToggleFeature(category.key, featureKey, enabled)
                    }
                )
            }
        } else if (activeSubTab == 2) {
            envEditorSection(
                state = state,
                envMode = envMode,
                onEnvModeChange = {
                    if (it == 1) rawDraft = state.envSnapshot.rawText
                    envMode = it
                },
                searchQuery = envSearchQuery,
                onSearchQueryChange = { envSearchQuery = it },
                filterTab = envFilterTab,
                onFilterTabChange = { envFilterTab = it },
                maskCopySecrets = maskCopySecrets,
                onMaskCopyChange = { maskCopySecrets = it },
                revealedKeys = revealedSecretKeys,
                rawDraft = rawDraft,
                onRawDraftChange = { rawDraft = it },
                onOpenAddDialog = {
                    editingEntry = null
                    showAddEditDialog = true
                },
                onOpenEditDialog = { entry ->
                    editingEntry = entry
                    showAddEditDialog = true
                },
                onRequestDelete = { entry -> pendingDeleteEntry = entry },
                onToggleBoolean = { entry, checked ->
                    onSaveEnvVar(entry.key, checked.toString(), false)
                },
                onSaveRaw = onSaveRawEnv,
                onRestoreBackup = onRestoreEnvBackup,
                onCopyRawText = { raw, mask ->
                    val text = EnvFileManager.exportTextForClipboard(raw, mask)
                    clipboardManager.setText(AnnotatedString(text))
                    onEnvCopyFeedback(if (mask) "Copied .env with masked secrets" else "Copied raw .env")
                }
            )
        } else {
            // Plugin Download Panel Header Card (Manifest Fetcher)
            item {
                BentoCard {
                    Text(
                        text = "Modular Plugin Manifest",
                        style = MaterialTheme.typography.titleMedium,
                        color = BotWhite
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Downloads ONLY the selected .js module into commands/<category>/ and hot-reloads PluginLoader.js.",
                        style = MaterialTheme.typography.bodySmall,
                        color = BotTextSecondary
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = remoteUrlInput,
                            onValueChange = { remoteUrlInput = it },
                            placeholder = {
                                Text("Optional HTTPS manifest URL...", color = BotTextMuted)
                            },
                            singleLine = true,
                            shape = RoundedCornerShape(10.dp),
                            textStyle = MaterialTheme.typography.bodySmall.copy(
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
                                .weight(1f)
                                .testTag("manifest_url_input")
                        )
                        OutlinedButton(
                            onClick = { onRefreshManifest(remoteUrlInput.ifBlank { null }) },
                            enabled = !state.isLoadingStore,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, BotBorder),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = BotCardElevated,
                                contentColor = BotLime
                            ),
                            modifier = Modifier
                                .height(52.dp)
                                .testTag("refresh_manifest_button")
                        ) {
                            if (state.isLoadingStore) {
                                CircularProgressIndicator(color = BotLime, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
                            } else {
                                Icon(Icons.Filled.Refresh, contentDescription = "Sync manifest", modifier = Modifier.size(18.dp))
                            }
                        }
                    }

                    state.storeError?.let { err ->
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(err, style = MaterialTheme.typography.bodySmall, color = LogErrorColor)
                    }
                }
            }

            items(state.storePlugins, key = { it.id }) { plugin ->
                StorePluginCard(
                    plugin = plugin,
                    isBusy = state.busyStorePluginId == plugin.id,
                    globalBusy = state.busyStorePluginId != null,
                    onInstallOrUpdate = { onInstallStorePlugin(plugin) },
                    onRemove = { onRemoveStorePlugin(plugin) }
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StorePluginCard(
    plugin: StorePluginItem,
    isBusy: Boolean,
    globalBusy: Boolean,
    onInstallOrUpdate: () -> Unit,
    onRemove: () -> Unit
) {
    val installed = plugin.status != PluginInstallStatus.NOT_INSTALLED
    val updateAvailable = plugin.status == PluginInstallStatus.UPDATE_AVAILABLE

    BentoCard(highlighted = installed) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = if (installed) BotLimeDim else BotCardElevated,
                modifier = Modifier.size(40.dp)
            ) {
                Icon(
                    imageVector = categoryIcon(plugin.category),
                    contentDescription = plugin.category,
                    tint = if (installed) BotLime else BotTextSecondary,
                    modifier = Modifier.padding(9.dp)
                )
            }

            Spacer(modifier = Modifier.width(12.dp))

            Column(modifier = Modifier.weight(1f)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = plugin.name,
                        style = MaterialTheme.typography.titleMedium,
                        color = BotWhite
                    )
                    Surface(shape = RoundedCornerShape(6.dp), color = BotCardElevated) {
                        Text(
                            text = "v${plugin.version}",
                            fontFamily = JetBrainsMonoFontFamily,
                            style = TextStyle(fontSize = 10.sp, fontFeatureSettings = "tnum"),
                            color = if (updateAvailable) LogWarnColor else BotLime,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                    if (installed && !updateAvailable) {
                        Icon(Icons.Filled.CheckCircle, contentDescription = "Installed", tint = BotLime, modifier = Modifier.size(14.dp))
                    }
                }
                Text(
                    text = "${plugin.category} • ${plugin.sizeKb} KB • commands/${plugin.category}/${plugin.fileName}",
                    fontFamily = JetBrainsMonoFontFamily,
                    style = TextStyle(fontSize = 11.sp, fontFeatureSettings = "tnum"),
                    color = BotTextSecondary
                )
            }
        }

        Spacer(modifier = Modifier.height(8.dp))
        Text(
            text = plugin.description,
            style = MaterialTheme.typography.bodySmall,
            color = BotTextSecondary
        )

        Spacer(modifier = Modifier.height(8.dp))
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            plugin.commands.forEach { cmd ->
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = BotCardElevated,
                    border = BorderStroke(1.dp, BotBorder)
                ) {
                    Text(
                        text = ".$cmd",
                        fontFamily = JetBrainsMonoFontFamily,
                        style = MaterialTheme.typography.labelSmall,
                        color = BotLime,
                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                    )
                }
            }
            plugin.requiredPackages.forEach { pkg ->
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = BotBlack,
                    border = BorderStroke(1.dp, BotBorder)
                ) {
                    Text(
                        text = "npm:$pkg",
                        fontFamily = JetBrainsMonoFontFamily,
                        style = MaterialTheme.typography.labelSmall,
                        color = BotTextMuted,
                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                    )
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
                onClick = onInstallOrUpdate,
                enabled = !globalBusy && (!installed || updateAvailable),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (updateAvailable) LogWarnColor else BotLime,
                    contentColor = BotBlack,
                    disabledContainerColor = BotCardElevated,
                    disabledContentColor = BotTextMuted
                ),
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .testTag("store_install_${plugin.id}")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(color = BotLime, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
                } else {
                    Icon(
                        imageVector = if (updateAvailable) Icons.Filled.Update else Icons.Filled.Download,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = when {
                            updateAvailable -> "Update v${plugin.version}"
                            installed -> "Installed"
                            else -> "Install"
                        },
                        style = MaterialTheme.typography.labelLarge
                    )
                }
            }

            if (installed) {
                OutlinedButton(
                    onClick = onRemove,
                    enabled = !globalBusy,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, LogErrorColor.copy(alpha = 0.6f)),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = LogErrorColor),
                    modifier = Modifier
                        .height(48.dp)
                        .testTag("store_remove_${plugin.id}")
                ) {
                    Icon(Icons.Filled.DeleteOutline, contentDescription = "Remove plugin", modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Remove", style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@Composable
private fun CategoryBentoCard(
    category: FeatureCategory,
    onToggleCategory: (Boolean) -> Unit,
    onToggleFeature: (String, Boolean) -> Unit
) {
    var expanded by remember(category.key) { mutableStateOf(false) }
    val activeSubCount = category.features.count { it.enabled }

    BentoCard(highlighted = category.enabled) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = if (category.enabled) BotLimeDim else BotCardElevated,
                modifier = Modifier.size(38.dp)
            ) {
                Icon(
                    imageVector = categoryIcon(category.key),
                    contentDescription = category.title,
                    tint = if (category.enabled) BotLime else BotTextSecondary,
                    modifier = Modifier.padding(8.dp)
                )
            }

            Spacer(modifier = Modifier.width(12.dp))

            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = category.title,
                        style = MaterialTheme.typography.titleMedium,
                        color = BotWhite
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = BotCardElevated
                    ) {
                        Text(
                            text = "$activeSubCount/${category.features.size}",
                            fontFamily = JetBrainsMonoFontFamily,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (category.enabled) BotLime else BotTextMuted,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }
                Text(
                    text = category.subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = BotTextSecondary
                )
            }

            BotSwitch(
                checked = category.enabled,
                onCheckedChange = onToggleCategory,
                modifier = Modifier.testTag("category_switch_${category.key}")
            )

            IconButton(
                onClick = { expanded = !expanded },
                modifier = Modifier.testTag("expand_category_${category.key}")
            ) {
                Icon(
                    imageVector = if (expanded) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                    contentDescription = if (expanded) "Collapse ${category.title}" else "Expand ${category.title}",
                    tint = BotTextSecondary,
                    modifier = Modifier.size(20.dp)
                )
            }
        }

        AnimatedVisibility(visible = expanded) {
            Column(modifier = Modifier.padding(top = 10.dp)) {
                HorizontalDivider(color = BotBorderSubtle)
                Spacer(modifier = Modifier.height(4.dp))
                category.features.forEachIndexed { index, feature ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 5.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = feature.label,
                                fontFamily = JetBrainsMonoFontFamily,
                                style = MaterialTheme.typography.bodyMedium,
                                color = if (category.enabled) BotWhite else BotTextSecondary
                            )
                            Text(
                                text = feature.description,
                                fontFamily = JetBrainsMonoFontFamily,
                                style = MaterialTheme.typography.labelSmall,
                                color = BotTextMuted
                            )
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        BotSwitch(
                            checked = feature.enabled,
                            onCheckedChange = { onToggleFeature(feature.key, it) },
                            modifier = Modifier.testTag("feature_switch_${category.key}_${feature.key}")
                        )
                    }
                    if (index < category.features.lastIndex) {
                        HorizontalDivider(color = BotBorderSubtle.copy(alpha = 0.6f))
                    }
                }
            }
        }
    }
}

private fun categoryIcon(key: String): ImageVector {
    return when (key.lowercase()) {
        "admin", "owner" -> Icons.Filled.AdminPanelSettings
        "group", "groups" -> Icons.Filled.Groups
        "media" -> Icons.Filled.Image
        "ai" -> Icons.Filled.AutoAwesome
        "developer" -> Icons.Filled.Code
        "downloader" -> Icons.Filled.CloudDownload
        "fun" -> Icons.Filled.SportsEsports
        "search", "stalk" -> Icons.Filled.Search
        "moderation" -> Icons.Filled.Shield
        "utility", "utilities" -> Icons.Filled.Build
        "autoreplies" -> Icons.Filled.Forum
        "vault" -> Icons.Filled.Lock
        else -> Icons.Filled.Extension
    }
}
