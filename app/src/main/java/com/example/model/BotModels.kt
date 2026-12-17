package com.example.model

enum class ExecutionMode(val label: String) {
    IN_APP("In-App Engine"),
    TERMUX("Termux Mode")
}

enum class LogLevel(val label: String) {
    INFO("INFO"),
    SETUP("SETUP"),
    DISK("DISK"),
    ENV("ENV"),
    WARN("WARN"),
    ERROR("ERROR"),
    PLUGIN("PLUGIN"),
    CMD("CMD"),
    MESSAGE("MESSAGE");

    companion object {
        fun fromString(raw: String): LogLevel {
            return entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: INFO
        }
    }
}

enum class EnvVarCategory(val label: String) {
    CORE("CORE"),
    SECRET("SECRET"),
    BOOLEAN("BOOLEAN"),
    CUSTOM("CUSTOM");

    companion object {
        fun fromString(raw: String): EnvVarCategory {
            return entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: CUSTOM
        }
    }
}

data class EnvVarEntry(
    val key: String,
    val value: String,
    val category: EnvVarCategory,
    val isSecret: Boolean,
    val isCritical: Boolean,
    val lineNumber: Int = 0
)

data class EnvSyntaxIssue(
    val lineNumber: Int,
    val lineText: String,
    val message: String
)

data class EnvEditorSnapshot(
    val entries: List<EnvVarEntry> = emptyList(),
    val rawText: String = "",
    val issues: List<EnvSyntaxIssue> = emptyList(),
    val hasBackup: Boolean = false,
    val detectedKeys: List<String> = emptyList()
)

data class LogEntry(
    val id: String,
    val ts: String,
    val level: LogLevel,
    val tag: String,
    val msg: String
)

data class BotProfile(
    val botName: String = "Nancy-Bot",
    val prefix: String = ".",
    val ownerNumber: String = "923121492602",
    val autoRead: Boolean = false,
    val antiDelete: Boolean = false
)

data class VaultSettings(
    val saveViewOnce: Boolean = true,
    val saveDeleted: Boolean = true,
    val saveMedia: Boolean = true
)

data class FeatureCategory(
    val key: String,
    val title: String,
    val subtitle: String,
    val enabled: Boolean,
    val features: List<FeatureToggleItem>
)

data class FeatureToggleItem(
    val key: String,
    val label: String,
    val description: String,
    val enabled: Boolean
)

data class BotConfig(
    val profile: BotProfile = BotProfile(),
    val vault: VaultSettings = VaultSettings(),
    val categories: List<FeatureCategory> = emptyList()
)

data class StorageStats(
    val isBotSetup: Boolean = false,
    val botFolderBytes: Long = 0L,
    val availableStorageBytes: Long = 0L,
    val estimatedModulesBytes: Long = 0L,
    val pluginCount: Int = 0,
    val coreCount: Int = 0,
    val helperCount: Int = 0,
    val categoryCount: Int = 0,
    val organizedCommandCount: Int = 0,
    val isBootstrapInstalled: Boolean = false,
    val bootstrapBytes: Long = 0L,
    val bootstrapArch: String = "aarch64"
)

data class AutoSetupState(
    val isRunning: Boolean = false,
    val currentStepIndex: Int = 0,
    val totalSteps: Int = 5,
    val stepLabel: String = "",
    val progress: Float = 0f,
    val previewNotice: String? = null,
    val errorMessage: String? = null,
    val canResume: Boolean = false,
    val step5CrashCount: Int = 0,
    val circuitBreakerTripped: Boolean = false
)

data class StorageBreakdown(
    val isBotSetup: Boolean = false,
    val totalBotBytes: Long = 0L,
    val freeDeviceBytes: Long = 0L,
    val totalDeviceBytes: Long = 0L,
    val nodeModulesBytes: Long = 0L,
    val pluginsBytes: Long = 0L,
    val commandsBytes: Long = 0L,
    val vaultViewOnceBytes: Long = 0L,
    val vaultDeletedBytes: Long = 0L,
    val vaultSavedMediaBytes: Long = 0L,
    val vaultNotesBytes: Long = 0L,
    val authAndLogsBytes: Long = 0L,
    val logsFileBytes: Long = 0L,
    val viewOnceCount: Int = 0,
    val deletedCount: Int = 0,
    val savedMediaCount: Int = 0,
    val notesCount: Int = 0
)

