package com.example.vault

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import com.example.model.VaultItem
import java.io.File

/**
 * Exports decrypted in-memory Vault bytes to Pictures/BotEngine or Downloads/BotEngine via MediaStore.
 */
object MediaStoreExporter {

    fun exportToGalleryOrDownloads(
        context: Context,
        item: VaultItem,
        decryptedBytes: ByteArray
    ): Result<String> = runCatching {
        val resolver = context.contentResolver
        val isImage = item.mediaType == "image" || item.mediaType == "sticker"
        val isVideo = item.mediaType == "video"
        val isAudio = item.mediaType == "audio"

        val ext = when {
            item.fileName.contains('.') -> item.fileName.substringAfterLast('.').lowercase()
            item.mediaType == "image" -> "jpg"
            item.mediaType == "sticker" -> "webp"
            item.mediaType == "video" -> "mp4"
            item.mediaType == "audio" -> "ogg"
            item.mediaType == "note" || item.mediaType == "text" -> "txt"
            else -> "bin"
        }

        val mime = item.mimeType.ifBlank {
            when (ext) {
                "jpg", "jpeg" -> "image/jpeg"
                "png" -> "image/png"
                "webp" -> "image/webp"
                "mp4" -> "video/mp4"
                "ogg", "opus" -> "audio/ogg"
                "mp3" -> "audio/mpeg"
                "pdf" -> "application/pdf"
                "txt" -> "text/plain"
                else -> "application/octet-stream"
            }
        }

        val baseTitle = (item.title.ifBlank { item.fileName.substringBeforeLast('.') }
            .ifBlank { "botengine_${item.id.take(10)}" })
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
        val displayName = "$baseTitle.$ext"

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val (collection, relativePath) = when {
                isImage -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI to "${Environment.DIRECTORY_PICTURES}/BotEngine"
                isVideo -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI to "${Environment.DIRECTORY_PICTURES}/BotEngine"
                else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI to "${Environment.DIRECTORY_DOWNLOADS}/BotEngine"
            }

            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }

            val uri = resolver.insert(collection, values)
                ?: throw IllegalStateException("MediaStore rejected export entry.")

            try {
                resolver.openOutputStream(uri)?.use { out ->
                    out.write(decryptedBytes)
                    out.flush()
                } ?: throw IllegalStateException("Unable to open MediaStore output stream.")

                val doneValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                resolver.update(uri, doneValues, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }

            "$relativePath/$displayName"
        } else {
            val dir = when {
                isImage || isVideo -> File(context.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "BotEngine")
                isAudio -> File(context.getExternalFilesDir(Environment.DIRECTORY_MUSIC), "BotEngine")
                else -> File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "BotEngine")
            }
            dir.mkdirs()
            val outFile = File(dir, displayName)
            outFile.writeBytes(decryptedBytes)
            MediaScannerConnection.scanFile(context, arrayOf(outFile.absolutePath), arrayOf(mime), null)
            outFile.absolutePath
        }
    }
}
