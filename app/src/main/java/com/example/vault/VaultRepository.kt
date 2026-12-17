package com.example.vault

import android.content.Context
import com.example.model.VaultBucket
import okio.ByteString.Companion.decodeBase64
import com.example.model.VaultItem
import com.example.model.VaultNote
import com.example.service.BotSetupManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

object VaultRepository {
    private const val VAULT_DIR_NAME = "vault"
    private const val INDEX_FILE = "index.json"
    private const val NOTES_SYNC_FILE = "notes_sync.json"

    private val lock = Any()

    fun getVaultDir(context: Context): File = File(BotSetupManager.getBotDir(context), VAULT_DIR_NAME)

    fun ensureVaultLayout(botDir: File): File {
        val vaultDir = File(botDir, VAULT_DIR_NAME)
        vaultDir.mkdirs()
        touchNoMedia(vaultDir)
        for (bucket in VaultBucket.entries) {
            val sub = File(vaultDir, bucket.dirName)
            sub.mkdirs()
            touchNoMedia(sub)
        }
        for (mediaSub in listOf("image", "video", "audio", "sticker", "document")) {
            val dir = File(File(vaultDir, VaultBucket.SAVED_MEDIA.dirName), mediaSub)
            dir.mkdirs()
            touchNoMedia(dir)
        }
        return vaultDir
    }

    private fun touchNoMedia(dir: File) {
        val nomedia = File(dir, ".nomedia")
        if (!nomedia.exists()) {
            runCatching { nomedia.createNewFile() }
        }
    }

    fun listItems(botDir: File, bucket: VaultBucket? = null): List<VaultItem> {
        synchronized(lock) {
            val vaultDir = ensureVaultLayout(botDir)
            val all = readIndex(vaultDir)
            return if (bucket == null) all else all.filter { it.bucket == bucket }
        }
    }

    fun ingestFromJson(botDir: File, json: JSONObject): VaultItem {
        synchronized(lock) {
            val vaultDir = ensureVaultLayout(botDir)
            if (json.optString("action") == "delete_note") {
                val id = json.optString("id")
                val title = json.optString("title")
                deleteNoteInternal(vaultDir, id, title)
                return VaultItem(
                    id = id,
                    bucket = VaultBucket.NOTES,
                    mediaType = "note",
                    sender = "",
                    senderName = "",
                    deletedBy = "",
                    chatId = "",
                    chatName = "",
                    title = title,
                    caption = "",
                    text = "",
                    quotedText = "",
                    fileName = "",
                    mimeType = "",
                    timestamp = System.currentTimeMillis(),
                    encryptedRelPath = "",
                    encScheme = "keystore-gcm",
                    sizeBytes = 0L
                )
            }

            val id = sanitizeId(json.optString("id").ifBlank { UUID.randomUUID().toString() })
            val bucket = VaultBucket.fromString(json.optString("bucket", "saved_media"))
            val mediaType = json.optString("mediaType", if (bucket == VaultBucket.NOTES) "note" else "text")
                .lowercase()
                .ifBlank { "text" }

            val base64 = json.optString("dataBase64", "")
            val textVal = json.optString("text", "")
            val captionVal = json.optString("caption", "")
            val rawBytes = when {
                base64.isNotBlank() -> base64.decodeBase64()?.toByteArray()
                    ?: throw IllegalArgumentException("Invalid base64 media payload")
                textVal.isNotBlank() -> textVal.toByteArray(Charsets.UTF_8)
                captionVal.isNotBlank() -> captionVal.toByteArray(Charsets.UTF_8)
                else -> ByteArray(0)
            }

            val targetDir = if (bucket == VaultBucket.SAVED_MEDIA && mediaType in setOf("image", "video", "audio", "sticker", "document")) {
                File(File(vaultDir, bucket.dirName), mediaType)
            } else {
                File(vaultDir, bucket.dirName)
            }
            targetDir.mkdirs()

            var relPath = ""
            if (rawBytes.isNotEmpty()) {
                val encBytes = VaultCryptoManager.encrypt(rawBytes, vaultDir)
                val outFile = confineToBase(vaultDir, File(targetDir, "$id.enc"))
                outFile.writeBytes(encBytes)
                relPath = outFile.relativeTo(vaultDir).path
            }

            val item = VaultItem(
                id = id,
                bucket = bucket,
                mediaType = mediaType,
                sender = json.optString("sender", ""),
                senderName = json.optString("senderName", ""),
                deletedBy = json.optString("deletedBy", ""),
                chatId = json.optString("chatId", ""),
                chatName = json.optString("chatName", ""),
                title = json.optString("title", ""),
                caption = captionVal,
                text = textVal,
                quotedText = json.optString("quotedText", ""),
                fileName = json.optString("fileName", ""),
                mimeType = json.optString("mimeType", ""),
                timestamp = json.optLong("timestamp", System.currentTimeMillis()),
                encryptedRelPath = relPath,
                encScheme = "keystore-gcm",
                sizeBytes = rawBytes.size.toLong()
            )

            val current = readIndex(vaultDir).filterNot { it.id == item.id }.toMutableList()
            current.add(0, item)
            writeIndex(vaultDir, current)

            if (bucket == VaultBucket.NOTES) {
                syncNoteEntryToJson(
                    vaultDir = vaultDir,
                    note = VaultNote(
                        id = item.id,
                        title = item.title.ifBlank { "Saved Note" },
                        content = item.text,
                        sender = item.sender,
                        chatId = item.chatId,
                        chatName = item.chatName,
                        updatedAt = item.timestamp
                    )
                )
            }

            return item
        }
    }

