package com.example

import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Extension
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.Extension
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Terminal
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.example.ui.screens.ConsoleScreen
import com.example.ui.screens.DashboardScreen
import com.example.ui.screens.PackagesScreen
import com.example.ui.screens.StorageScreen
import com.example.ui.screens.TogglesScreen
import com.example.ui.screens.VaultScreen
import com.example.ui.theme.BotBlack
import com.example.ui.theme.BotBorder
import com.example.ui.theme.BotCard
import com.example.ui.theme.BotCardElevated
import com.example.ui.theme.BotEngineTheme
import com.example.ui.theme.BotLime
import com.example.ui.theme.BotLimeDim
import com.example.ui.theme.BotTextSecondary
import com.example.ui.theme.BotWhite
import com.example.viewmodel.BotViewModel

const val ROUTE_DASHBOARD = "dashboard"
const val ROUTE_TOGGLES = "toggles"
const val ROUTE_VAULT = "vault"
const val ROUTE_CONSOLE = "console"
const val ROUTE_PACKAGES = "packages"
const val ROUTE_STORAGE = "storage"

private data class NavTab(
    val route: String,
    val labelRes: Int,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector,
    val testTag: String
)

private val NAV_TABS = listOf(
    NavTab(
        route = ROUTE_DASHBOARD,
        labelRes = R.string.nav_dashboard,
        selectedIcon = Icons.Filled.Dashboard,
        unselectedIcon = Icons.Outlined.Dashboard,
        testTag = "nav_dashboard"
    ),
    NavTab(
        route = ROUTE_TOGGLES,
        labelRes = R.string.nav_toggles,
        selectedIcon = Icons.Filled.Tune,
        unselectedIcon = Icons.Outlined.Tune,
        testTag = "nav_toggles"
    ),
    NavTab(
        route = ROUTE_VAULT,
        labelRes = R.string.nav_vault,
        selectedIcon = Icons.Filled.Lock,
        unselectedIcon = Icons.Outlined.Lock,
        testTag = "nav_vault"
    ),
    NavTab(
        route = ROUTE_CONSOLE,
        labelRes = R.string.nav_console,
        selectedIcon = Icons.Filled.Terminal,
        unselectedIcon = Icons.Outlined.Terminal,
        testTag = "nav_console"
    ),
    NavTab(
        route = ROUTE_PACKAGES,
        labelRes = R.string.nav_packages,
        selectedIcon = Icons.Filled.Extension,
        unselectedIcon = Icons.Outlined.Extension,
        testTag = "nav_packages"
    )
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        com.example.service.CrashLogger.installUncaughtExceptionHandler(applicationContext)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.BLACK),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.BLACK)
        )
        setContent {
            BotEngineTheme {
                BotEngineApp()
            }
        }
    }
}

