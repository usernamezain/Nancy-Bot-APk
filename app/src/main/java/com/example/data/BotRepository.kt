package com.example.data

import android.content.Context
import com.example.model.BotConfig
import com.example.model.ConfigJsonMapper
import com.example.model.EngineStatus
import com.example.model.InstalledPackage
import com.example.model.LogEntry
import com.example.model.LogLevel
import com.example.model.EnvEditorSnapshot
import com.example.model.EnvSyntaxIssue
import com.example.model.EnvVarCategory
import com.example.model.EnvVarEntry
import com.example.model.WhatsAppAuthStatus
import com.example.service.BotSetupManager
import com.example.service.EnvFileManager
import com.example.service.NpmTarballInstaller
import com.example.service.PluginScanner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.TimeUnit

class BotRepository(private val context: Context) {

    companion object {
        const val BRIDGE_HTTP_URL = "http://127.0.0.1:3000"
        private const val BASE_HTTP_URL = BRIDGE_HTTP_URL
        private const val WS_LOGS_URL = "ws://127.0.0.1:3000/logs"
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .pingInterval(15, TimeUnit.SECONDS)
        .build()

    private val botDir: File
        get() = BotSetupManager.getBotDir(context.applicationContext)

    suspend fun fetchStatus(): Result<EngineStatus> = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder().url("$BASE_HTTP_URL/api/status").get().build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("HTTP ${resp.code}"))
                }
                val json = JSONObject(resp.body?.string() ?: "{}")
                Result.success(
                    EngineStatus(
                        engineRunning = json.optBoolean("engineRunning", false),
                        whatsappConnected = json.optBoolean("whatsappConnected", false),
                        whatsappStatusLabel = json.optString("whatsappStatusLabel", "disconnected"),
                        uptimeSeconds = json.optLong("uptimeSeconds", 0L),
                        ramMb = json.optLong("ramMb", 0L),
                        maxHeapMb = json.optLong("maxHeapMb", 0L),
                        runtimeMode = json.optString("runtimeMode", "Embedded Local Engine"),
                        wakeLockActive = json.optBoolean("wakeLockActive", false),
                        nativeNodeLoaded = json.optBoolean("nativeNodeLoaded", false),
                        botName = json.optString("botName", "Nancy-Bot")
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchAuthStatus(): Result<WhatsAppAuthStatus> = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder().url("$BASE_HTTP_URL/api/auth/status").get().build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("HTTP ${resp.code}"))
                }
                val json = JSONObject(resp.body?.string() ?: "{}")
                Result.success(
                    WhatsAppAuthStatus(
                        state = json.optString("state", "disconnected"),
                        qr = json.optString("qr", ""),
                        pairingCode = json.optString("pairingCode", ""),
                        error = json.optString("error", "")
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun requestQrAuth(): Result<WhatsAppAuthStatus> = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder()
                .url("$BASE_HTTP_URL/api/auth/qr")
                .post("{}".toRequestBody(JSON_MEDIA_TYPE))
                .build()
            client.newCall(req).execute().use { resp ->
                val json = JSONObject(resp.body?.string() ?: "{}")
                if (!resp.isSuccessful || !json.optBoolean("ok", false)) {
                    return@withContext Result.failure(
                        IllegalStateException(json.optString("error", "QR request failed (HTTP ${resp.code})"))
                    )
                }
                Result.success(
                    WhatsAppAuthStatus(
                        state = json.optString("state", "qr"),
                        qr = json.optString("qr", ""),
                        pairingCode = "",
                        error = json.optString("error", "")
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun requestPairingCode(phoneNumber: String): Result<WhatsAppAuthStatus> = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().put("phoneNumber", phoneNumber.trim()).toString()
            val req = Request.Builder()
                .url("$BASE_HTTP_URL/api/auth/pair")
                .post(body.toRequestBody(JSON_MEDIA_TYPE))
                .build()
            client.newCall(req).execute().use { resp ->
                val json = JSONObject(resp.body?.string() ?: "{}")
                if (!resp.isSuccessful || !json.optBoolean("ok", false)) {
                    return@withContext Result.failure(
                        IllegalStateException(json.optString("error", "Pairing failed (HTTP ${resp.code})"))
                    )
                }
                Result.success(
                    WhatsAppAuthStatus(
                        state = json.optString("state", "pairing"),
                        qr = "",
                        pairingCode = json.optString("pairingCode", ""),
                        error = json.optString("error", "")
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun disconnectWhatsApp(): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder()
                .url("$BASE_HTTP_URL/api/auth/disconnect")
                .post("{}".toRequestBody(JSON_MEDIA_TYPE))
                .build()
            client.newCall(req).execute().use {
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchConfig(): Result<BotConfig> = withContext(Dispatchers.IO) {
        val scanned = if (BotSetupManager.isBotSetup(context)) {
            PluginScanner.scanCategories(botDir)
        } else {
            emptyList()
        }

        try {
            val req = Request.Builder().url("$BASE_HTTP_URL/api/config").get().build()
            client.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) {
                    val body = resp.body?.string() ?: "{}"
                    return@withContext Result.success(
                        ConfigJsonMapper.fromJson(JSONObject(body), scanned)
                    )
                }
            }
        } catch (_: Exception) {
        }

        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.success(BotConfig())
        }

        return@withContext try {
            val cfgFile = File(botDir, "config.json")
            if (cfgFile.exists()) {
                Result.success(ConfigJsonMapper.fromJson(JSONObject(cfgFile.readText()), scanned))
            } else {
                Result.success(
                    BotConfig(
                        profile = PluginScanner.readProfileDefaultsFromConfigJs(botDir),
                        categories = scanned
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun saveConfig(config: BotConfig): Result<Boolean> = withContext(Dispatchers.IO) {
        val jsonPayload = ConfigJsonMapper.toJson(config).toString(2)
        try {
            val req = Request.Builder()
                .url("$BASE_HTTP_URL/api/config")
                .post(jsonPayload.toRequestBody(JSON_MEDIA_TYPE))
                .build()
            client.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) {
                    return@withContext Result.success(true)
                }
            }
        } catch (_: Exception) {
        }

        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.failure(IllegalStateException("Bot not set up yet"))
        }

        return@withContext try {
            File(botDir, "config.json").writeText(jsonPayload)
            EnvFileManager.syncProfileToEnv(botDir, config.profile)
            Result.success(false)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchEnvSnapshot(engineRunning: Boolean): Result<EnvEditorSnapshot> = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val req = Request.Builder().url("$BASE_HTTP_URL/api/env").get().build()
                client.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val json = JSONObject(resp.body?.string() ?: "{}")
                        return@withContext Result.success(parseEnvSnapshotJson(json))
                    }
                }
            } catch (_: Exception) {
            }
        }
        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.success(EnvEditorSnapshot())
        }
        runCatching { EnvFileManager.getSnapshot(botDir) }
    }

    suspend fun setEnvVar(
        key: String,
        value: String,
        engineRunning: Boolean
    ): Result<EnvEditorSnapshot> = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val body = JSONObject().put("key", key).put("value", value).toString()
                val req = Request.Builder()
                    .url("$BASE_HTTP_URL/api/env")
                    .post(body.toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful || !json.optBoolean("ok", false)) {
                        return@withContext Result.failure(
                            IllegalStateException(json.optString("error", "Failed to save variable"))
                        )
                    }
                    return@withContext Result.success(parseEnvSnapshotJson(json))
                }
            } catch (e: Exception) {
                return@withContext Result.failure(e)
            }
        }
        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.failure(IllegalStateException("Run Setup Bot first"))
        }
        runCatching { EnvFileManager.setVar(botDir, key, value).second }
    }

    suspend fun saveRawEnv(
        rawText: String,
        engineRunning: Boolean
    ): Result<EnvEditorSnapshot> = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val body = JSONObject().put("raw", rawText).toString()
                val req = Request.Builder()
                    .url("$BASE_HTTP_URL/api/env/raw")
                    .post(body.toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful || !json.optBoolean("ok", false)) {
                        return@withContext Result.failure(
                            IllegalStateException(json.optString("error", "Invalid .env syntax"))
                        )
                    }
                    return@withContext Result.success(parseEnvSnapshotJson(json))
                }
            } catch (e: Exception) {
                return@withContext Result.failure(e)
            }
        }
        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.failure(IllegalStateException("Run Setup Bot first"))
        }
        runCatching { EnvFileManager.saveRaw(botDir, rawText) }
    }

    suspend fun deleteEnvVar(
        key: String,
        engineRunning: Boolean
    ): Result<EnvEditorSnapshot> = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val encoded = java.net.URLEncoder.encode(key, "UTF-8")
                val req = Request.Builder()
                    .url("$BASE_HTTP_URL/api/env/$encoded")
                    .delete()
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful || !json.optBoolean("ok", false)) {
                        return@withContext Result.failure(
                            IllegalStateException(json.optString("error", "Delete failed"))
                        )
                    }
                    return@withContext Result.success(parseEnvSnapshotJson(json))
                }
            } catch (e: Exception) {
                return@withContext Result.failure(e)
            }
        }
        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.failure(IllegalStateException("Run Setup Bot first"))
        }
        runCatching { EnvFileManager.deleteVar(botDir, key).second }
    }

    suspend fun restoreEnvBackup(engineRunning: Boolean): Result<EnvEditorSnapshot> = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val req = Request.Builder()
                    .url("$BASE_HTTP_URL/api/env/restore")
                    .post("{}".toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful || !json.optBoolean("ok", false)) {
                        return@withContext Result.failure(
                            IllegalStateException(json.optString("error", "Restore failed"))
                        )
                    }
                    return@withContext Result.success(parseEnvSnapshotJson(json))
                }
            } catch (e: Exception) {
                return@withContext Result.failure(e)
            }
        }
        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.failure(IllegalStateException("Run Setup Bot first"))
        }
        runCatching { EnvFileManager.restoreBackup(botDir) }
    }

    private fun parseEnvSnapshotJson(json: JSONObject): EnvEditorSnapshot {
        val entriesArr = json.optJSONArray("entries")
        val entries = mutableListOf<EnvVarEntry>()
        if (entriesArr != null) {
            for (i in 0 until entriesArr.length()) {
                val obj = entriesArr.getJSONObject(i)
                entries.add(
                    EnvVarEntry(
                        key = obj.optString("key"),
                        value = obj.optString("value"),
                        category = EnvVarCategory.fromString(obj.optString("category", "CUSTOM")),
                        isSecret = obj.optBoolean("isSecret", false),
                        isCritical = obj.optBoolean("isCritical", false),
                        lineNumber = obj.optInt("lineNumber", 0)
                    )
                )
            }
        }
        val issuesArr = json.optJSONArray("issues")
        val issues = mutableListOf<EnvSyntaxIssue>()
        if (issuesArr != null) {
            for (i in 0 until issuesArr.length()) {
                val obj = issuesArr.getJSONObject(i)
                issues.add(
                    EnvSyntaxIssue(
                        lineNumber = obj.optInt("lineNumber", 0),
                        lineText = obj.optString("lineText", ""),
                        message = obj.optString("message", "")
                    )
                )
            }
        }
        val detArr = json.optJSONArray("detectedKeys")
        val detected = buildList {
            if (detArr != null) {
                for (i in 0 until detArr.length()) {
                    add(detArr.optString(i))
                }
            }
        }
        return EnvEditorSnapshot(
            entries = entries,
            rawText = json.optString("raw", ""),
            issues = issues,
            hasBackup = json.optBoolean("hasBackup", false),
            detectedKeys = detected
        )
    }

    suspend fun fetchPackages(): Result<List<InstalledPackage>> = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder().url("$BASE_HTTP_URL/api/packages").get().build()
            client.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) {
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    val arr = json.optJSONArray("packages")
                    val list = mutableListOf<InstalledPackage>()
                    if (arr != null) {
                        for (i in 0 until arr.length()) {
                            val obj = arr.getJSONObject(i)
                            list.add(
                                InstalledPackage(
                                    name = obj.optString("name"),
                                    version = obj.optString("version"),
                                    installedOnDisk = obj.optBoolean("installedOnDisk", false),
                                    sizeKb = obj.optLong("sizeKb", 0L)
                                )
                            )
                        }
                    }
                    return@withContext Result.success(list)
                }
            }
        } catch (_: Exception) {
        }

        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.success(emptyList())
        }

        return@withContext try {
            val installer = NpmTarballInstaller(botDir) { _, _, _ -> }
            Result.success(installer.listPackages())
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun installPackage(
        packageName: String,
        engineRunning: Boolean,
        onOfflineLog: (LogLevel, String, String) -> Unit
    ): Result<InstalledPackage> = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val body = JSONObject().put("name", packageName.trim()).toString()
                val req = Request.Builder()
                    .url("$BASE_HTTP_URL/api/packages/install")
                    .post(body.toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                client.newCall(req).execute().use { resp ->
                    val raw = resp.body?.string() ?: "{}"
                    val json = JSONObject(raw)
                    if (!resp.isSuccessful || !json.optBoolean("ok", false)) {
                        val err = json.optString("error", "Install failed (HTTP ${resp.code})")
                        return@withContext Result.failure(IllegalStateException(err))
                    }
                    val pkgObj = json.getJSONObject("package")
                    return@withContext Result.success(
                        InstalledPackage(
                            name = pkgObj.optString("name"),
                            version = pkgObj.optString("version"),
                            installedOnDisk = pkgObj.optBoolean("installedOnDisk", true),
                            sizeKb = pkgObj.optLong("sizeKb", 0L)
                        )
                    )
                }
            } catch (e: Exception) {
                return@withContext Result.failure(e)
            }
        }

        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.failure(IllegalStateException("Run Setup Bot first before installing packages."))
        }
        return@withContext NpmTarballInstaller(botDir, onOfflineLog).installPackage(packageName)
    }

    suspend fun removePackage(
        packageName: String,
        engineRunning: Boolean,
        onOfflineLog: (LogLevel, String, String) -> Unit
    ): Result<Unit> = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val body = JSONObject().put("name", packageName).toString()
                val req = Request.Builder()
                    .url("$BASE_HTTP_URL/api/packages/remove")
                    .post(body.toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                client.newCall(req).execute().use { resp ->
                    val raw = resp.body?.string() ?: "{}"
                    val json = JSONObject(raw)
                    if (!resp.isSuccessful || !json.optBoolean("ok", false)) {
                        return@withContext Result.failure(
                            IllegalStateException(json.optString("error", "Remove failed"))
                        )
                    }
                    return@withContext Result.success(Unit)
                }
            } catch (e: Exception) {
                return@withContext Result.failure(e)
            }
        }

        if (!BotSetupManager.isBotSetup(context)) {
            return@withContext Result.failure(IllegalStateException("Bot workspace not initialized."))
        }
        return@withContext NpmTarballInstaller(botDir, onOfflineLog).removePackage(packageName)
    }

    suspend fun reloadPlugins(engineRunning: Boolean): Result<Int> = withContext(Dispatchers.IO) {
        if (!engineRunning) return@withContext Result.success(0)
        try {
            val req = Request.Builder()
                .url("$BASE_HTTP_URL/api/plugins/reload")
                .post("{}".toRequestBody(JSON_MEDIA_TYPE))
                .build()
            client.newCall(req).execute().use { resp ->
                val json = JSONObject(resp.body?.string() ?: "{}")
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("Reload failed (HTTP ${resp.code})"))
                }
                Result.success(json.optInt("count", 0))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchVaultItems(engineRunning: Boolean): Result<List<com.example.model.VaultItem>> =
        withContext(Dispatchers.IO) {
            if (engineRunning) {
                try {
                    val req = Request.Builder().url("$BASE_HTTP_URL/api/vault/items").get().build()
                    client.newCall(req).execute().use { resp ->
                        if (resp.isSuccessful) {
                            val json = JSONObject(resp.body?.string() ?: "{}")
                            val arr = json.optJSONArray("items")
                            val list = mutableListOf<com.example.model.VaultItem>()
                            if (arr != null) {
                                for (i in 0 until arr.length()) {
                                    list.add(com.example.vault.VaultRepository.itemFromJson(arr.getJSONObject(i)))
                                }
                            }
                            return@withContext Result.success(list)
                        }
                    }
                } catch (_: Exception) {
                }
            }
            if (!BotSetupManager.isBotSetup(context)) {
                return@withContext Result.success(emptyList())
            }
            return@withContext Result.success(com.example.vault.VaultRepository.listItems(botDir))
        }

    suspend fun fetchVaultNotes(): Result<List<com.example.model.VaultNote>> = withContext(Dispatchers.IO) {
        if (!BotSetupManager.isBotSetup(context)) return@withContext Result.success(emptyList())
        Result.success(com.example.vault.VaultRepository.listNotes(botDir))
    }

    suspend fun decryptVaultItemInMemory(item: com.example.model.VaultItem): Result<ByteArray> =
        withContext(Dispatchers.IO) {
            com.example.vault.VaultRepository.decryptItemBytes(botDir, item)
        }

    suspend fun exportVaultItem(item: com.example.model.VaultItem): Result<String> = withContext(Dispatchers.IO) {
        val decrypted = com.example.vault.VaultRepository.decryptItemBytes(botDir, item)
            .getOrElse { return@withContext Result.failure(it) }
        com.example.vault.MediaStoreExporter.exportToGalleryOrDownloads(context, item, decrypted)
    }

    suspend fun deleteVaultItem(id: String, engineRunning: Boolean): Result<Long> = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val encoded = java.net.URLEncoder.encode(id, "UTF-8")
                val req = Request.Builder().url("$BASE_HTTP_URL/api/vault/item/$encoded").delete().build()
                client.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val json = JSONObject(resp.body?.string() ?: "{}")
                        return@withContext Result.success(json.optLong("freedBytes", 0L))
                    }
                }
            } catch (_: Exception) {
            }
        }
        Result.success(com.example.vault.VaultRepository.deleteItem(botDir, id))
    }

    suspend fun upsertVaultNote(
        id: String?,
        title: String,
        content: String,
        engineRunning: Boolean
    ): Result<com.example.model.VaultNote> = withContext(Dispatchers.IO) {
        val note = com.example.vault.VaultRepository.upsertNote(botDir, id, title, content)
        if (engineRunning) {
            runCatching {
                val body = JSONObject().apply {
                    put("id", note.id)
                    put("title", note.title)
                    put("content", note.content)
                }.toString()
                val req = Request.Builder()
                    .url("$BASE_HTTP_URL/api/vault/notes")
                    .post(body.toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                client.newCall(req).execute().close()
            }
        }
        Result.success(note)
    }

    suspend fun fetchStorageBreakdown(engineRunning: Boolean): com.example.model.StorageBreakdown =
        withContext(Dispatchers.IO) {
            if (engineRunning) {
                try {
                    val req = Request.Builder().url("$BASE_HTTP_URL/api/storage/breakdown").get().build()
                    client.newCall(req).execute().use { resp ->
                        if (resp.isSuccessful) {
                            val json = JSONObject(resp.body?.string() ?: "{}")
                            return@withContext com.example.model.StorageBreakdown(
                                isBotSetup = json.optBoolean("isBotSetup", false),
                                totalBotBytes = json.optLong("totalBotBytes", 0L),
                                freeDeviceBytes = json.optLong("freeDeviceBytes", 0L),
                                totalDeviceBytes = json.optLong("totalDeviceBytes", 0L),
                                nodeModulesBytes = json.optLong("nodeModulesBytes", 0L),
                                pluginsBytes = json.optLong("pluginsBytes", 0L),
                                commandsBytes = json.optLong("commandsBytes", 0L),
                                vaultViewOnceBytes = json.optLong("vaultViewOnceBytes", 0L),
                                vaultDeletedBytes = json.optLong("vaultDeletedBytes", 0L),
                                vaultSavedMediaBytes = json.optLong("vaultSavedMediaBytes", 0L),
                                vaultNotesBytes = json.optLong("vaultNotesBytes", 0L),
                                authAndLogsBytes = json.optLong("authAndLogsBytes", 0L),
                                logsFileBytes = json.optLong("logsFileBytes", 0L),
                                viewOnceCount = json.optInt("viewOnceCount", 0),
                                deletedCount = json.optInt("deletedCount", 0),
                                savedMediaCount = json.optInt("savedMediaCount", 0),
                                notesCount = json.optInt("notesCount", 0)
                            )
                        }
                    }
                } catch (_: Exception) {
                }
            }
            com.example.service.StorageReviewManager.scanBreakdown(context)
        }

    suspend fun purgeStorageTarget(target: String, engineRunning: Boolean): Long = withContext(Dispatchers.IO) {
        if (engineRunning) {
            try {
                val body = JSONObject().put("target", target).toString()
                val req = Request.Builder()
                    .url("$BASE_HTTP_URL/api/storage/purge")
                    .post(body.toRequestBody(JSON_MEDIA_TYPE))
                    .build()
                client.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val json = JSONObject(resp.body?.string() ?: "{}")
                        return@withContext json.optLong("freedBytes", 0L)
                    }
                }
            } catch (_: Exception) {
            }
        }
        when (target) {
            "logs" -> com.example.service.StorageReviewManager.clearLogFiles(context)
            "deleted" -> com.example.service.StorageReviewManager.purgeDeletedMedia(context)
            "view_once" -> com.example.service.StorageReviewManager.clearViewOnceCache(context)
            else -> 0L
        }
    }

    fun openLogsWebSocket(
        onStatusChange: (Boolean) -> Unit,
        onLogReceived: (LogEntry) -> Unit
    ): WebSocket {
        val req = Request.Builder().url(WS_LOGS_URL).build()
        return client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                onStatusChange(true)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                try {
                    val obj = JSONObject(text)
                    val entry = LogEntry(
                        id = obj.optString("id").ifBlank { UUID.randomUUID().toString() },
                        ts = obj.optString("ts").ifBlank { obj.optString("timestamp", "--:--:--") },
                        level = LogLevel.fromString(obj.optString("level", "INFO")),
                        tag = obj.optString("tag", "Nancy-Bot"),
                        msg = obj.optString("msg").ifBlank { obj.optString("message", text) }
                    )
                    onLogReceived(entry)
                } catch (_: Exception) {
                    onLogReceived(
                        LogEntry(
                            id = UUID.randomUUID().toString(),
                            ts = "--:--:--",
                            level = LogLevel.INFO,
                            tag = "Nancy-Bot",
                            msg = text
                        )
                    )
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                onStatusChange(false)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                onStatusChange(false)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                onStatusChange(false)
            }
        })
    }
}