    fun decryptItemBytes(botDir: File, item: VaultItem): Result<ByteArray> {
        return runCatching {
            val vaultDir = ensureVaultLayout(botDir)
            if (item.encryptedRelPath.isBlank()) {
                val fallbackText = item.text.ifBlank { item.caption }
                return@runCatching fallbackText.toByteArray(Charsets.UTF_8)
            }
            val file = confineToBase(vaultDir, File(vaultDir, item.encryptedRelPath))
            if (!file.exists()) {
                throw IllegalStateException("Encrypted file missing from vault.")
            }
            VaultCryptoManager.decrypt(file.readBytes(), vaultDir, item.encScheme)
        }
    }

    fun deleteItem(botDir: File, id: String): Long {
        synchronized(lock) {
            val vaultDir = ensureVaultLayout(botDir)
            val current = readIndex(vaultDir)
            val target = current.firstOrNull { it.id == id } ?: return 0L
            var freed = 0L
            if (target.encryptedRelPath.isNotBlank()) {
                val file = confineToBase(vaultDir, File(vaultDir, target.encryptedRelPath))
                if (file.exists()) {
                    freed = file.length()
                    file.delete()
                }
            }
            writeIndex(vaultDir, current.filterNot { it.id == id })
            if (target.bucket == VaultBucket.NOTES) {
                val notes = readNotesSync(vaultDir).filterNot { it.id == id }
                writeNotesSync(vaultDir, notes)
            }
            return freed
        }
    }

    fun listNotes(botDir: File): List<VaultNote> {
        synchronized(lock) {
            val vaultDir = ensureVaultLayout(botDir)
            val synced = readNotesSync(vaultDir)
            val noteItems = readIndex(vaultDir).filter { it.bucket == VaultBucket.NOTES }
            val byId = LinkedHashMap<String, VaultNote>()
            for (n in synced) {
                byId[n.id] = n
            }
            for (item in noteItems) {
                if (!byId.containsKey(item.id)) {
                    val decryptedText = decryptItemBytes(botDir, item)
                        .map { String(it, Charsets.UTF_8) }
                        .getOrDefault(item.text)
                    byId[item.id] = VaultNote(
                        id = item.id,
                        title = item.title.ifBlank { "Saved Note" },
                        content = decryptedText,
                        sender = item.sender,
                        chatId = item.chatId,
                        chatName = item.chatName,
                        updatedAt = item.timestamp
                    )
                }
            }
            return byId.values.sortedByDescending { it.updatedAt }
        }
    }

