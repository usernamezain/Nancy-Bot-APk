package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Extension
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.model.InstalledPackage
import com.example.ui.components.BentoCard
import com.example.ui.components.ScreenHeader
import com.example.ui.components.StatusPill
import com.example.ui.theme.BotBlack
import com.example.ui.theme.BotBorder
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
fun PackagesScreen(
    state: BotUiState,
    onInstallPackage: (String) -> Unit,
    onRemovePackage: (String) -> Unit,
    onGoToDashboard: () -> Unit,
    modifier: Modifier = Modifier
) {
    var packageInput by remember { mutableStateOf("") }
    val onDiskCount = state.packages.count { it.installedOnDisk }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            ScreenHeader(
                title = "PACKAGES",
                subtitle = "registry.npmjs.org -> nancy-bot/node_modules/",
                trailing = {
                    StatusPill(
                        label = "$onDiskCount/${state.packages.size} ON DISK",
                        active = onDiskCount > 0
                    )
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
                        Icon(
                            imageVector = Icons.Filled.Inventory2,
                            contentDescription = null,
                            tint = BotTextMuted,
                            modifier = Modifier.size(34.dp)
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = "No node_modules installed (Lazy Setup)",
                            style = MaterialTheme.typography.titleMedium,
                            color = BotWhite
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Tap Setup Bot on Dashboard first to clone Nancy-Bot's package.json.",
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
        } else {
            item {
                BentoCard(highlighted = state.isInstallingPackage) {
                    Text(
                        text = "On-Device NPM Tarball Installer",
                        style = MaterialTheme.typography.titleMedium,
                        color = BotWhite
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Fetches .tgz from registry.npmjs.org directly into filesDir/nancy-bot/node_modules/. Blocks native C++/node-gyp addons cleanly.",
                        style = MaterialTheme.typography.bodySmall,
                        color = BotTextSecondary
                    )

                    Spacer(modifier = Modifier.height(12.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = packageInput,
                            onValueChange = { packageInput = it },
                            placeholder = {
                                Text("axios, jimp, cheerio...", color = BotTextMuted)
                            },
                            singleLine = true,
                            enabled = !state.isInstallingPackage,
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
                                .weight(1f)
                                .testTag("package_name_input")
                        )

                        Button(
                            onClick = { onInstallPackage(packageInput) },
                            enabled = !state.isInstallingPackage,
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = BotLime,
                                contentColor = BotBlack,
                                disabledContainerColor = BotCardElevated,
                                disabledContentColor = BotTextMuted
                            ),
                            modifier = Modifier
                                .height(54.dp)
                                .testTag("install_package_button")
                        ) {
                            if (state.isInstallingPackage && state.installingPackageName == packageInput.trim()) {
                                CircularProgressIndicator(
                                    color = BotLime,
                                    strokeWidth = 2.dp,
                                    modifier = Modifier.size(18.dp)
                                )
                            } else {
                                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Install", style = MaterialTheme.typography.labelLarge)
                            }
                        }
                    }

                    state.packageStatusMessage?.let { msg ->
                        val isWarn = msg.contains("Native C++ addon", ignoreCase = true)
                        val bannerColor = when {
                            isWarn -> LogWarnColor
                            state.isPackageError -> LogErrorColor
                            else -> BotLime
                        }
                        Spacer(modifier = Modifier.height(10.dp))
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = bannerColor.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, bannerColor.copy(alpha = 0.45f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = msg,
                                style = MaterialTheme.typography.bodySmall,
                                fontFamily = JetBrainsMonoFontFamily,
                                color = bannerColor,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }
                }
            }

            item {
                Text(
                    text = "NANCY-BOT PACKAGE.JSON (${state.packages.size} DEPENDENCIES)",
                    style = MaterialTheme.typography.labelMedium,
                    color = BotTextSecondary,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }

            items(state.packages, key = { it.name }) { pkg ->
                NancyDependencyCard(
                    pkg = pkg,
                    isBusy = state.isInstallingPackage && state.installingPackageName == pkg.name,
                    globalBusy = state.isInstallingPackage,
                    onInstallOrReinstall = { onInstallPackage(pkg.name) },
                    onRemove = { onRemovePackage(pkg.name) }
                )
            }
        }
    }
}

@Composable
private fun NancyDependencyCard(
    pkg: InstalledPackage,
    isBusy: Boolean,
    globalBusy: Boolean,
    onInstallOrReinstall: () -> Unit,
    onRemove: () -> Unit
) {
    BentoCard(highlighted = pkg.installedOnDisk) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = if (pkg.installedOnDisk) BotLimeDim else BotCardElevated,
                modifier = Modifier.size(38.dp)
            ) {
                Icon(
                    imageVector = Icons.Filled.Extension,
                    contentDescription = pkg.name,
                    tint = if (pkg.installedOnDisk) BotLime else BotTextMuted,
                    modifier = Modifier.padding(8.dp)
                )
            }

            Spacer(modifier = Modifier.width(12.dp))

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = pkg.name,
                    fontFamily = JetBrainsMonoFontFamily,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = BotWhite
                )
                Spacer(modifier = Modifier.height(2.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = pkg.version,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (pkg.installedOnDisk) BotLime else BotTextSecondary
                    )
                    Text(text = "•", style = MaterialTheme.typography.labelSmall, color = BotTextMuted)
                    Text(
                        text = if (pkg.installedOnDisk) "${pkg.sizeKb} KB" else "Not installed",
                        style = MaterialTheme.typography.labelSmall,
                        color = BotTextSecondary
                    )
                    if (pkg.installedOnDisk) {
                        Icon(
                            imageVector = Icons.Filled.CheckCircle,
                            contentDescription = "On disk",
                            tint = BotLime,
                            modifier = Modifier.size(13.dp)
                        )
                    }
                }
            }

            if (isBusy) {
                CircularProgressIndicator(
                    color = BotLime,
                    strokeWidth = 2.dp,
                    modifier = Modifier
                        .padding(horizontal = 10.dp)
                        .size(20.dp)
                )
            } else {
                OutlinedButton(
                    onClick = onInstallOrReinstall,
                    enabled = !globalBusy,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, if (pkg.installedOnDisk) BotBorder else BotLime.copy(alpha = 0.5f)),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = if (pkg.installedOnDisk) BotWhite else BotLime
                    ),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                    modifier = Modifier
                        .height(48.dp)
                        .testTag("install_pkg_${pkg.name}")
                ) {
                    Icon(
                        imageVector = if (pkg.installedOnDisk) Icons.Filled.Refresh else Icons.Filled.Download,
                        contentDescription = if (pkg.installedOnDisk) "Reinstall ${pkg.name}" else "Install ${pkg.name}",
                        modifier = Modifier.size(15.dp)
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = if (pkg.installedOnDisk) "Reinstall" else "Install",
                        style = MaterialTheme.typography.labelSmall
                    )
                }

                if (pkg.installedOnDisk) {
                    IconButton(
                        onClick = onRemove,
                        enabled = !globalBusy,
                        modifier = Modifier.testTag("remove_package_${pkg.name}")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.DeleteOutline,
                            contentDescription = "Remove ${pkg.name}",
                            tint = LogErrorColor,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
            }
        }
    }
}
