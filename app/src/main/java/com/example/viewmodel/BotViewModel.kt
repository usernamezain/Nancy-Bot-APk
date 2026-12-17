package com.example.viewmodel

import android.app.Application
import android.content.Context
import android.os.PowerManager
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.BotRepository
import com.example.model.AppUpdateState
import com.example.model.AppUpdateStatus
import com.example.model.AutoSetupState
import com.example.model.BotConfig
import com.example.model.BotProfile
import com.example.model.EngineStatus
import com.example.model.EnvEditorSnapshot
import com.example.model.ExecutionMode
import com.example.model.InstalledPackage
import com.example.model.LogEntry
import com.example.model.LogLevel
import com.example.model.StorageBreakdown
import com.example.model.StorageStats
import com.example.model.StorePluginItem
import com.example.model.VaultItem
import com.example.model.VaultNote
import com.example.model.VaultSettings
import com.example.model.WhatsAppAuthStatus
import com.example.service.BotServiceController
import com.example.service.BotSetupManager
import com.example.service.CrashLogger
import com.example.service.EnvFileManager
import com.example.service.InstallPermissionRequiredException
import com.example.service.LocalBotServer
import com.example.service.NodeBridge
import com.example.service.NpmTarballInstaller
import com.example.service.PluginStoreManager
import com.example.service.TermuxBootstrapInstaller
import com.example.service.UpdateManager
import com.termux.terminal.TerminalSessionState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.WebSocket
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

data class VaultPreviewPayload(
    val item: VaultItem,
    val decryptedBytes: ByteArray
)

data class BotUiState(
    val executionMode: ExecutionMode = ExecutionMode.IN_APP,
    val storageStats: StorageStats = StorageStats(),
    val storageBreakdown: StorageBreakdown = StorageBreakdown(),
    val isSettingUpBot: Boolean = false,
    val isInstallingBootstrap: Boolean = false,
    val bootstrapError: String? = null,
    val autoSetupState: AutoSetupState = AutoSetupState(),
    val terminalState: TerminalSessionState = TerminalSessionState(),
    val termuxScript: String = BotSetupManager.buildTermuxScript(),
    val termuxBridgeConnected: Boolean = false,
    val bridgeUrl: String = BotRepository.BRIDGE_HTTP_URL,
    val isNativeNodeAvailable: Boolean = false,
    val engineStatus: EngineStatus = EngineStatus(),
    val authStatus: WhatsAppAuthStatus = WhatsAppAuthStatus(),
    val isRequestingAuth: Boolean = false,
    val authError: String? = null,
    val config: BotConfig = BotConfig(),
    val profileDraft: BotProfile = BotProfile(),
    val profileDirty: Boolean = false,
    val logs: List<LogEntry> = emptyList(),
    val wsConnected: Boolean = false,
    val packages: List<InstalledPackage> = emptyList(),
    val isInstallingPackage: Boolean = false,
    val installingPackageName: String? = null,
    val packageStatusMessage: String? = null,
    val isPackageError: Boolean = false,
    val storePlugins: List<StorePluginItem> = emptyList(),
    val isLoadingStore: Boolean = false,
    val busyStorePluginId: String? = null,
    val storeError: String? = null,
    val vaultItems: List<VaultItem> = emptyList(),
    val vaultNotes: List<VaultNote> = emptyList(),
    val activePreview: VaultPreviewPayload? = null,
    val isDecryptingPreview: Boolean = false,
    val envSnapshot: EnvEditorSnapshot = EnvEditorSnapshot(),
    val isSavingEnv: Boolean = false,
    val envError: String? = null,
    val actionFeedback: String? = null,
    val isBatteryExempt: Boolean = false,
    val lastCrashLog: String? = null,
    val appUpdateState: AppUpdateState = AppUpdateState(),
    val pendingInstallPermissionPrompt: Boolean = false,
    val nodeLogDialogContent: String? = null
)

class BotViewModel(application: Application) : AndroidViewModel(application) {

    private val prefs = application.getSharedPreferences("bot_engine_prefs", Context.MODE_PRIVATE)
    private val repository = BotRepository(application)
    private val _uiState = MutableStateFlow(
        BotUiState(
            executionMode = if (prefs.getString("mode", "IN_APP") == "TERMUX") {
                ExecutionMode.TERMUX
            } else {
                ExecutionMode.IN_APP
            },
            isNativeNodeAvailable = BotServiceController.isNativeNodeAvailable(application)
        )
    )
    val uiState: StateFlow<BotUiState> = _uiState.asStateFlow()