    fun upsertNote(
        botDir: File,
        id: String?,
        title: String,
        content: String,
        tags: List<String> = listOf("app")
    ): VaultNote {
        synchronized(lock) {
            val vaultDir = ensureVaultLayout(botDir)
            val noteId = sanitizeId(id?.takeIf { it.isNotBlank() } ?: UUID.randomUUID().toString())
            val now = System.currentTimeMillis()
            val cleanTitle = title.trim().ifBlank { "Untitled Note" }
            val cleanContent = content.trim()

            val noteBytes = cleanContent.toByteArray(Charsets.UTF_8)
            val encBytes = VaultCryptoManager.encrypt(noteBytes, vaultDir)
            val outFile = confineToBase(vaultDir, File(File(vaultDir, VaultBucket.NOTES.dirName), "$noteId.enc"))
            outFile.writeBytes(encBytes)

            val note = VaultNote(
                id = noteId,
                title = cleanTitle,
                content = cleanContent,
                tags = tags,
                updatedAt = now
            )
            syncNoteEntryToJson(vaultDir, note)

            val item = VaultItem(
                id = noteId,
                bucket = VaultBucket.NOTES,
                mediaType = "note",
                sender = "App Vault",
                senderName = "Local Owner",
                deletedBy = "",
                chatId = "",
                chatName = "BotEngine Notes",
                title = cleanTitle,
                caption = "",
                text = cleanContent,
                quotedText = "",
                fileName = "$cleanTitle.txt",
                mimeType = "text/plain",
                timestamp = now,
                encryptedRelPath = outFile.relativeTo(vaultDir).path,
                encScheme = "keystore-gcm",
                sizeBytes = noteBytes.size.toLong()
            )
            val current = readIndex(vaultDir).filterNot { it.id == noteId }.toMutableList()
            current.add(0, item)
            writeIndex(vaultDir, current)
            return note
        }
    }

    fun deleteNote(botDir: File, id: String): Long {
        return deleteItem(botDir, id)
    }

    fun purgeBucket(botDir: File, bucket: VaultBucket): Long {
        synchronized(lock) {
            val vaultDir = ensureVaultLayout(botDir)
            val bucketDir = File(vaultDir, bucket.dirName)
            var freed = 0L
            bucketDir.walkTopDown().forEach { f ->
                if (f.isFile && f.name != ".nomedia") {
                    freed += f.length()
                    f.delete()
                }
            }
            touchNoMedia(bucketDir)
            val remaining = readIndex(vaultDir).filterNot { it.bucket == bucket }
            writeIndex(vaultDir, remaining)
            if (bucket == VaultBucket.NOTES) {
                writeNotesSync(vaultDir, emptyList())
            }
            return freed
        }
    }

    private fun deleteNoteInternal(vaultDir: File, id: String, title: String) {
        val current = readIndex(vaultDir)
        val filtered = current.filterNot {
            it.bucket == VaultBucket.NOTES && (it.id == id || it.title.equals(title, ignoreCase = true))
        }
        writeIndex(vaultDir, filtered)
        val notes = readNotesSync(vaultDir).filterNot {
            it.id == id || it.title.equals(title, ignoreCase = true)
        }
        writeNotesSync(vaultDir, notes)
    }

    private fun syncNoteEntryToJson(vaultDir: File, note: VaultNote) {
        val notes = readNotesSync(vaultDir)
            .filterNot { it.id == note.id || it.title.equals(note.title, ignoreCase = true) }
            .toMutableList()
        notes.add(0, note)
        writeNotesSync(vaultDir, notes)
    }