@Composable
fun BotEngineApp(
    viewModel: BotViewModel = viewModel()
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val navController = rememberNavController()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentDestination = backStackEntry?.destination
    val snackbarHostState = remember { SnackbarHostState() }
    var modulesSubTabRequest by remember { mutableIntStateOf(-1) }

    LaunchedEffect(state.actionFeedback) {
        val msg = state.actionFeedback
        if (msg != null) {
            snackbarHostState.showSnackbar(msg)
            viewModel.dismissFeedback()
        }
    }

    val navigateTo: (String) -> Unit = { route ->
        navController.navigate(route) {
            popUpTo(navController.graph.findStartDestination().id) {
                saveState = true
            }
            launchSingleTop = true
            restoreState = true
        }
    }

    val openEnvEditor: () -> Unit = {
        viewModel.refreshEnv()
        modulesSubTabRequest = 2
        navigateTo(ROUTE_TOGGLES)
    }

    val openStorageReview: () -> Unit = {
        viewModel.refreshStorageBreakdown()
        navController.navigate(ROUTE_STORAGE) {
            launchSingleTop = true
        }
    }

    val showNavBars = currentDestination?.route != ROUTE_STORAGE

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(BotBlack)
    ) {
        val useRail = maxWidth >= 600.dp

        Scaffold(
            modifier = Modifier.fillMaxSize(),
            containerColor = BotBlack,
            contentWindowInsets = WindowInsets.safeDrawing,
            snackbarHost = {
                SnackbarHost(hostState = snackbarHostState) { data ->
                    Snackbar(
                        snackbarData = data,
                        containerColor = BotCardElevated,
                        contentColor = BotWhite,
                        actionColor = BotLime
                    )
                }
            },
            bottomBar = {
                if (!useRail && showNavBars) {
                    Column {
                        HorizontalDivider(color = BotBorder)
                        NavigationBar(
                            containerColor = BotBlack,
                            contentColor = BotWhite
                        ) {
                            NAV_TABS.forEach { tab ->
                                val selected = currentDestination?.hierarchy?.any {
                                    it.route == tab.route
                                } == true
                                NavigationBarItem(
                                    selected = selected,
                                    onClick = { navigateTo(tab.route) },
                                    icon = {
                                        Icon(
                                            imageVector = if (selected) tab.selectedIcon else tab.unselectedIcon,
                                            contentDescription = stringResource(tab.labelRes)
                                        )
                                    },
                                    label = {
                                        Text(
                                            text = stringResource(tab.labelRes),
                                            style = MaterialTheme.typography.labelSmall,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    },
                                    colors = NavigationBarItemDefaults.colors(
                                        selectedIconColor = BotLime,
                                        selectedTextColor = BotLime,
                                        indicatorColor = BotLimeDim,
                                        unselectedIconColor = BotTextSecondary,
                                        unselectedTextColor = BotTextSecondary
                                    ),
                                    modifier = Modifier.testTag(tab.testTag)
                                )
                            }
                        }
                    }
                }
            }
        ) { innerPadding ->
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                if (useRail && showNavBars) {
                    NavigationRail(
                        containerColor = BotCard,
                        contentColor = BotWhite,
                        modifier = Modifier.fillMaxHeight()
                    ) {
                        NAV_TABS.forEach { tab ->
                            val selected = currentDestination?.hierarchy?.any {
                                it.route == tab.route
                            } == true
                            NavigationRailItem(
                                selected = selected,
                                onClick = { navigateTo(tab.route) },
                                icon = {
                                    Icon(
                                        imageVector = if (selected) tab.selectedIcon else tab.unselectedIcon,
                                        contentDescription = stringResource(tab.labelRes)
                                    )
                                },
                                label = {
                                    Text(
                                        text = stringResource(tab.labelRes),
                                        style = MaterialTheme.typography.labelSmall
                                    )
                                },
                                colors = NavigationRailItemDefaults.colors(
                                    selectedIconColor = BotLime,
                                    selectedTextColor = BotLime,
                                    indicatorColor = BotLimeDim,
                                    unselectedIconColor = BotTextSecondary,
                                    unselectedTextColor = BotTextSecondary
                                ),
                                modifier = Modifier.testTag(tab.testTag)
                            )
                        }
                    }
                    VerticalDivider(color = BotBorder)
                }

                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.TopCenter
                ) {
                    NavHost(
                        navController = navController,
                        startDestination = ROUTE_DASHBOARD,
                        modifier = Modifier
                            .fillMaxWidth()
                            .widthIn(max = 760.dp)
                    ) {
                        composable(ROUTE_DASHBOARD) {
                            DashboardScreen(
                                state = state,
                                onModeChange = viewModel::setExecutionMode,
                                onAutoSetupAndStart = viewModel::autoSetupAndStart,
                                onSetupBot = viewModel::setupBot,
                                onDownloadBootstrap = viewModel::downloadTerminalBootstrap,
                                onToggleEngine = viewModel::toggleEngine,
                                onToggleTermuxBridge = viewModel::toggleTermuxBridge,
                                onRequestQr = viewModel::requestQrCode,
                                onRequestPairingCode = viewModel::requestPairingCode,
                                onDisconnectWhatsApp = viewModel::disconnectWhatsApp,
                                onCopyText = { _, msg -> viewModel.showTransientMessage(msg) },
                                onProfileChange = { name, prefix, owner, autoRead, antiDelete ->
                                    viewModel.updateProfileDraft(
                                        botName = name,
                                        prefix = prefix,
                                        ownerNumber = owner,
                                        autoRead = autoRead,
                                        antiDelete = antiDelete
                                    )
                                },
                                onSaveProfile = viewModel::saveProfile,
                                onBatteryRefresh = viewModel::refreshBatteryOptimizationState,
                                onOpenStorage = openStorageReview,
                                onOpenEnvEditor = openEnvEditor,
                                onOpenConsole = { navigateTo(ROUTE_CONSOLE) },
                                onDismissCrashLog = viewModel::dismissCrashLog,
                                onUpdateUrlChange = viewModel::updateApkUrlInput,
                                onCheckUpdates = { viewModel.checkAppUpdates(silent = false) },
                                onAutoUpdate = viewModel::startAutoUpdate,
                                onInstallDownloadedApk = viewModel::installDownloadedApk,
                                onRefreshInstallPermission = viewModel::refreshInstallPermissionState,
                                onConsumeInstallPermissionPrompt = viewModel::consumeInstallPermissionPrompt,
                                onViewNodeLog = viewModel::openNodeLogViewer,
                                onResetEngineState = viewModel::resetEngineState,
                                onDismissNodeLogDialog = viewModel::dismissNodeLogViewer
                            )
                        }
                        composable(ROUTE_TOGGLES) {
                            TogglesScreen(
                                state = state,
                                initialSubTab = if (modulesSubTabRequest in 0..2) modulesSubTabRequest else 0,
                                onConsumeInitialSubTab = { modulesSubTabRequest = -1 },
                                onToggleCategory = viewModel::toggleCategory,
                                onToggleFeature = viewModel::toggleFeature,
                                onRefreshManifest = viewModel::loadPluginStore,
                                onInstallStorePlugin = viewModel::installOrUpdateStorePlugin,
                                onRemoveStorePlugin = viewModel::removeStorePlugin,
                                onSaveEnvVar = viewModel::saveEnvVar,
                                onSaveRawEnv = viewModel::saveRawEnv,
                                onDeleteEnvVar = viewModel::deleteEnvVar,
                                onRestoreEnvBackup = viewModel::restoreEnvBackup,
                                onEnvCopyFeedback = viewModel::showTransientMessage,
                                onGoToDashboard = { navigateTo(ROUTE_DASHBOARD) }
                            )
                        }
                        composable(ROUTE_VAULT) {
                            VaultScreen(
                                state = state,
                                onPreviewItem = viewModel::openVaultPreview,
                                onClosePreview = viewModel::closeVaultPreview,
                                onExportItem = viewModel::exportVaultItemToDevice,
                                onDeleteItem = viewModel::deleteVaultItem,
                                onSaveNote = viewModel::saveVaultNote,
                                onDeleteNote = viewModel::deleteVaultNote,
                                onToggleVaultSettings = viewModel::updateVaultSettings,
                                onOpenStorage = openStorageReview,
                                onGoToDashboard = { navigateTo(ROUTE_DASHBOARD) }
                            )
                        }
                        composable(ROUTE_CONSOLE) {
                            ConsoleScreen(
                                state = state,
                                onRunCommand = viewModel::runTerminalCommand,
                                onSendInterrupt = viewModel::sendTerminalInterrupt,
                                onClearTerminal = viewModel::clearTerminalScreen,
                                onRestartShell = viewModel::restartTerminalShell,
                                onCopyFeedback = viewModel::showTransientMessage,
                                onQuickSetupClone = viewModel::quickCloneNancyBot,
                                onQuickInstallPackages = viewModel::quickInstallPackages,
                                onQuickStartBot = viewModel::quickStartBotInConsole
                            )
                        }
                        composable(ROUTE_PACKAGES) {
                            PackagesScreen(
                                state = state,
                                onInstallPackage = viewModel::installNpmPackage,
                                onRemovePackage = viewModel::removeNpmPackage,
                                onGoToDashboard = { navigateTo(ROUTE_DASHBOARD) }
                            )
                        }
                        composable(ROUTE_STORAGE) {
                            StorageScreen(
                                state = state,
                                onBack = { navController.popBackStack() },
                                onRefresh = viewModel::refreshStorageBreakdown,
                                onPurgeTarget = viewModel::purgeStorage
                            )
                        }
                    }
                }
            }
        }
    }
}
