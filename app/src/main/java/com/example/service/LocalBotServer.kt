package com.example.service

import android.content.Context
import android.os.Debug
import com.example.model.BotConfig
import com.example.model.ConfigJsonMapper
import com.example.model.LogEntry
import com.example.model.LogLevel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Base64
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

class LocalBotServer(
    private val context: Context,
    private val projectDir: File,
    private val wakeLockCheck: () -> Boolean,
    private val onBotConfigChanged: (String) -> Unit,
    private val onWhatsAppStateChanged: (Boolean, String) -> Unit
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var serverSocket: ServerSocket? = null
    private val running = AtomicBoolean(false)
    private val startTimestampMs = System.currentTimeMillis()
    private val wsClients = CopyOnWriteArrayList<WebSocketClient>()
    private val logHistory = CopyOnWriteArrayList<LogEntry>()
    private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.US)

    companion object {
        const val BAILEYS_INACTIVE_ERROR =
            "Baileys runtime not active — install Embedded Terminal Bootstrap & run 'node index.js' (or use Termux Mode)"
    }

    @Volatile
    private var authState: String = "disconnected"

    @Volatile
    private var authQr: String = ""

    @Volatile
    private var authPairingCode: String = ""

    @Volatile
    private var authError: String = ""

    private val configFile: File
        get() = File(projectDir, "config.json")

    private val installer = NpmTarballInstaller(projectDir) { level, tag, msg ->
        emitLog(level, tag, msg)
    }

    /**
     * Starts the local HTTP + WebSocket bridge on 127.0.0.1:3000 and blocks
     * on the accept loop until stopped or an error occurs (enabling crash recovery).
     */
    fun startBlocking(nativeNodeLoaded: Boolean) {
        if (running.getAndSet(true)) return

        val socket = ServerSocket(3000, 50, InetAddress.getByName("127.0.0.1"))
        serverSocket = socket

        val cfg = readConfigSafe()
        onBotConfigChanged(cfg.profile.botName)

        emitLog(LogLevel.INFO, cfg.profile.botName, "Bridge active on http://127.0.0.1:3000")
        emitLog(LogLevel.INFO, cfg.profile.botName, "Workspace: ${projectDir.absolutePath}")
        emitLog(
            LogLevel.INFO,
            cfg.profile.botName,
            "Loaded config.json (${cfg.profile.botName}, prefix '${cfg.profile.prefix}')"
        )

        authState = "disconnected"
        authQr = ""
        authPairingCode = ""
        authError = if (nativeNodeLoaded) "" else BAILEYS_INACTIVE_ERROR
        onWhatsAppStateChanged(false, authState)

        if (!nativeNodeLoaded) {
            emitLog(
                LogLevel.WARN,
                cfg.profile.botName,
                BAILEYS_INACTIVE_ERROR
            )
            emitLog(
                LogLevel.INFO,
                cfg.profile.botName,
                "Running JVM bridge for 127.0.0.1:3000, config.json, WS logs, Vault & npm installer."
            )
        }

        while (running.get() && !socket.isClosed) {
            try {
                val client = socket.accept()
                scope.launch { handleClient(client, nativeNodeLoaded) }
            } catch (e: Exception) {
                if (!running.get()) break
                throw e
            }
        }
    }

    fun stop() {
        running.set(false)
        emitLog(LogLevel.WARN, currentBotName(), "Shutting down local bridge on port 3000...")
        wsClients.forEach { it.close() }
        wsClients.clear()
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        scope.cancel()
    }

    fun uptimeSeconds(): Long = ((System.currentTimeMillis() - startTimestampMs) / 1000L).coerceAtLeast(0L)

    fun currentBotName(): String = readConfigSafe().profile.botName

    fun emitLog(level: LogLevel, tag: String, msg: String) {
        val entry = LogEntry(
            id = UUID.randomUUID().toString(),
            ts = timeFormat.format(Date()),
            level = level,
            tag = tag,
            msg = msg
        )
        logHistory.add(entry)
        while (logHistory.size > 400) {
            logHistory.removeAt(0)
        }
        val json = logEntryToJson(entry).toString()
        for (client in wsClients) {
            client.sendText(json)
        }
    }

    private fun logEntryToJson(entry: LogEntry): JSONObject {
        return JSONObject().apply {
            put("id", entry.id)
            put("ts", entry.ts)
            put("level", entry.level.name)
            put("tag", entry.tag)
            put("msg", entry.msg)
        }
    }

    private fun handleClient(socket: Socket, nativeNodeLoaded: Boolean) {
        try {
            val input = BufferedInputStream(socket.getInputStream())
            val output = socket.getOutputStream()

            val requestLine = readLineCrlf(input) ?: return
            val parts = requestLine.split(" ")
            if (parts.size < 2) return
            val method = parts[0].uppercase(Locale.US)
            val path = parts[1].substringBefore("?")

            val headers = mutableMapOf<String, String>()
            while (true) {
                val line = readLineCrlf(input) ?: break
                if (line.isEmpty()) break
                val colon = line.indexOf(':')
                if (colon > 0) {
                    headers[line.substring(0, colon).trim().lowercase(Locale.US)] =
                        line.substring(colon + 1).trim()
                }
            }

            if (path == "/logs" && headers["upgrade"]?.equals("websocket", ignoreCase = true) == true) {
                handleWebSocketUpgrade(socket, input, output, headers)
                return
            }

            val contentLength = headers["content-length"]?.toIntOrNull() ?: 0
            val bodyBytes = if (contentLength > 0) readExactBytes(input, contentLength) else ByteArray(0)
            val bodyStr = String(bodyBytes, Charsets.UTF_8)

            when {
                method == "GET" && path == "/api/status" -> {
                    val runtime = Runtime.getRuntime()
                    val usedJvmMb = (runtime.totalMemory() - runtime.freeMemory()) / (1024L * 1024L)
                    val nativeHeapMb = Debug.getNativeHeapAllocatedSize() / (1024L * 1024L)
                    val totalRamMb = (usedJvmMb + nativeHeapMb).coerceAtLeast(1L)
                    val maxHeapMb = runtime.maxMemory() / (1024L * 1024L)
                    val botName = currentBotName()
                    val payload = JSONObject().apply {
                        put("engineRunning", running.get())
                        put("whatsappConnected", authState == "open")
                        put("whatsappStatusLabel", authState)
                        put("uptimeSeconds", uptimeSeconds())
                        put("ramMb", totalRamMb)
                        put("maxHeapMb", maxHeapMb)
                        put("runtimeMode", if (nativeNodeLoaded) "Native Node.js" else "Embedded Local Engine")
                        put("wakeLockActive", wakeLockCheck())
                        put("nativeNodeLoaded", nativeNodeLoaded)
                        put("botName", botName)
                    }
                    sendHttpJson(output, 200, "OK", payload.toString())
                }

                method == "GET" && path == "/api/config" -> {
                    val cfg = readConfigSafe()
                    sendHttpJson(output, 200, "OK", ConfigJsonMapper.toJson(cfg).toString())
                }

                method == "POST" && path == "/api/config" -> {
                    val parsed = JSONObject(bodyStr)
                    val scanned = PluginScanner.scanCategories(projectDir)
                    val cfg = ConfigJsonMapper.fromJson(parsed, scanned)
                    val normalizedJson = ConfigJsonMapper.toJson(cfg)
                    configFile.writeText(normalizedJson.toString(2))
                    EnvFileManager.syncProfileToEnv(projectDir, cfg.profile)
                    onBotConfigChanged(cfg.profile.botName)
                    emitLog(
                        LogLevel.INFO,
                        cfg.profile.botName,
                        "config.json updated (${cfg.profile.botName}, prefix '${cfg.profile.prefix}', autoRead=${cfg.profile.autoRead}, antiDelete=${cfg.profile.antiDelete})"
                    )
                    val resp = JSONObject().apply {
                        put("ok", true)
                        put("config", normalizedJson)
                    }
                    sendHttpJson(output, 200, "OK", resp.toString())
                }

                method == "GET" && path == "/api/env" -> {
                    val snap = EnvFileManager.getSnapshot(projectDir)
                    sendHttpJson(output, 200, "OK", envSnapshotToJson(snap).toString())
                }

                method == "POST" && path == "/api/env" -> {
                    try {
                        val reqObj = JSONObject(bodyStr)
                        val key = reqObj.optString("key", "")
                        val value = reqObj.optString("value", "")
                        val (entry, snap) = EnvFileManager.setVar(projectDir, key, value)
                        onBotConfigChanged(currentBotName())
                        val masked = EnvFileManager.maskLogValue(entry.key, entry.value)
                        emitLog(LogLevel.ENV, "ENV", "UPDATED ${entry.key}=$masked")
                        val payload = envSnapshotToJson(snap).apply {
                            put("entry", envEntryToJson(entry))
                        }
                        sendHttpJson(output, 200, "OK", payload.toString())
                    } catch (e: Exception) {
                        sendHttpJson(
                            output,
                            400,
                            "Bad Request",
                            JSONObject().put("ok", false).put("error", e.message ?: "Invalid variable").toString()
                        )
                    }
                }

                method == "POST" && path == "/api/env/raw" -> {
                    try {
                        val reqObj = JSONObject(bodyStr)
                        val raw = reqObj.optString("raw", "")
                        val snap = EnvFileManager.saveRaw(projectDir, raw)
                        onBotConfigChanged(currentBotName())
                        emitLog(LogLevel.ENV, "ENV", "UPDATED .env raw (${snap.entries.size} vars, secrets masked)")
                        sendHttpJson(output, 200, "OK", envSnapshotToJson(snap).toString())
                    } catch (e: Exception) {
                        sendHttpJson(
                            output,
                            400,
                            "Bad Request",
                            JSONObject().put("ok", false).put("error", e.message ?: "Invalid .env syntax").toString()
                        )
                    }
                }

                method == "POST" && path == "/api/env/restore" -> {
                    try {
                        val snap = EnvFileManager.restoreBackup(projectDir)
                        onBotConfigChanged(currentBotName())
                        emitLog(LogLevel.ENV, "ENV", "RESTORED .env from .env.bak (${snap.entries.size} vars)")
                        sendHttpJson(output, 200, "OK", envSnapshotToJson(snap).toString())
                    } catch (e: Exception) {
                        sendHttpJson(
                            output,
                            400,
                            "Bad Request",
                            JSONObject().put("ok", false).put("error", e.message ?: "Restore failed").toString()
                        )
                    }
                }

                method == "DELETE" && path.startsWith("/api/env/") -> {
                    try {
                        val rawKey = java.net.URLDecoder.decode(path.removePrefix("/api/env/"), "UTF-8")
                        val key = EnvFileManager.normalizeKey(rawKey)
                        val (existed, snap) = EnvFileManager.deleteVar(projectDir, key)
                        onBotConfigChanged(currentBotName())
                        emitLog(LogLevel.ENV, "ENV", "DELETED $key")
                        val payload = envSnapshotToJson(snap).put("existed", existed)
                        sendHttpJson(output, 200, "OK", payload.toString())
                    } catch (e: Exception) {
                        sendHttpJson(
                            output,
                            400,
                            "Bad Request",
                            JSONObject().put("ok", false).put("error", e.message ?: "Delete failed").toString()
                        )
                    }
                }

                method == "GET" && path == "/api/auth/status" -> {
                    val effectiveError = if (!nativeNodeLoaded && authState == "disconnected" && authError.isBlank()) {
                        BAILEYS_INACTIVE_ERROR
                    } else {
                        authError
                    }
                    val payload = JSONObject().apply {
                        put("state", authState)
                        put("qr", authQr)
                        put("pairingCode", authPairingCode)
                        put("error", effectiveError)
                    }
                    sendHttpJson(output, 200, "OK", payload.toString())
                }

                method == "POST" && path == "/api/auth/update" -> {
                    try {
                        val reqObj = JSONObject(bodyStr)
                        val nextState = reqObj.optString("state", authState).trim().ifBlank { "disconnected" }
                        authState = nextState
                        if (reqObj.has("qr")) {
                            authQr = reqObj.optString("qr", "")
                        }
                        if (reqObj.has("pairingCode")) {
                            authPairingCode = reqObj.optString("pairingCode", "")
                        }
                        authError = reqObj.optString("error", "")
                        onWhatsAppStateChanged(authState == "open", authState)
                        val botName = currentBotName()
                        when {
                            authState == "open" ->
                                emitLog(LogLevel.INFO, botName, "WhatsApp Multi-Device connected (Baileys open).")
                            authState == "pairing" && authPairingCode.isNotBlank() ->
                                emitLog(LogLevel.INFO, botName, "Baileys pairing code received: $authPairingCode")
                            authState == "qr" && authQr.isNotBlank() ->
                                emitLog(LogLevel.INFO, botName, "Baileys QR update received.")
                            authError.isNotBlank() ->
                                emitLog(LogLevel.WARN, botName, "WhatsApp auth update ($authState): $authError")
                        }
                        sendHttpJson(
                            output,
                            200,
                            "OK",
                            JSONObject()
                                .put("ok", true)
                                .put("state", authState)
                                .put("qr", authQr)
                                .put("pairingCode", authPairingCode)
                                .put("error", authError)
                                .toString()
                        )
                    } catch (e: Exception) {
                        sendHttpJson(
                            output,
                            400,
                            "Bad Request",
                            JSONObject().put("ok", false).put("error", e.message ?: "Invalid auth payload").toString()
                        )
                    }
                }

                method == "POST" && path == "/api/auth/qr" -> {
                    if (!nativeNodeLoaded) {
                        authState = "disconnected"
                        authQr = ""
                        authPairingCode = ""
                        authError = BAILEYS_INACTIVE_ERROR
                        onWhatsAppStateChanged(false, "disconnected")
                        emitLog(LogLevel.WARN, currentBotName(), BAILEYS_INACTIVE_ERROR)
                        sendHttpJson(
                            output,
                            503,
                            "Service Unavailable",
                            JSONObject()
                                .put("ok", false)
                                .put("state", "disconnected")
                                .put("error", BAILEYS_INACTIVE_ERROR)
                                .toString()
                        )
                    } else {
                        sendHttpJson(
                            output,
                            503,
                            "Service Unavailable",
                            JSONObject()
                                .put("ok", false)
                                .put("state", authState)
                                .put("error", "Waiting for Baileys runtime QR event.")
                                .toString()
                        )
                    }
                }

                method == "POST" && path == "/api/auth/pair" -> {
                    if (!nativeNodeLoaded) {
                        authState = "disconnected"
                        authQr = ""
                        authPairingCode = ""
                        authError = BAILEYS_INACTIVE_ERROR
                        onWhatsAppStateChanged(false, "disconnected")
                        emitLog(LogLevel.WARN, currentBotName(), BAILEYS_INACTIVE_ERROR)
                        sendHttpJson(
                            output,
                            503,
                            "Service Unavailable",
                            JSONObject()
                                .put("ok", false)
                                .put("state", "disconnected")
                                .put("error", BAILEYS_INACTIVE_ERROR)
                                .toString()
                        )
                    } else {
                        val reqObj = JSONObject(bodyStr)
                        val digits = reqObj.optString("phoneNumber", "").replace(Regex("[^0-9]"), "")
                        if (digits.length < 8 || digits.length > 15) {
                            emitLog(LogLevel.ERROR, currentBotName(), "Invalid pairing phone number: '${reqObj.optString("phoneNumber")}'")
                            sendHttpJson(
                                output,
                                400,
                                "Bad Request",
                                JSONObject()
                                    .put("ok", false)
                                    .put("error", "Enter a valid international phone number (8-15 digits, e.g. 923000000000)")
                                    .toString()
                            )
                        } else {
                            sendHttpJson(
                                output,
                                503,
                                "Service Unavailable",
                                JSONObject()
                                    .put("ok", false)
                                    .put("state", "disconnected")
                                    .put("error", BAILEYS_INACTIVE_ERROR)
                                    .toString()
                            )
                        }
                    }
                }

                method == "POST" && path == "/api/auth/disconnect" -> {
                    authState = "disconnected"
                    authQr = ""
                    authPairingCode = ""
                    authError = if (nativeNodeLoaded) "" else BAILEYS_INACTIVE_ERROR
                    onWhatsAppStateChanged(false, "disconnected")
                    emitLog(LogLevel.WARN, currentBotName(), "WhatsApp Multi-Device session disconnected.")
                    sendHttpJson(output, 200, "OK", JSONObject().put("ok", true).toString())
                }

                method == "GET" && path == "/api/packages" -> {
                    val list = installer.listPackages()
                    val arr = JSONArray()
                    for (pkg in list) {
                        arr.put(
                            JSONObject().apply {
                                put("name", pkg.name)
                                put("version", pkg.version)
                                put("installedOnDisk", pkg.installedOnDisk)
                                put("sizeKb", pkg.sizeKb)
                            }
                        )
                    }
                    sendHttpJson(output, 200, "OK", JSONObject().put("packages", arr).toString())
                }

                method == "POST" && path == "/api/packages/install" -> {
                    val reqObj = JSONObject(bodyStr)
                    val pkgName = reqObj.optString("name", "").trim()
                    val result = installer.installPackage(pkgName)
                    if (result.isSuccess) {
                        val pkg = result.getOrThrow()
                        val resp = JSONObject().apply {
                            put("ok", true)
                            put("package", JSONObject().apply {
                                put("name", pkg.name)
                                put("version", pkg.version)
                                put("installedOnDisk", pkg.installedOnDisk)
                                put("sizeKb", pkg.sizeKb)
                            })
                        }
                        sendHttpJson(output, 200, "OK", resp.toString())
                    } else {
                        val err = result.exceptionOrNull()
                        val code = if (err is NativeAddonException) 422 else 400
                        val reason = if (err is NativeAddonException) "Unprocessable Entity" else "Bad Request"
                        val resp = JSONObject().apply {
                            put("ok", false)
                            put("nativeAddonBlocked", err is NativeAddonException)
                            put("error", err?.message ?: "Install failed")
                        }
                        sendHttpJson(output, code, reason, resp.toString())
                    }
                }

                method == "POST" && path == "/api/packages/remove" -> {
                    val reqObj = JSONObject(bodyStr)
                    val pkgName = reqObj.optString("name", "").trim()
                    val result = installer.removePackage(pkgName)
                    if (result.isSuccess) {
                        if (pkgName == "@whiskeysockets/baileys") {
                            authState = "disconnected"
                            authQr = ""
                            authPairingCode = ""
                            onWhatsAppStateChanged(false, authState)
                        }
                        sendHttpJson(output, 200, "OK", JSONObject().put("ok", true).toString())
                    } else {
                        sendHttpJson(
                            output,
                            400,
                            "Bad Request",
                            JSONObject().put("ok", false)
                                .put("error", result.exceptionOrNull()?.message ?: "Remove failed")
                                .toString()
                        )
                    }
                }

                method == "POST" && path == "/api/plugins/reload" -> {
                    val scanned = PluginScanner.scanCategories(projectDir)
                    val cfg = readConfigSafe()
                    val merged = ConfigJsonMapper.fromJson(ConfigJsonMapper.toJson(cfg), scanned)
                    configFile.writeText(ConfigJsonMapper.toJson(merged).toString(2))
                    val total = merged.categories.sumOf { it.features.size }
                    emitLog(
                        LogLevel.PLUGIN,
                        "PluginLoader",
                        "Hot-reloaded $total commands across ${merged.categories.size} categories"
                    )
                    sendHttpJson(
                        output,
                        200,
                        "OK",
                        JSONObject().put("ok", true).put("count", total).toString()
                    )
                }

                method == "GET" && path == "/api/vault/items" -> {
                    val items = com.example.vault.VaultRepository.listItems(projectDir)
                    val arr = JSONArray()
                    for (it in items) {
                        arr.put(com.example.vault.VaultRepository.itemToJson(it))
                    }
                    sendHttpJson(output, 200, "OK", JSONObject().put("items", arr).toString())
                }

                method == "POST" && path == "/api/vault/ingest" -> {
                    val parsed = JSONObject(bodyStr)
                    val item = com.example.vault.VaultRepository.ingestFromJson(projectDir, parsed)
                    emitLog(
                        LogLevel.INFO,
                        "VAULT",
                        "Encrypted ${item.bucket.dirName}/${item.mediaType} (${item.sizeBytes} B) saved to vault/"
                    )
                    sendHttpJson(
                        output,
                        200,
                        "OK",
                        JSONObject()
                            .put("ok", true)
                            .put("item", com.example.vault.VaultRepository.itemToJson(item))
                            .toString()
                    )
                }

                method == "DELETE" && path.startsWith("/api/vault/item/") -> {
                    val rawId = path.removePrefix("/api/vault/item/")
                    val id = java.net.URLDecoder.decode(rawId, "UTF-8")
                    val freed = com.example.vault.VaultRepository.deleteItem(projectDir, id)
                    emitLog(LogLevel.WARN, "VAULT", "Wiped vault item $id ($freed bytes freed)")
                    sendHttpJson(
                        output,
                        200,
                        "OK",
                        JSONObject().put("ok", true).put("freedBytes", freed).toString()
                    )
                }

                method == "GET" && path == "/api/vault/notes" -> {
                    val notes = com.example.vault.VaultRepository.listNotes(projectDir)
                    val arr = JSONArray()
                    for (n in notes) {
                        arr.put(
                            JSONObject().apply {
                                put("id", n.id)
                                put("title", n.title)
                                put("content", n.content)
                                put("sender", n.sender)
                                put("chatId", n.chatId)
                                put("chatName", n.chatName)
                                put("tags", JSONArray(n.tags))
                                put("updatedAt", n.updatedAt)
                            }
                        )
                    }
                    sendHttpJson(output, 200, "OK", JSONObject().put("notes", arr).toString())
                }

                method == "POST" && path == "/api/vault/notes" -> {
                    val parsed = JSONObject(bodyStr)
                    val note = com.example.vault.VaultRepository.upsertNote(
                        botDir = projectDir,
                        id = parsed.optString("id").takeIf { it.isNotBlank() },
                        title = parsed.optString("title", "Untitled Note"),
                        content = parsed.optString("content", "")
                    )
                    emitLog(LogLevel.INFO, "VAULT", "Synced note '${note.title}' to Encrypted Vault")
                    sendHttpJson(
                        output,
                        200,
                        "OK",
                        JSONObject().put("ok", true).put("id", note.id).toString()
                    )
                }

                method == "GET" && path == "/api/storage/breakdown" -> {
                    val bd = StorageReviewManager.scanBreakdown(context)
                    val payload = JSONObject().apply {
                        put("isBotSetup", bd.isBotSetup)
                        put("totalBotBytes", bd.totalBotBytes)
                        put("freeDeviceBytes", bd.freeDeviceBytes)
                        put("totalDeviceBytes", bd.totalDeviceBytes)
                        put("nodeModulesBytes", bd.nodeModulesBytes)
                        put("pluginsBytes", bd.pluginsBytes)
                        put("commandsBytes", bd.commandsBytes)
                        put("vaultViewOnceBytes", bd.vaultViewOnceBytes)
                        put("vaultDeletedBytes", bd.vaultDeletedBytes)
                        put("vaultSavedMediaBytes", bd.vaultSavedMediaBytes)
                        put("vaultNotesBytes", bd.vaultNotesBytes)
                        put("authAndLogsBytes", bd.authAndLogsBytes)
                        put("logsFileBytes", bd.logsFileBytes)
                        put("viewOnceCount", bd.viewOnceCount)
                        put("deletedCount", bd.deletedCount)
                        put("savedMediaCount", bd.savedMediaCount)
                        put("notesCount", bd.notesCount)
                    }
                    sendHttpJson(output, 200, "OK", payload.toString())
                }

                method == "POST" && path == "/api/storage/purge" -> {
                    val parsed = JSONObject(bodyStr)
                    val freed = when (parsed.optString("target")) {
                        "logs" -> {
                            logHistory.clear()
                            StorageReviewManager.clearLogFiles(context)
                        }
                        "deleted" -> StorageReviewManager.purgeDeletedMedia(context)
                        "view_once" -> StorageReviewManager.clearViewOnceCache(context)
                        else -> 0L
                    }
                    emitLog(LogLevel.DISK, "STORAGE", "Purged ${parsed.optString("target")} ($freed bytes freed)")
                    sendHttpJson(output, 200, "OK", JSONObject().put("ok", true).put("freedBytes", freed).toString())
                }

                else -> {
                    sendHttpJson(output, 404, "Not Found", JSONObject().put("error", "Not found").toString())
                }
            }
            socket.close()
        } catch (_: Exception) {
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun handleWebSocketUpgrade(
        socket: Socket,
        input: BufferedInputStream,
        output: OutputStream,
        headers: Map<String, String>
    ) {
        val wsKey = headers["sec-websocket-key"]
        if (wsKey.isNullOrBlank()) {
            socket.close()
            return
        }
        val acceptRaw = MessageDigest.getInstance("SHA-1")
            .digest((wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray(Charsets.US_ASCII))
        val acceptKey = Base64.getEncoder().encodeToString(acceptRaw)

        val handshake = (
            "HTTP/1.1 101 Switching Protocols\r\n" +
                "Upgrade: websocket\r\n" +
                "Connection: Upgrade\r\n" +
                "Sec-WebSocket-Accept: $acceptKey\r\n\r\n"
            ).toByteArray(Charsets.US_ASCII)
        output.write(handshake)
        output.flush()

        val client = WebSocketClient(socket, output)
        wsClients.add(client)

        for (entry in logHistory) {
            client.sendText(logEntryToJson(entry).toString())
        }
        client.sendText(
            logEntryToJson(
                LogEntry(
                    id = UUID.randomUUID().toString(),
                    ts = timeFormat.format(Date()),
                    level = LogLevel.INFO,
                    tag = currentBotName(),
                    msg = "Stream attached to ws://127.0.0.1:3000/logs"
                )
            ).toString()
        )

        try {
            while (running.get() && !socket.isClosed) {
                val b1 = input.read()
                if (b1 == -1) break
                val b2 = input.read()
                if (b2 == -1) break
                val opcode = b1 and 0x0F
                val masked = (b2 and 0x80) != 0
                var len = (b2 and 0x7F).toLong()
                if (len == 126L) {
                    val hi = input.read()
                    val lo = input.read()
                    if (hi == -1 || lo == -1) break
                    len = ((hi shl 8) or lo).toLong()
                } else if (len == 127L) {
                    val lenBytes = readExactBytes(input, 8)
                    len = 0L
                    for (b in lenBytes) {
                        len = (len shl 8) or (b.toLong() and 0xFF)
                    }
                }
                val mask = if (masked) readExactBytes(input, 4) else null
                val payload = if (len > 0) readExactBytes(input, len.toInt().coerceAtMost(65536)) else ByteArray(0)
                if (mask != null) {
                    for (i in payload.indices) {
                        payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
                    }
                }
                when (opcode) {
                    0x8 -> break
                    0x9 -> client.sendPong(payload)
                    0x1 -> {
                        val msg = String(payload, Charsets.UTF_8).trim()
                        if (msg.isNotEmpty()) {
                            emitLog(LogLevel.MESSAGE, currentBotName(), msg)
                        }
                    }
                }
            }
        } catch (_: Exception) {
        } finally {
            wsClients.remove(client)
            client.close()
        }
    }

    private fun readConfigSafe(): BotConfig {
        val scanned = PluginScanner.scanCategories(projectDir)
        return try {
            if (configFile.exists()) {
                ConfigJsonMapper.fromJson(JSONObject(configFile.readText()), scanned)
            } else {
                BotConfig(
                    profile = PluginScanner.readProfileDefaultsFromConfigJs(projectDir),
                    categories = scanned
                ).also {
                    configFile.writeText(ConfigJsonMapper.toJson(it).toString(2))
                }
            }
        } catch (_: Exception) {
            BotConfig(categories = scanned)
        }
    }

    private fun envEntryToJson(entry: com.example.model.EnvVarEntry): JSONObject {
        return JSONObject().apply {
            put("key", entry.key)
            put("value", entry.value)
            put("category", entry.category.name)
            put("isSecret", entry.isSecret)
            put("isCritical", entry.isCritical)
            put("lineNumber", entry.lineNumber)
        }
    }

    private fun envSnapshotToJson(snap: com.example.model.EnvEditorSnapshot): JSONObject {
        val entriesArr = JSONArray()
        for (e in snap.entries) {
            entriesArr.put(envEntryToJson(e))
        }
        val issuesArr = JSONArray()
        for (iss in snap.issues) {
            issuesArr.put(
                JSONObject().apply {
                    put("lineNumber", iss.lineNumber)
                    put("lineText", iss.lineText)
                    put("message", iss.message)
                }
            )
        }
        return JSONObject().apply {
            put("ok", true)
            put("entries", entriesArr)
            put("raw", snap.rawText)
            put("hasBackup", snap.hasBackup)
            put("issues", issuesArr)
            put("detectedKeys", JSONArray(snap.detectedKeys))
        }
    }

    private fun sendHttpJson(output: OutputStream, code: Int, reason: String, jsonBody: String) {
        val bytes = jsonBody.toByteArray(Charsets.UTF_8)
        val headers = (
            "HTTP/1.1 $code $reason\r\n" +
                "Content-Type: application/json; charset=utf-8\r\n" +
                "Content-Length: ${bytes.size}\r\n" +
                "Connection: close\r\n\r\n"
            ).toByteArray(Charsets.US_ASCII)
        output.write(headers)
        output.write(bytes)
        output.flush()
    }

    private fun readLineCrlf(input: InputStream): String? {
        val out = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b == -1) {
                return if (out.size() == 0) null else out.toString(Charsets.US_ASCII.name())
            }
            if (b == '\n'.code) {
                val arr = out.toByteArray()
                val end = if (arr.isNotEmpty() && arr.last() == '\r'.code.toByte()) arr.size - 1 else arr.size
                return String(arr, 0, end, Charsets.US_ASCII)
            }
            out.write(b)
        }
    }

    private fun readExactBytes(input: InputStream, count: Int): ByteArray {
        val buf = ByteArray(count)
        var offset = 0
        while (offset < count) {
            val read = input.read(buf, offset, count - offset)
            if (read == -1) break
            offset += read
        }
        return if (offset == count) buf else buf.copyOf(offset)
    }

    private class WebSocketClient(
        private val socket: Socket,
        private val output: OutputStream
    ) {
        private val writeLock = Any()

        fun sendText(text: String) {
            sendFrame(0x81, text.toByteArray(Charsets.UTF_8))
        }

        fun sendPong(payload: ByteArray) {
            sendFrame(0x8A, payload)
        }

        private fun sendFrame(firstByte: Int, payload: ByteArray) {
            synchronized(writeLock) {
                if (socket.isClosed) return
                try {
                    val len = payload.size
                    val header = when {
                        len < 126 -> byteArrayOf(firstByte.toByte(), len.toByte())
                        len < 65536 -> byteArrayOf(
                            firstByte.toByte(),
                            126.toByte(),
                            ((len ushr 8) and 0xFF).toByte(),
                            (len and 0xFF).toByte()
                        )
                        else -> {
                            val l = len.toLong()
                            byteArrayOf(
                                firstByte.toByte(),
                                127.toByte(),
                                ((l ushr 56) and 0xFF).toByte(),
                                ((l ushr 48) and 0xFF).toByte(),
                                ((l ushr 40) and 0xFF).toByte(),
                                ((l ushr 32) and 0xFF).toByte(),
                                ((l ushr 24) and 0xFF).toByte(),
                                ((l ushr 16) and 0xFF).toByte(),
                                ((l ushr 8) and 0xFF).toByte(),
                                (l and 0xFF).toByte()
                            )
                        }
                    }
                    output.write(header)
                    output.write(payload)
                    output.flush()
                } catch (_: Exception) {
                    close()
                }
            }
        }

        fun close() {
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }
}