    private fun readIndex(vaultDir: File): List<VaultItem> {
        val file = File(vaultDir, INDEX_FILE)
        if (!file.exists()) return emptyList()
        return runCatching {
            val arr = JSONArray(file.readText())
            val out = mutableListOf<VaultItem>()
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                out.add(itemFromJson(obj))
            }
            out.sortedByDescending { it.timestamp }
        }.getOrDefault(emptyList())
    }

    private fun writeIndex(vaultDir: File, items: List<VaultItem>) {
        val arr = JSONArray()
        for (item in items) {
            arr.put(itemToJson(item))
        }
        File(vaultDir, INDEX_FILE).writeText(arr.toString(2))
    }

    private fun readNotesSync(vaultDir: File): List<VaultNote> {
        val file = File(vaultDir, NOTES_SYNC_FILE)
        if (!file.exists()) return emptyList()
        return runCatching {
            val arr = JSONArray(file.readText())
            val out = mutableListOf<VaultNote>()
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val tagsArr = obj.optJSONArray("tags")
                val tags = buildList {
                    if (tagsArr != null) {
                        for (t in 0 until tagsArr.length()) {
                            add(tagsArr.optString(t))
                        }
                    }
                }
                out.add(
                    VaultNote(
                        id = obj.optString("id"),
                        title = obj.optString("title", "Note"),
                        content = obj.optString("content", ""),
                        sender = obj.optString("sender", ""),
                        chatId = obj.optString("chatId", ""),
                        chatName = obj.optString("chatName", ""),
                        tags = tags,
                        updatedAt = obj.optLong("updatedAt", System.currentTimeMillis())
                    )
                )
            }
            out
        }.getOrDefault(emptyList())
    }

    private fun writeNotesSync(vaultDir: File, notes: List<VaultNote>) {
        val arr = JSONArray()
        for (note in notes) {
            arr.put(
                JSONObject().apply {
                    put("id", note.id)
                    put("title", note.title)
                    put("content", note.content)
                    put("sender", note.sender)
                    put("chatId", note.chatId)
                    put("chatName", note.chatName)
                    put("tags", JSONArray(note.tags))
                    put("updatedAt", note.updatedAt)
                }
            )
        }
        File(vaultDir, NOTES_SYNC_FILE).writeText(arr.toString(2))
    }

    fun itemToJson(item: VaultItem): JSONObject = JSONObject().apply {
        put("id", item.id)
        put("bucket", item.bucket.dirName)
        put("mediaType", item.mediaType)
        put("sender", item.sender)
        put("senderName", item.senderName)
        put("deletedBy", item.deletedBy)
        put("chatId", item.chatId)
        put("chatName", item.chatName)
        put("title", item.title)
        put("caption", item.caption)
        put("text", item.text)
        put("quotedText", item.quotedText)
        put("fileName", item.fileName)
        put("mimeType", item.mimeType)
        put("timestamp", item.timestamp)
        put("encryptedRelPath", item.encryptedRelPath)
        put("encScheme", item.encScheme)
        put("sizeBytes", item.sizeBytes)
    }

    fun itemFromJson(obj: JSONObject): VaultItem = VaultItem(
        id = obj.optString("id", UUID.randomUUID().toString()),
        bucket = VaultBucket.fromString(obj.optString("bucket", "saved_media")),
        mediaType = obj.optString("mediaType", "text"),
        sender = obj.optString("sender", ""),
        senderName = obj.optString("senderName", ""),
        deletedBy = obj.optString("deletedBy", ""),
        chatId = obj.optString("chatId", ""),
        chatName = obj.optString("chatName", ""),
        title = obj.optString("title", ""),
        caption = obj.optString("caption", ""),
        text = obj.optString("text", ""),
        quotedText = obj.optString("quotedText", ""),
        fileName = obj.optString("fileName", ""),
        mimeType = obj.optString("mimeType", ""),
        timestamp = obj.optLong("timestamp", System.currentTimeMillis()),
        encryptedRelPath = obj.optString("encryptedRelPath", ""),
        encScheme = obj.optString("encScheme", "keystore-gcm"),
        sizeBytes = obj.optLong("sizeBytes", 0L)
    )

    private fun sanitizeId(raw: String): String {
        val cleaned = raw.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return cleaned.take(64).ifBlank { UUID.randomUUID().toString() }
    }

    private fun confineToBase(baseDir: File, target: File): File {
        val baseCanonical = baseDir.canonicalPath
        val targetCanonical = target.canonicalPath
        require(targetCanonical.startsWith(baseCanonical + File.separator)) {
            "Path escapes vault directory: $targetCanonical"
        }
        return target
    }
}