    private var pollingJob: Job? = null
    private var logWebSocket: WebSocket? = null
    private val seenLogIds = HashSet<String>()
    private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.US)

    private var customUpdateUrlEdited: Boolean = false

    init {
        val recoveredCrash = CrashLogger.readLastCrashLog(application)
        val recoveredSetup = BotServiceController.recoverInterruptedSetup(application)
        val installedVersion = UpdateManager.readInstalledVersion(application)
        val canInstall = UpdateManager.canRequestPackageInstalls(application)
        _uiState.update {
            it.copy(
                lastCrashLog = recoveredCrash,
                autoSetupState = recoveredSetup ?: it.autoSetupState,
                appUpdateState = it.appUpdateState.copy(
                    installedVersionName = installedVersion.versionName,
                    installedVersionCode = installedVersion.versionCode,
                    canInstallPackages = canInstall
                )
            )
        }
        BotServiceController.onAutoSetupLog = { level, tag, msg ->
            appendLocalLog(level, tag, msg)
        }
        refreshBatteryOptimizationState()
        refreshStorageAndWorkspace()
        loadPluginStore()
        observeServiceLifecycle()
        observeAutoSetupState()
        observeServiceStartupError()
        observeTerminalSession()
        checkAppUpdates(silent = true)
        viewModelScope.launch(Dispatchers.IO) {
            BotServiceController.ensureShellStarted(application)
        }
    }

    private fun observeAutoSetupState() {
        val app = getApplication<Application>()
        var wasRunning = false
        viewModelScope.launch {
            BotServiceController.autoSetupState.collect { pipelineState ->
                val justFinished = wasRunning && !pipelineState.isRunning
                wasRunning = pipelineState.isRunning
                _uiState.update { it.copy(autoSetupState = pipelineState) }
                if (justFinished) {
                    val stats = BotSetupManager.readStorageStats(app)
                    val hasNode = BotServiceController.isNativeNodeAvailable(app)
                    val breakdown = repository.fetchStorageBreakdown(BotServiceController.serviceRunning.value)
                    _uiState.update {
                        it.copy(
                            storageStats = stats,
                            storageBreakdown = breakdown,
                            isNativeNodeAvailable = hasNode,
                            lastCrashLog = CrashLogger.readLastCrashLog(app) ?: it.lastCrashLog
                        )
                    }
                    if (stats.isBotSetup) {
                        repository.fetchConfig().onSuccess { cfg ->
                            _uiState.update {
                                it.copy(
                                    config = cfg,
                                    profileDraft = if (it.profileDirty) it.profileDraft else cfg.profile
                                )
                            }
                        }
                        repository.fetchPackages().onSuccess { pkgs ->
                            _uiState.update { it.copy(packages = pkgs) }
                        }
                        loadPluginStore()
                        refreshEnvInternal()
                        refreshVaultInternal()
                    }
                    val err = pipelineState.errorMessage
                    when {
                        !err.isNullOrBlank() -> showFeedback("Auto setup failed: $err")
                        pipelineState.previewNotice != null -> showFeedback(pipelineState.previewNotice)
                        pipelineState.progress >= 1f -> showFeedback("Nancy-Bot running on 127.0.0.1:3000")
                    }
                }
            }
        }
    }

    private fun observeServiceStartupError() {
        viewModelScope.launch {
            BotServiceController.startupError.collect { err ->
                if (!err.isNullOrBlank()) {
                    appendLocalLog(LogLevel.ERROR, "ENGINE", err)
                    showFeedback(err)
                }
            }
        }
    }

    private fun observeTerminalSession() {
        viewModelScope.launch {
            BotServiceController.terminalSession.state.collect { ts ->
                _uiState.update { it.copy(terminalState = ts) }
            }
        }
    }

    fun refreshBatteryOptimizationState() {
        val app = getApplication<Application>()
        val pm = app.getSystemService(Application.POWER_SERVICE) as PowerManager
        val exempt = pm.isIgnoringBatteryOptimizations(app.packageName)
        _uiState.update { it.copy(isBatteryExempt = exempt) }
    }

    // ── Native In-App Auto Update Manager ─────────────────────────────────────

    fun updateApkUrlInput(url: String) {
        customUpdateUrlEdited = url.trim() != UpdateManager.DEFAULT_APK_DOWNLOAD_URL
        _uiState.update {
            it.copy(
                appUpdateState = it.appUpdateState.copy(
                    downloadUrlInput = url,
                    errorMessage = null
                )
            )
        }
    }

    fun consumeInstallPermissionPrompt() {
        _uiState.update { it.copy(pendingInstallPermissionPrompt = false) }
    }

    fun refreshInstallPermissionState() {
        val app = getApplication<Application>()
        val allowed = UpdateManager.canRequestPackageInstalls(app)
        val current = _uiState.value.appUpdateState
        _uiState.update {
            it.copy(
                appUpdateState = current.copy(
                    canInstallPackages = allowed,
                    errorMessage = if (allowed && current.status == AppUpdateStatus.AWAITING_PERMISSION) null else current.errorMessage
                )
            )
        }
        if (allowed && current.status == AppUpdateStatus.AWAITING_PERMISSION && !current.downloadedApkPath.isNullOrBlank()) {
            installDownloadedApk()
        }
    }

    fun checkAppUpdates(silent: Boolean = false) {
        val app = getApplication<Application>()
        val currentStatus = _uiState.value.appUpdateState.status
        if (currentStatus == AppUpdateStatus.CHECKING || currentStatus == AppUpdateStatus.DOWNLOADING) {
            return
        }
        viewModelScope.launch(Dispatchers.IO) {
            val local = UpdateManager.readInstalledVersion(app)
            val canInstall = UpdateManager.canRequestPackageInstalls(app)
            if (!silent) {
                _uiState.update {
                    it.copy(
                        appUpdateState = it.appUpdateState.copy(
                            status = AppUpdateStatus.CHECKING,
                            installedVersionName = local.versionName,
                            installedVersionCode = local.versionCode,
                            canInstallPackages = canInstall,
                            errorMessage = null
                        )
                    )
                }
            }
            UpdateManager.checkForUpdates(app)
                .onSuccess { remote ->
                    _uiState.update { state ->
                        val nextUrl = if (!customUpdateUrlEdited && remote.assetUrl.isNotBlank()) {
                            remote.assetUrl
                        } else {
                            state.appUpdateState.downloadUrlInput
                        }
                        state.copy(
                            appUpdateState = state.appUpdateState.copy(
                                status = if (remote.updateAvailable) {
                                    AppUpdateStatus.UPDATE_AVAILABLE
                                } else {
                                    AppUpdateStatus.UP_TO_DATE
                                },
                                installedVersionName = local.versionName,
                                installedVersionCode = local.versionCode,
                                remoteTag = remote.tagName,
                                remoteReleaseName = remote.releaseName,
                                remoteVersionCode = remote.parsedVersionCode,
                                releaseNotes = remote.releaseNotes,
                                releasePublishedAt = remote.publishedAt,
                                remoteApkSizeBytes = remote.assetSizeBytes,
                                downloadUrlInput = nextUrl,
                                updateAvailable = remote.updateAvailable,
                                canInstallPackages = canInstall,
                                errorMessage = null
                            )
                        )
                    }
                    if (remote.updateAvailable) {
                        appendLocalLog(
                            LogLevel.INFO,
                            "UPDATE",
                            "New release available: ${remote.tagName} (${remote.releaseName})"
                        )
                        if (!silent) {
                            showFeedback("New version available: ${remote.tagName}")
                        }
                    } else if (!silent) {
                        showFeedback("BotEngine v${local.versionName} (${local.versionCode}) is up to date")
                    }
                }
                .onFailure { err ->
                    if (!silent) {
                        val msg = err.message ?: "Failed to check GitHub Releases"
                        _uiState.update {
                            it.copy(
                                appUpdateState = it.appUpdateState.copy(
                                    status = AppUpdateStatus.ERROR,
                                    errorMessage = msg
                                )
                            )
                        }
                        appendLocalLog(LogLevel.WARN, "UPDATE", msg)
                    }
                }
        }
    }

    fun startAutoUpdate() {
        val app = getApplication<Application>()
        val cur = _uiState.value.appUpdateState
        if (cur.status == AppUpdateStatus.DOWNLOADING) return
        val targetUrl = cur.downloadUrlInput.trim()
        if (targetUrl.isBlank()) {
            _uiState.update {
                it.copy(
                    appUpdateState = it.appUpdateState.copy(
                        status = AppUpdateStatus.ERROR,
                        errorMessage = "Enter a valid APK download URL."
                    )
                )
            }
            return
        }

        viewModelScope.launch(Dispatchers.IO) {
            appendLocalLog(LogLevel.SETUP, "UPDATE", "Downloading APK from $targetUrl ...")
            _uiState.update {
                it.copy(
                    appUpdateState = it.appUpdateState.copy(
                        status = AppUpdateStatus.DOWNLOADING,
                        downloadProgress = 0f,
                        bytesDownloaded = 0L,
                        totalBytes = it.appUpdateState.remoteApkSizeBytes,
                        errorMessage = null
                    )
                )
            }

            UpdateManager.downloadApk(
                context = app,
                downloadUrl = targetUrl,
                onProgress = { bytesRead, totalBytes, progress ->
                    val resolvedTotal = if (totalBytes > 0L) totalBytes else _uiState.value.appUpdateState.remoteApkSizeBytes
                    val resolvedFraction = if (resolvedTotal > 0L) {
                        (bytesRead.toFloat() / resolvedTotal.toFloat()).coerceIn(0f, 1f)
                    } else {
                        progress
                    }
                    _uiState.update {
                        it.copy(
                            appUpdateState = it.appUpdateState.copy(
                                status = AppUpdateStatus.DOWNLOADING,
                                bytesDownloaded = bytesRead,
                                totalBytes = resolvedTotal,
                                downloadProgress = resolvedFraction
                            )
                        )
                    }
                }
            ).onSuccess { apkFile ->
                appendLocalLog(
                    LogLevel.INFO,
                    "UPDATE",
                    "Downloaded ${BotSetupManager.formatBytes(apkFile.length())} to ${apkFile.absolutePath}"
                )
                _uiState.update {
                    it.copy(
                        appUpdateState = it.appUpdateState.copy(
                            status = AppUpdateStatus.DOWNLOADED,
                            downloadProgress = 1f,
                            bytesDownloaded = apkFile.length(),
                            totalBytes = apkFile.length(),
                            downloadedApkPath = apkFile.absolutePath,
                            canInstallPackages = UpdateManager.canRequestPackageInstalls(app),
                            errorMessage = null
                        )
                    )
                }
                installDownloadedApk()
            }.onFailure { err ->
                val msg = err.message ?: "APK download failed"
                appendLocalLog(LogLevel.ERROR, "UPDATE", msg)
                _uiState.update {
                    it.copy(
                        appUpdateState = it.appUpdateState.copy(
                            status = AppUpdateStatus.ERROR,
                            errorMessage = msg
                        )
                    )
                }
                showFeedback(msg)
            }
        }
    }

    fun installDownloadedApk() {
        val app = getApplication<Application>()
        val path = _uiState.value.appUpdateState.downloadedApkPath
        val apkFile = if (!path.isNullOrBlank()) {
            java.io.File(path)
        } else {
            UpdateManager.resolveUpdateApkFile(app)
        }

        val canInstall = UpdateManager.canRequestPackageInstalls(app)
        if (!canInstall) {
            _uiState.update {
                it.copy(
                    appUpdateState = it.appUpdateState.copy(
                        status = AppUpdateStatus.AWAITING_PERMISSION,
                        canInstallPackages = false,
                        downloadedApkPath = apkFile.absolutePath,
                        errorMessage = "Grant 'Install unknown apps' permission in Settings, then return to BotEngine."
                    ),
                    pendingInstallPermissionPrompt = true
                )
            }
            return
        }

        UpdateManager.launchPackageInstaller(app, apkFile)
            .onSuccess {
                appendLocalLog(LogLevel.INFO, "UPDATE", "Launched Android Package Installer for ${apkFile.name}")
                _uiState.update {
                    it.copy(
                        appUpdateState = it.appUpdateState.copy(
                            status = AppUpdateStatus.INSTALLING,
                            canInstallPackages = true,
                            errorMessage = null
                        )
                    )
                }
                showFeedback("Launching Android Package Installer...")
            }
            .onFailure { err ->
                if (err is InstallPermissionRequiredException) {
                    _uiState.update {
                        it.copy(
                            appUpdateState = it.appUpdateState.copy(
                                status = AppUpdateStatus.AWAITING_PERMISSION,
                                canInstallPackages = false,
                                errorMessage = err.message
                            ),
                            pendingInstallPermissionPrompt = true
                        )
                    }
                } else {
                    val msg = err.message ?: "Unable to open Package Installer"
                    _uiState.update {
                        it.copy(
                            appUpdateState = it.appUpdateState.copy(
                                status = AppUpdateStatus.ERROR,
                                errorMessage = msg
                            )
                        )
                    }
                    showFeedback(msg)
                }
            }
    }

    fun refreshStorageAndWorkspace() {
        val app = getApplication<Application>()
        viewModelScope.launch(Dispatchers.IO) {
            val stats = BotSetupManager.readStorageStats(app)
            val engineRunning = _uiState.value.engineStatus.engineRunning
            val breakdown = repository.fetchStorageBreakdown(engineRunning)
            _uiState.update { it.copy(storageStats = stats, storageBreakdown = breakdown) }
            if (stats.isBotSetup) {
                repository.fetchConfig().onSuccess { cfg ->
                    _uiState.update {
                        it.copy(
                            config = cfg,
                            profileDraft = if (it.profileDirty) it.profileDraft else cfg.profile
                        )
                    }
                }
                repository.fetchPackages().onSuccess { pkgs ->
                    _uiState.update { it.copy(packages = pkgs) }
                }
                refreshEnvInternal()
                refreshVaultInternal()
            }
        }
    }

    fun setExecutionMode(mode: ExecutionMode) {
        prefs.edit().putString("mode", mode.name).apply()
        _uiState.update { it.copy(executionMode = mode, authError = null) }
        appendLocalLog(LogLevel.INFO, "MODE", "Switched execution target to ${mode.label}")
    }

    fun setupBot(onTermuxLaunchRequested: ((String) -> Unit)? = null) {
        val app = getApplication<Application>()
        val currentMode = _uiState.value.executionMode

        if (currentMode == ExecutionMode.TERMUX) {
            val script = BotSetupManager.buildTermuxScript()
            val stats = BotSetupManager.readStorageStats(app)
            _uiState.update { it.copy(storageStats = stats, termuxScript = script) }
            appendLocalLog(
                LogLevel.DISK,
                "DISK",
                "Phone storage available: ${BotSetupManager.formatBytes(stats.availableStorageBytes)} | Termux clone target: ~/nancy-bot"
            )
            appendLocalLog(
                LogLevel.SETUP,
                "TERMUX",
                "Generated Termux setup script for github.com/usernamezain/Nancy-Bot"
            )
            onTermuxLaunchRequested?.invoke(script)
            return
        }

        if (_uiState.value.isSettingUpBot) return
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(isSettingUpBot = true) }
            val result = BotSetupManager.runLazySetupInApp(app) { level, tag, msg ->
                appendLocalLog(level, tag, msg)
                BotServiceController.terminalSession.appendLocalLine("[$tag] $msg")
            }
            result.onSuccess { stats ->
                val breakdown = repository.fetchStorageBreakdown(false)
                _uiState.update {
                    it.copy(
                        storageStats = stats,
                        storageBreakdown = breakdown,
                        isSettingUpBot = false
                    )
                }
                repository.fetchConfig().onSuccess { cfg ->
                    _uiState.update {
                        it.copy(
                            config = cfg,
                            profileDraft = cfg.profile,
                            profileDirty = false
                        )
                    }
                }
                repository.fetchPackages().onSuccess { pkgs ->
                    _uiState.update { it.copy(packages = pkgs) }
                }
                loadPluginStore()
                refreshEnvInternal()
                refreshVaultInternal()
                showFeedback("Nancy-Bot ready (${stats.pluginCount} plugins organized)")
            }.onFailure { err ->
                _uiState.update { it.copy(isSettingUpBot = false) }
                showFeedback("Setup failed: ${err.message}")
            }
        }
    }

    fun autoSetupAndStart() {
        val app = getApplication<Application>()
        if (BotServiceController.autoSetupState.value.isRunning) return
        BotServiceController.startAutoSetup(app)
    }

    fun openNodeLogViewer() {
        val app = getApplication<Application>()
        viewModelScope.launch(Dispatchers.IO) {
            val content = NodeBridge.readNodeOutputLog(app).ifBlank {
                "No native output recorded yet at ${NodeBridge.nodeOutputLogFile(app).absolutePath}.\nStart Nancy-Bot or run Auto Setup Step 5/5 to capture stdout/stderr."
            }
            _uiState.update { it.copy(nodeLogDialogContent = content) }
        }
    }

    fun dismissNodeLogViewer() {
        _uiState.update { it.copy(nodeLogDialogContent = null) }
    }

    fun resetEngineState() {
        val app = getApplication<Application>()
        BotServiceController.resetEngineState(app)
        val stats = BotSetupManager.readStorageStats(app)
        _uiState.update {
            it.copy(
                autoSetupState = AutoSetupState(),
                storageStats = stats,
                nodeLogDialogContent = null
            )
        }
        showFeedback("Engine state & crash counter reset")
    }

    fun dismissCrashLog() {
        val app = getApplication<Application>()
        CrashLogger.clearLastCrashLog(app)
        _uiState.update { it.copy(lastCrashLog = null) }
    }

    fun downloadTerminalBootstrap() {
        val app = getApplication<Application>()
        if (_uiState.value.isInstallingBootstrap) return
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(isInstallingBootstrap = true, bootstrapError = null) }
            BotServiceController.ensureShellStarted(app)
            val result = TermuxBootstrapInstaller.installBootstrap(app) { termLine ->
                BotServiceController.terminalSession.appendLocalLine(termLine)
                val clean = termLine.replace(Regex("\u001B\\[[0-9;]*m"), "")
                val level = when {
                    clean.contains("[DISK]") -> LogLevel.DISK
                    clean.contains("[ERROR]") -> LogLevel.ERROR
                    else -> LogLevel.SETUP
                }
                appendLocalLog(level, "BOOTSTRAP", clean)
            }
            result.onSuccess { bytes ->
                val stats = BotSetupManager.readStorageStats(app)
                val hasNode = BotServiceController.isNativeNodeAvailable(app)
                if (!BotServiceController.serviceRunning.value) {
                    BotServiceController.terminalSession.finishIfRunning()
                    BotServiceController.ensureShellStarted(app)
                }
                _uiState.update {
                    it.copy(
                        isInstallingBootstrap = false,
                        bootstrapError = null,
                        storageStats = stats,
                        isNativeNodeAvailable = hasNode
                    )
                }
                showFeedback("Termux bootstrap ready (${BotSetupManager.formatBytes(bytes)})")
            }.onFailure { err ->
                val stats = BotSetupManager.readStorageStats(app)
                _uiState.update {
                    it.copy(
                        isInstallingBootstrap = false,
                        bootstrapError = err.message ?: "Bootstrap download failed",
                        storageStats = stats
                    )
                }
                showFeedback("Bootstrap failed: ${err.message}")
            }
        }
    }

    fun runTerminalCommand(command: String) {
        val app = getApplication<Application>()
        val clean = command.trim()
        if (clean.isEmpty()) return
        BotServiceController.ensureShellStarted(app)
        BotServiceController.terminalSession.sendCommand(clean)
        appendLocalLog(LogLevel.CMD, "TERM", clean)
    }

    fun quickCloneNancyBot() {
        val app = getApplication<Application>()
        if (_uiState.value.isSettingUpBot) return
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(isSettingUpBot = true) }
            BotServiceController.terminalSession.appendLocalLine(
                "\u001B[1;36m[SETUP]\u001B[0m Downloading Nancy-Bot into filesDir/nancy-bot..."
            )
            val result = BotSetupManager.downloadNancyBot(app) { level, tag, msg ->
                appendLocalLog(level, tag, msg)
                BotServiceController.terminalSession.appendLocalLine("[$tag] $msg")
            }
            result.onSuccess { stats ->
                val breakdown = repository.fetchStorageBreakdown(BotServiceController.serviceRunning.value)
                _uiState.update {
                    it.copy(
                        storageStats = stats,
                        storageBreakdown = breakdown,
                        isSettingUpBot = false
                    )
                }
                refreshEnvInternal()
                BotServiceController.terminalSession.appendLocalLine(
                    "\u001B[1;32m[OK]\u001B[0m Nancy-Bot workspace ready (${stats.pluginCount} plugins)."
                )
                showFeedback("Nancy-Bot cloned (${stats.pluginCount} plugins)")
            }.onFailure { err ->
                _uiState.update { it.copy(isSettingUpBot = false) }
                BotServiceController.terminalSession.appendLocalLine(
                    "\u001B[1;31m[ERROR]\u001B[0m Clone failed: ${err.message}"
                )
                showFeedback("Clone failed: ${err.message}")
            }
        }
    }

    fun quickInstallPackages() {
        val app = getApplication<Application>()
        if (_uiState.value.isInstallingPackage) return
        val botDir = BotSetupManager.getBotDir(app)
        if (!BotSetupManager.isValidPackageJson(java.io.File(botDir, "package.json"))) {
            BotServiceController.terminalSession.appendLocalLine(
                "\u001B[1;33m[HINT]\u001B[0m Run 'Setup / Clone Nancy-Bot' first to create package.json."
            )
            showFeedback("Clone Nancy-Bot first before installing packages")
            return
        }
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update {
                it.copy(
                    isInstallingPackage = true,
                    installingPackageName = "package.json",
                    packageStatusMessage = "Installing dependencies from package.json...",
                    isPackageError = false
                )
            }
            BotServiceController.terminalSession.appendLocalLine(
                "\u001B[1;36m[NPM]\u001B[0m Resolving dependencies from ${botDir.absolutePath}/package.json..."
            )
            val installer = NpmTarballInstaller(botDir) { level, tag, msg ->
                appendLocalLog(level, tag, msg)
                BotServiceController.terminalSession.appendLocalLine("[$tag] $msg")
            }
            val result = installer.installFromPackageJson { line ->
                BotServiceController.terminalSession.appendLocalLine(line)
            }
            result.onSuccess { report ->
                repository.fetchPackages().onSuccess { pkgs ->
                    _uiState.update { it.copy(packages = pkgs) }
                }
                refreshStorageAndWorkspace()
                _uiState.update {
                    it.copy(
                        isInstallingPackage = false,
                        installingPackageName = null,
                        packageStatusMessage = "Installed ${report.installedCount} packages",
                        isPackageError = false
                    )
                }
                BotServiceController.terminalSession.appendLocalLine(
                    "\u001B[1;32m[OK]\u001B[0m Packages installed (${report.installedCount} OK, ${report.skippedNativeCount} native skipped)."
                )
                showFeedback("Installed ${report.installedCount} packages")
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        isInstallingPackage = false,
                        installingPackageName = null,
                        packageStatusMessage = err.message ?: "Package install failed",
                        isPackageError = true
                    )
                }
                BotServiceController.terminalSession.appendLocalLine(
                    "\u001B[1;31m[ERROR]\u001B[0m Package install failed: ${err.message}"
                )
                showFeedback("Package install failed: ${err.message}")
            }
        }
    }

    fun quickStartBotInConsole() {
        val app = getApplication<Application>()
        if (!BotSetupManager.isBotSetup(app)) {
            BotServiceController.terminalSession.appendLocalLine(
                "\u001B[1;33m[HINT]\u001B[0m Workspace incomplete — tap 'Setup / Clone Nancy-Bot' first."
            )
            showFeedback("Setup / Clone Nancy-Bot first")
            return
        }
        if (BotServiceController.serviceRunning.value) {
            BotServiceController.terminalSession.appendLocalLine(
                "\u001B[1;32m[OK]\u001B[0m Nancy-Bot engine is already running on 127.0.0.1:3000."
            )
            showFeedback("Bot is already running on :3000")
            return
        }
        val hasLibNode = NodeBridge.isLibNodeAvailable(app)
        val ts = BotServiceController.terminalSession.state.value
        if (hasLibNode || !ts.usingTermuxBootstrap) {
            BotServiceController.terminalSession.appendLocalLine(
                if (hasLibNode) {
                    "\u001B[1;36m[START]\u001B[0m Launching index.js via bundled libnode.so..."
                } else {
                    "\u001B[1;36m[START]\u001B[0m Starting BotService (127.0.0.1:3000)..."
                }
            )
            BotServiceController.start(app)
        } else {
            BotServiceController.start(app)
            BotServiceController.terminalSession.sendCommand("node index.js")
        }
    }

    fun sendTerminalInterrupt() {
        BotServiceController.terminalSession.sendInterrupt()
    }

    fun clearTerminalScreen() {
        BotServiceController.terminalSession.clearScreen()
        clearLogs()
    }

    fun restartTerminalShell() {
        val app = getApplication<Application>()
        BotServiceController.terminalSession.finishIfRunning()
        BotServiceController.ensureShellStarted(app)
        showFeedback("Shell restarted")
    }

    fun toggleTermuxBridge() {
        if (_uiState.value.termuxBridgeConnected) {
            stopPollingAndWebSocket()
            _uiState.update {
                it.copy(
                    termuxBridgeConnected = false,
                    engineStatus = EngineStatus(engineRunning = false),
                    wsConnected = false
                )
            }
            appendLocalLog(LogLevel.WARN, "TERMUX", "Detached Termux bridge from 127.0.0.1:3000")
        } else {
            _uiState.update { it.copy(termuxBridgeConnected = true) }
            appendLocalLog(LogLevel.INFO, "TERMUX", "Connecting to Termux runtime at http://127.0.0.1:3000 ...")
            startPollingAndWebSocket(isTermuxBridge = true)
        }
    }

    private fun observeServiceLifecycle() {
        viewModelScope.launch {
            BotServiceController.serviceRunning.collect { serviceRunning ->
                if (serviceRunning) {
                    startPollingAndWebSocket(isTermuxBridge = false)
                } else if (!_uiState.value.termuxBridgeConnected) {
                    stopPollingAndWebSocket()
                    _uiState.update {
                        it.copy(
                            engineStatus = EngineStatus(engineRunning = false),
                            authStatus = WhatsAppAuthStatus(),
                            wsConnected = false
                        )
                    }
                }
            }
        }
    }

    private fun startPollingAndWebSocket(isTermuxBridge: Boolean) {
        pollingJob?.cancel()
        pollingJob = viewModelScope.launch {
            delay(250L)
            connectLogsSocket()
            repository.fetchConfig().onSuccess { cfg ->
                _uiState.update {
                    it.copy(
                        config = cfg,
                        profileDraft = if (it.profileDirty) it.profileDraft else cfg.profile
                    )
                }
            }
            repository.fetchPackages().onSuccess { pkgs ->
                _uiState.update { it.copy(packages = pkgs) }
            }
            refreshEnvInternal()
            refreshVaultInternal()

            var tick = 0
            while (isActive && (BotServiceController.serviceRunning.value || (isTermuxBridge && _uiState.value.termuxBridgeConnected))) {
                val statusRes = repository.fetchStatus()
                if (statusRes.isSuccess) {
                    _uiState.update { it.copy(engineStatus = statusRes.getOrThrow()) }
                } else if (BotServiceController.serviceRunning.value) {
                    val ts = BotServiceController.terminalSession.state.value
                    _uiState.update { current ->
                        current.copy(
                            engineStatus = current.engineStatus.copy(
                                engineRunning = true,
                                runtimeMode = when {
                                    com.example.service.NodeBridge.isNodeRuntimeRunning() -> "Native libnode.so"
                                    ts.usingTermuxBootstrap -> "Termux PTY"
                                    else -> "Embedded Shell"
                                },
                                wakeLockActive = true,
                                nativeNodeLoaded = current.isNativeNodeAvailable
                            )
                        )
                    }
                }
                repository.fetchAuthStatus().onSuccess { auth ->
                    _uiState.update { state ->
                        state.copy(
                            authStatus = auth,
                            authError = if (auth.state == "open") null else state.authError
                        )
                    }
                }.onFailure {
                    if (!isTermuxBridge) {
                        _uiState.update { state ->
                            if (state.authStatus.state != "disconnected") {
                                state.copy(authStatus = WhatsAppAuthStatus(state = "disconnected"))
                            } else {
                                state
                            }
                        }
                    }
                }
                val stats = BotSetupManager.readStorageStats(getApplication())
                _uiState.update { it.copy(storageStats = stats) }
                if (tick % 3 == 0) {
                    refreshEnvInternal()
                    refreshVaultInternal()
                    val bd = repository.fetchStorageBreakdown(true)
                    _uiState.update { it.copy(storageBreakdown = bd) }
                }
                if (!_uiState.value.wsConnected && logWebSocket == null) {
                    connectLogsSocket()
                }
                tick++
                delay(1000L)
            }
        }
    }

    private fun stopPollingAndWebSocket() {
        pollingJob?.cancel()
        pollingJob = null
        logWebSocket?.close(1000, "Engine stopped")
        logWebSocket = null
    }

    private fun connectLogsSocket() {
        logWebSocket?.cancel()
        logWebSocket = repository.openLogsWebSocket(
            onStatusChange = { connected ->
                _uiState.update { it.copy(wsConnected = connected) }
                if (!connected) {
                    logWebSocket = null
                }
            },
            onLogReceived = { entry ->
                viewModelScope.launch {
                    if (seenLogIds.add(entry.id)) {
                        _uiState.update { state ->
                            state.copy(logs = (state.logs + entry).takeLast(600))
                        }
                    }
                }
            }
        )
    }

    fun toggleEngine() {
        val app = getApplication<Application>()
        if (!BotSetupManager.isBotSetup(app)) {
            showFeedback("Tap Setup Bot first to initialize Nancy-Bot")
            return
        }
        if (BotServiceController.serviceRunning.value) {
            BotServiceController.stop(app)
            showFeedback("Stopping BotEngine ForegroundService...")
        } else {
            BotServiceController.start(app)
            showFeedback("Starting Nancy-Bot engine on 127.0.0.1:3000...")
        }
    }

    fun requestQrCode() {
        val current = _uiState.value
        if (!current.engineStatus.engineRunning) {
            _uiState.update {
                it.copy(
                    authError = if (current.executionMode == ExecutionMode.TERMUX) {
                        "Run 'node index.js' in Termux and attach bridge first."
                    } else {
                        "Start Bot first before linking WhatsApp."
                    }
                )
            }
            return
        }
        if (current.executionMode == ExecutionMode.IN_APP &&
            !current.isNativeNodeAvailable &&
            !current.engineStatus.nativeNodeLoaded
        ) {
            _uiState.update { it.copy(authError = LocalBotServer.BAILEYS_INACTIVE_ERROR) }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isRequestingAuth = true, authError = null) }
            repository.requestQrAuth()
                .onSuccess { auth ->
                    _uiState.update {
                        it.copy(
                            isRequestingAuth = false,
                            authStatus = auth,
                            authError = auth.error.ifBlank { null }
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(isRequestingAuth = false, authError = err.message ?: "QR request failed")
                    }
                }
        }
    }

    fun requestPairingCode(phoneNumber: String) {
        val current = _uiState.value
        if (!current.engineStatus.engineRunning) {
            _uiState.update {
                it.copy(
                    authError = if (current.executionMode == ExecutionMode.TERMUX) {
                        "Run 'node index.js' in Termux and attach bridge first."
                    } else {
                        "Start Bot first before pairing."
                    }
                )
            }
            return
        }
        if (current.executionMode == ExecutionMode.IN_APP &&
            !current.isNativeNodeAvailable &&
            !current.engineStatus.nativeNodeLoaded
        ) {
            _uiState.update { it.copy(authError = LocalBotServer.BAILEYS_INACTIVE_ERROR) }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isRequestingAuth = true, authError = null) }
            repository.requestPairingCode(phoneNumber)
                .onSuccess { auth ->
                    _uiState.update {
                        it.copy(
                            isRequestingAuth = false,
                            authStatus = auth,
                            authError = auth.error.ifBlank { null }
                        )
                    }
                    if (auth.pairingCode.isNotBlank()) {
                        showFeedback("Baileys pairing code ready: ${auth.pairingCode}")
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(isRequestingAuth = false, authError = err.message ?: "Pairing request failed")
                    }
                }
        }
    }

    fun disconnectWhatsApp() {
        viewModelScope.launch {
            repository.disconnectWhatsApp()
            repository.fetchAuthStatus().onSuccess { auth ->
                _uiState.update { it.copy(authStatus = auth, authError = null) }
            }
            showFeedback("WhatsApp session disconnected")
        }
    }

    fun updateProfileDraft(
        botName: String = _uiState.value.profileDraft.botName,
        prefix: String = _uiState.value.profileDraft.prefix,
        ownerNumber: String = _uiState.value.profileDraft.ownerNumber,
        autoRead: Boolean = _uiState.value.profileDraft.autoRead,
        antiDelete: Boolean = _uiState.value.profileDraft.antiDelete
    ) {
        val next = BotProfile(
            botName = botName,
            prefix = prefix,
            ownerNumber = ownerNumber,
            autoRead = autoRead,
            antiDelete = antiDelete
        )
        _uiState.update {
            it.copy(profileDraft = next, profileDirty = next != it.config.profile)
        }
    }

    fun saveProfile() {
        val current = _uiState.value
        val cleanedProfile = current.profileDraft.copy(
            botName = current.profileDraft.botName.ifBlank { "Nancy-Bot" }.trim(),
            prefix = current.profileDraft.prefix.ifBlank { "." }.take(3),
            ownerNumber = current.profileDraft.ownerNumber.trim()
        )
        val nextConfig = current.config.copy(profile = cleanedProfile)
        viewModelScope.launch {
            repository.saveConfig(nextConfig)
                .onSuccess { syncedLive ->
                    _uiState.update {
                        it.copy(config = nextConfig, profileDraft = cleanedProfile, profileDirty = false)
                    }
                    refreshEnv()
                    showFeedback(if (syncedLive) "Saved live to config.json & .env" else "Saved to local config.json & .env")
                }
                .onFailure { err ->
                    showFeedback("Save error: ${err.message}")
                }
        }
    }

    // ── Live .env Editor & Hot-Reload Actions ─────────────────────────────────

    fun refreshEnv() {
        viewModelScope.launch(Dispatchers.IO) {
            refreshEnvInternal()
        }
    }

    private suspend fun refreshEnvInternal() {
        val running = _uiState.value.engineStatus.engineRunning
        repository.fetchEnvSnapshot(running).onSuccess { snap ->
            _uiState.update { it.copy(envSnapshot = snap, envError = null) }
        }
    }

    fun saveEnvVar(key: String, value: String, restartAfter: Boolean = false) {
        val app = getApplication<Application>()
        if (!_uiState.value.storageStats.isBotSetup) {
            showFeedback("Tap Setup Bot on Dashboard first")
            return
        }
        val running = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            _uiState.update { it.copy(isSavingEnv = true, envError = null) }
            repository.setEnvVar(key, value, running)
                .onSuccess { snap ->
                    val normalizedKey = runCatching { EnvFileManager.normalizeKey(key) }.getOrDefault(key.uppercase())
                    val maskedVal = EnvFileManager.maskLogValue(normalizedKey, value)
                    if (!running) {
                        appendLocalLog(LogLevel.ENV, "ENV", "UPDATED $normalizedKey=$maskedVal")
                    }
                    _uiState.update { it.copy(envSnapshot = snap, isSavingEnv = false, envError = null) }
                    repository.fetchConfig().onSuccess { cfg ->
                        _uiState.update {
                            it.copy(
                                config = cfg,
                                profileDraft = if (it.profileDirty) it.profileDraft else cfg.profile
                            )
                        }
                    }
                    if (restartAfter && BotServiceController.serviceRunning.value) {
                        BotServiceController.restart(app)
                        showFeedback("Saved $normalizedKey & restarting engine...")
                    } else {
                        showFeedback("Hot-reloaded $normalizedKey into .env")
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(isSavingEnv = false, envError = err.message ?: "Save failed") }
                }
        }
    }

    fun saveRawEnv(rawText: String, restartAfter: Boolean = false) {
        val app = getApplication<Application>()
        if (!_uiState.value.storageStats.isBotSetup) {
            showFeedback("Tap Setup Bot on Dashboard first")
            return
        }
        val running = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            _uiState.update { it.copy(isSavingEnv = true, envError = null) }
            repository.saveRawEnv(rawText, running)
                .onSuccess { snap ->
                    if (!running) {
                        appendLocalLog(LogLevel.ENV, "ENV", "UPDATED .env raw (${snap.entries.size} vars, secrets masked)")
                    }
                    _uiState.update { it.copy(envSnapshot = snap, isSavingEnv = false, envError = null) }
                    repository.fetchConfig().onSuccess { cfg ->
                        _uiState.update {
                            it.copy(
                                config = cfg,
                                profileDraft = if (it.profileDirty) it.profileDraft else cfg.profile
                            )
                        }
                    }
                    if (restartAfter && BotServiceController.serviceRunning.value) {
                        BotServiceController.restart(app)
                        showFeedback("Saved .env & restarting engine...")
                    } else {
                        showFeedback("Saved raw .env (${snap.entries.size} variables)")
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(isSavingEnv = false, envError = err.message ?: "Syntax error") }
                }
        }
    }

    fun deleteEnvVar(key: String) {
        if (!_uiState.value.storageStats.isBotSetup) return
        val running = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            _uiState.update { it.copy(isSavingEnv = true, envError = null) }
            repository.deleteEnvVar(key, running)
                .onSuccess { snap ->
                    if (!running) {
                        appendLocalLog(LogLevel.ENV, "ENV", "DELETED ${key.uppercase()}")
                    }
                    _uiState.update { it.copy(envSnapshot = snap, isSavingEnv = false, envError = null) }
                    showFeedback("Deleted ${key.uppercase()} (backup in .env.bak)")
                }
                .onFailure { err ->
                    _uiState.update { it.copy(isSavingEnv = false, envError = err.message ?: "Delete failed") }
                }
        }
    }

    fun restoreEnvBackup() {
        if (!_uiState.value.storageStats.isBotSetup) return
        val running = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            _uiState.update { it.copy(isSavingEnv = true, envError = null) }
            repository.restoreEnvBackup(running)
                .onSuccess { snap ->
                    if (!running) {
                        appendLocalLog(LogLevel.ENV, "ENV", "RESTORED .env from .env.bak (${snap.entries.size} vars)")
                    }
                    _uiState.update { it.copy(envSnapshot = snap, isSavingEnv = false, envError = null) }
                    repository.fetchConfig().onSuccess { cfg ->
                        _uiState.update {
                            it.copy(
                                config = cfg,
                                profileDraft = if (it.profileDirty) it.profileDraft else cfg.profile
                            )
                        }
                    }
                    showFeedback("Restored .env from .env.bak")
                }
                .onFailure { err ->
                    _uiState.update { it.copy(isSavingEnv = false, envError = err.message ?: "Restore failed") }
                }
        }
    }

    fun updateVaultSettings(saveViewOnce: Boolean, saveDeleted: Boolean, saveMedia: Boolean) {
        val current = _uiState.value.config
        val nextVault = VaultSettings(
            saveViewOnce = saveViewOnce,
            saveDeleted = saveDeleted,
            saveMedia = saveMedia
        )
        persistConfig(current.copy(vault = nextVault))
    }

    fun toggleCategory(categoryKey: String, enabled: Boolean) {
        val current = _uiState.value.config
        val updatedCats = current.categories.map { cat ->
            if (cat.key == categoryKey) cat.copy(enabled = enabled) else cat
        }
        persistConfig(current.copy(categories = updatedCats))
    }

    fun toggleFeature(categoryKey: String, featureKey: String, enabled: Boolean) {
        val current = _uiState.value.config
        val updatedCats = current.categories.map { cat ->
            if (cat.key == categoryKey) {
                cat.copy(
                    features = cat.features.map { item ->
                        if (item.key == featureKey) item.copy(enabled = enabled) else item
                    }
                )
            } else {
                cat
            }
        }
        persistConfig(current.copy(categories = updatedCats))
    }

    private fun persistConfig(nextConfig: BotConfig) {
        _uiState.update { it.copy(config = nextConfig) }
        viewModelScope.launch {
            repository.saveConfig(nextConfig)
                .onFailure { err -> showFeedback("Config sync failed: ${err.message}") }
        }
    }

    // ── Modular Plugin Store ──────────────────────────────────────────────────

    fun loadPluginStore(remoteUrl: String? = null) {
        val app = getApplication<Application>()
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(isLoadingStore = true, storeError = null) }
            PluginStoreManager.loadManifest(app, remoteUrl) { level, tag, msg ->
                appendLocalLog(level, tag, msg)
            }
                .onSuccess { items ->
                    _uiState.update {
                        it.copy(storePlugins = items, isLoadingStore = false, storeError = null)
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(isLoadingStore = false, storeError = err.message ?: "Manifest load failed")
                    }
                }
        }
    }

    fun installOrUpdateStorePlugin(plugin: StorePluginItem) {
        val app = getApplication<Application>()
        if (_uiState.value.busyStorePluginId != null) return
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(busyStorePluginId = plugin.id, storeError = null) }
            PluginStoreManager.installOrUpdatePlugin(app, plugin) { level, tag, msg ->
                appendLocalLog(level, tag, msg)
            }
                .onSuccess {
                    val running = _uiState.value.engineStatus.engineRunning
                    repository.reloadPlugins(running)
                    repository.fetchConfig().onSuccess { cfg ->
                        _uiState.update { it.copy(config = cfg) }
                    }
                    loadPluginStore()
                    refreshStorageAndWorkspace()
                    _uiState.update { it.copy(busyStorePluginId = null) }
                    showFeedback("Installed ${plugin.name} v${plugin.version}")
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(busyStorePluginId = null, storeError = err.message ?: "Plugin install failed")
                    }
                }
        }
    }

    fun removeStorePlugin(plugin: StorePluginItem) {
        val app = getApplication<Application>()
        if (_uiState.value.busyStorePluginId != null) return
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(busyStorePluginId = plugin.id, storeError = null) }
            PluginStoreManager.removePlugin(app, plugin) { level, tag, msg ->
                appendLocalLog(level, tag, msg)
            }
                .onSuccess {
                    val running = _uiState.value.engineStatus.engineRunning
                    repository.reloadPlugins(running)
                    repository.fetchConfig().onSuccess { cfg ->
                        _uiState.update { it.copy(config = cfg) }
                    }
                    loadPluginStore()
                    refreshStorageAndWorkspace()
                    _uiState.update { it.copy(busyStorePluginId = null) }
                    showFeedback("Removed ${plugin.name}")
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(busyStorePluginId = null, storeError = err.message ?: "Remove failed")
                    }
                }
        }
    }

    // ── Encrypted Vault & Notes ───────────────────────────────────────────────

    fun refreshVault() {
        viewModelScope.launch(Dispatchers.IO) {
            refreshVaultInternal()
        }
    }

    private suspend fun refreshVaultInternal() {
        val running = _uiState.value.engineStatus.engineRunning
        repository.fetchVaultItems(running).onSuccess { items ->
            _uiState.update { it.copy(vaultItems = items) }
        }
        repository.fetchVaultNotes().onSuccess { notes ->
            _uiState.update { it.copy(vaultNotes = notes) }
        }
    }

    fun openVaultPreview(item: VaultItem) {
        viewModelScope.launch {
            _uiState.update { it.copy(isDecryptingPreview = true) }
            repository.decryptVaultItemInMemory(item)
                .onSuccess { bytes ->
                    _uiState.update {
                        it.copy(
                            isDecryptingPreview = false,
                            activePreview = VaultPreviewPayload(item = item, decryptedBytes = bytes)
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(isDecryptingPreview = false) }
                    showFeedback("Decrypt failed: ${err.message}")
                }
        }
    }

    fun closeVaultPreview() {
        _uiState.update { it.copy(activePreview = null) }
    }

    fun exportVaultItemToDevice(item: VaultItem) {
        viewModelScope.launch {
            repository.exportVaultItem(item)
                .onSuccess { exportedPath ->
                    showFeedback("Exported to $exportedPath")
                }
                .onFailure { err ->
                    showFeedback("Export failed: ${err.message}")
                }
        }
    }

    fun deleteVaultItem(id: String) {
        val running = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            repository.deleteVaultItem(id, running)
                .onSuccess {
                    if (_uiState.value.activePreview?.item?.id == id) {
                        _uiState.update { it.copy(activePreview = null) }
                    }
                    refreshVaultInternal()
                    refreshStorageAndWorkspace()
                    showFeedback("Permanently wiped from Vault")
                }
                .onFailure { err ->
                    showFeedback("Delete failed: ${err.message}")
                }
        }
    }

    fun saveVaultNote(id: String?, title: String, content: String) {
        if (!_uiState.value.storageStats.isBotSetup) {
            showFeedback("Tap Setup Bot on Dashboard first")
            return
        }
        val running = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            repository.upsertVaultNote(id, title, content, running)
                .onSuccess {
                    refreshVaultInternal()
                    refreshStorageAndWorkspace()
                    showFeedback("Saved encrypted note '${title.trim()}'")
                }
                .onFailure { err ->
                    showFeedback("Note save failed: ${err.message}")
                }
        }
    }

    fun deleteVaultNote(id: String) {
        deleteVaultItem(id)
    }

    // ── Storage Review & Purges ───────────────────────────────────────────────

    fun refreshStorageBreakdown() {
        viewModelScope.launch {
            val bd = repository.fetchStorageBreakdown(_uiState.value.engineStatus.engineRunning)
            val stats = BotSetupManager.readStorageStats(getApplication())
            _uiState.update { it.copy(storageBreakdown = bd, storageStats = stats) }
        }
    }

    fun purgeStorage(target: String) {
        val running = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            val freed = repository.purgeStorageTarget(target, running)
            if (target == "logs") {
                seenLogIds.clear()
                _uiState.update { it.copy(logs = emptyList()) }
            }
            refreshVaultInternal()
            refreshStorageBreakdown()
            showFeedback("Purged $target (${BotSetupManager.formatBytes(freed)} freed)")
        }
    }

    // ── Logs & NPM Packages ───────────────────────────────────────────────────

    fun clearLogs() {
        seenLogIds.clear()
        _uiState.update { it.copy(logs = emptyList()) }
    }

    fun installNpmPackage(name: String) {
        val trimmed = name.trim()
        if (trimmed.isBlank()) {
            _uiState.update {
                it.copy(
                    packageStatusMessage = "Enter a valid npm package name (e.g. axios, jimp, cheerio)",
                    isPackageError = true
                )
            }
            return
        }
        if (!_uiState.value.storageStats.isBotSetup) {
            _uiState.update {
                it.copy(
                    packageStatusMessage = "Tap Setup Bot on Dashboard first to initialize package.json",
                    isPackageError = true
                )
            }
            return
        }

        val engineRunning = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    isInstallingPackage = true,
                    installingPackageName = trimmed,
                    packageStatusMessage = "Downloading $trimmed from registry.npmjs.org...",
                    isPackageError = false
                )
            }
            repository.installPackage(trimmed, engineRunning) { level, tag, msg ->
                appendLocalLog(level, tag, msg)
            }
                .onSuccess { pkg ->
                    repository.fetchPackages().onSuccess { pkgs ->
                        _uiState.update { it.copy(packages = pkgs) }
                    }
                    refreshStorageAndWorkspace()
                    _uiState.update {
                        it.copy(
                            isInstallingPackage = false,
                            installingPackageName = null,
                            packageStatusMessage = "Installed ${pkg.name}@${pkg.version} (${pkg.sizeKb} KB)",
                            isPackageError = false
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(
                            isInstallingPackage = false,
                            installingPackageName = null,
                            packageStatusMessage = err.message ?: "Package installation failed",
                            isPackageError = true
                        )
                    }
                }
        }
    }

    fun removeNpmPackage(name: String) {
        val engineRunning = _uiState.value.engineStatus.engineRunning
        viewModelScope.launch {
            repository.removePackage(name, engineRunning) { level, tag, msg ->
                appendLocalLog(level, tag, msg)
            }
                .onSuccess {
                    repository.fetchPackages().onSuccess { pkgs ->
                        _uiState.update { it.copy(packages = pkgs) }
                    }
                    refreshStorageAndWorkspace()
                    _uiState.update {
                        it.copy(
                            packageStatusMessage = "Removed node_modules/$name",
                            isPackageError = false
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(
                            packageStatusMessage = err.message ?: "Remove failed",
                            isPackageError = true
                        )
                    }
                }
        }
    }

    private fun appendLocalLog(level: LogLevel, tag: String, msg: String) {
        val entry = LogEntry(
            id = UUID.randomUUID().toString(),
            ts = timeFormat.format(Date()),
            level = level,
            tag = tag,
            msg = msg
        )
        viewModelScope.launch {
            if (seenLogIds.add(entry.id)) {
                _uiState.update { state ->
                    state.copy(logs = (state.logs + entry).takeLast(600))
                }
            }
        }
    }

    fun showTransientMessage(msg: String) {
        showFeedback(msg)
    }

    fun dismissFeedback() {
        _uiState.update { it.copy(actionFeedback = null) }
    }

    private fun showFeedback(message: String) {
        _uiState.update { it.copy(actionFeedback = message) }
    }

    override fun onCleared() {
        stopPollingAndWebSocket()
        super.onCleared()
    }
}