enum class VaultBucket(val dirName: String, val label: String) {
    VIEW_ONCE("view_once", "View-Once"),
    DELETED("deleted", "Deleted"),
    SAVED_MEDIA("saved_media", "Saved Media"),
    NOTES("notes", "Notes");

    companion object {
        fun fromString(raw: String): VaultBucket {
            return entries.firstOrNull {
                it.dirName.equals(raw, ignoreCase = true) || it.name.equals(raw, ignoreCase = true)
            } ?: SAVED_MEDIA
        }
    }
}

data class VaultItem(
    val id: String,
    val bucket: VaultBucket,
    val mediaType: String,
    val sender: String,
    val senderName: String,
    val deletedBy: String,
    val chatId: String,
    val chatName: String,
    val title: String,
    val caption: String,
    val text: String,
    val quotedText: String,
    val fileName: String,
    val mimeType: String,
    val timestamp: Long,
    val encryptedRelPath: String,
    val encScheme: String,
    val sizeBytes: Long
)

data class VaultNote(
    val id: String,
    val title: String,
    val content: String,
    val sender: String = "",
    val chatId: String = "",
    val chatName: String = "",
    val tags: List<String> = emptyList(),
    val updatedAt: Long = System.currentTimeMillis()
)

enum class PluginInstallStatus {
    NOT_INSTALLED,
    INSTALLED,
    UPDATE_AVAILABLE
}

data class StorePluginItem(
    val id: String,
    val name: String,
    val category: String,
    val version: String,
    val installedVersion: String?,
    val sizeKb: Long,
    val commands: List<String>,
    val description: String,
    val requiredPackages: List<String>,
    val fileName: String,
    val assetPath: String,
    val downloadUrl: String,
    val status: PluginInstallStatus
)

data class WhatsAppAuthStatus(
    val state: String = "disconnected",
    val qr: String = "",
    val pairingCode: String = "",
    val error: String = ""
)

data class EngineStatus(
    val engineRunning: Boolean = false,
    val whatsappConnected: Boolean = false,
    val whatsappStatusLabel: String = "disconnected",
    val uptimeSeconds: Long = 0L,
    val ramMb: Long = 0L,
    val maxHeapMb: Long = 0L,
    val runtimeMode: String = "Stopped",
    val wakeLockActive: Boolean = false,
    val nativeNodeLoaded: Boolean = false,
    val botName: String = "Nancy-Bot"
)

data class InstalledPackage(
    val name: String,
    val version: String,
    val installedOnDisk: Boolean,
    val sizeKb: Long
)

enum class AppUpdateStatus {
    IDLE,
    CHECKING,
    UP_TO_DATE,
    UPDATE_AVAILABLE,
    DOWNLOADING,
    DOWNLOADED,
    AWAITING_PERMISSION,
    INSTALLING,
    ERROR
}

data class AppUpdateState(
    val status: AppUpdateStatus = AppUpdateStatus.IDLE,
    val installedVersionName: String = "1.0",
    val installedVersionCode: Long = 1L,
    val remoteTag: String? = null,
    val remoteReleaseName: String? = null,
    val remoteVersionCode: Long? = null,
    val releaseNotes: String? = null,
    val releasePublishedAt: String? = null,
    val remoteApkSizeBytes: Long = 0L,
    val downloadUrlInput: String = "https://github.com/usernamezain/Nancy-Bot-APk/releases/latest/download/BotEngine-latest.apk",
    val updateAvailable: Boolean = false,
    val downloadProgress: Float = 0f,
    val bytesDownloaded: Long = 0L,
    val totalBytes: Long = 0L,
    val downloadedApkPath: String? = null,
    val canInstallPackages: Boolean = true,
    val errorMessage: String? = null
)

