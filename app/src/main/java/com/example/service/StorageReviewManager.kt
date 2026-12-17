package com.example.service

import android.content.Context
import android.os.StatFs
import com.example.model.StorageBreakdown
import com.example.model.VaultBucket
import com.example.vault.VaultRepository
import java.io.File

object StorageReviewManager {

    fun scanBreakdown(context: Context): StorageBreakdown {
        val botDir = BotSetupManager.getBotDir(context)
        val isSetup = BotSetupManager.isBotSetup(context)
        val statFs = StatFs(context.filesDir.absolutePath)
        val freeBytes = statFs.availableBytes
        val totalDeviceBytes = statFs.totalBytes

        if (!botDir.exists()) {
            return StorageBreakdown(
                isBotSetup = false,
                freeDeviceBytes = freeBytes,
                totalDeviceBytes = totalDeviceBytes
            )
        }

        val vaultDir = File(botDir, "vault")
        val items = VaultRepository.listItems(botDir)
        val notes = VaultRepository.listNotes(botDir)
        val logsDir = File(botDir, "logs")

        val authBytes = computeDirBytes(File(botDir, "auth_info_baileys")) +
            computeDirBytes(File(botDir, "sessions")) +
            computeDirBytes(File(botDir, "databases"))
        val logsBytes = computeDirBytes(logsDir)

        return StorageBreakdown(
            isBotSetup = isSetup,
            totalBotBytes = computeDirBytes(botDir),
            freeDeviceBytes = freeBytes,
            totalDeviceBytes = totalDeviceBytes,
            nodeModulesBytes = computeDirBytes(File(botDir, "node_modules")),
            pluginsBytes = computeDirBytes(File(botDir, "plugins")),
            commandsBytes = computeDirBytes(File(botDir, "commands")),
            vaultViewOnceBytes = computeDirBytes(File(vaultDir, VaultBucket.VIEW_ONCE.dirName)),
            vaultDeletedBytes = computeDirBytes(File(vaultDir, VaultBucket.DELETED.dirName)),
            vaultSavedMediaBytes = computeDirBytes(File(vaultDir, VaultBucket.SAVED_MEDIA.dirName)),
            vaultNotesBytes = computeDirBytes(File(vaultDir, VaultBucket.NOTES.dirName)),
            authAndLogsBytes = authBytes + logsBytes,
            logsFileBytes = logsBytes,
            viewOnceCount = items.count { it.bucket == VaultBucket.VIEW_ONCE },
            deletedCount = items.count { it.bucket == VaultBucket.DELETED },
            savedMediaCount = items.count { it.bucket == VaultBucket.SAVED_MEDIA },
            notesCount = notes.size
        )
    }

    fun clearLogFiles(context: Context): Long {
        val botDir = BotSetupManager.getBotDir(context)
        val logsDir = File(botDir, "logs")
        var freed = 0L
        if (logsDir.exists()) {
            logsDir.walkTopDown().forEach { f ->
                if (f.isFile) {
                    freed += f.length()
                    f.delete()
                }
            }
        }
        botDir.listFiles()?.forEach { f ->
            if (f.isFile && (f.extension == "log" || f.name.endsWith(".log.txt"))) {
                freed += f.length()
                f.delete()
            }
        }
        return freed
    }

    fun purgeDeletedMedia(context: Context): Long {
        val botDir = BotSetupManager.getBotDir(context)
        return VaultRepository.purgeBucket(botDir, VaultBucket.DELETED)
    }

    fun clearViewOnceCache(context: Context): Long {
        val botDir = BotSetupManager.getBotDir(context)
        return VaultRepository.purgeBucket(botDir, VaultBucket.VIEW_ONCE)
    }

    private fun computeDirBytes(dir: File): Long {
        if (!dir.exists()) return 0L
        var total = 0L
        dir.walkTopDown().forEach { f ->
            if (f.isFile) total += f.length()
        }
        return total
    }
}
