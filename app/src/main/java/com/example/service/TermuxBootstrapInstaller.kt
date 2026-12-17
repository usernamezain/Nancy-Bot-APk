package com.example.service

import android.content.Context
import android.os.Build
import android.os.StatFs
import android.system.Os
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.BufferedInputStream
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream
import kotlin.coroutines.cancellation.CancellationException

object TermuxBootstrapInstaller {
    private const val MIN_REQUIRED_BYTES = 140L * 1024L * 1024L

    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    fun getUsrDir(context: Context): File = File(context.filesDir, "usr")

    fun isBootstrapInstalled(context: Context): Boolean {
        val usr = getUsrDir(context)
        val bash = File(usr, "bin/bash")
        val sh = File(usr, "bin/sh")
        return bash.exists() || sh.exists()
    }

    fun resolveTermuxArch(): String {
        val abis = Build.SUPPORTED_ABIS ?: emptyArray()
        for (abi in abis) {
            when (abi) {
                "arm64-v8a" -> return "aarch64"
                "armeabi-v7a" -> return "arm"
                "x86_64" -> return "x86_64"
                "x86" -> return "i686"
            }
        }
        return "aarch64"
    }

    fun isArm64Device(): Boolean = shouldProceedOnAbi(Build.SUPPORTED_ABIS)

    fun shouldProceedOnAbi(abis: Array<String>?): Boolean {
        if (abis == null) return false
        return abis.any { it.equals("arm64-v8a", ignoreCase = true) }
    }

    fun bootstrapUrlForArch(arch: String): String =
        "https://github.com/termux/termux-packages/releases/latest/download/bootstrap-$arch.zip"

    fun readAvailableStorageBytes(context: Context): Long {
        val statFs = StatFs(context.filesDir.absolutePath)
        return statFs.availableBytes
    }

    fun installBootstrap(
        context: Context,
        onTerminalLine: (String) -> Unit
    ): Result<Long> {
        val arch = resolveTermuxArch()
        val url = bootstrapUrlForArch(arch)
        val usrDir = getUsrDir(context)
        val stagingDir = File(context.filesDir, "usr.staging")
        val tempZip = File(context.cacheDir, "termux-bootstrap-$arch.zip")

        return try {
            val freeBefore = readAvailableStorageBytes(context)
            onTerminalLine(
                "\u001B[1;36m[DISK]\u001B[0m StatFs Free Space: ${BotSetupManager.formatBytes(freeBefore)} | Arch: $arch"
            )
            if (freeBefore < MIN_REQUIRED_BYTES) {
                val msg =
                    "Insufficient storage: ${BotSetupManager.formatBytes(freeBefore)} free (need at least ${BotSetupManager.formatBytes(MIN_REQUIRED_BYTES)})"
                onTerminalLine("\u001B[1;31m[ERROR]\u001B[0m $msg")
                return Result.failure(IllegalStateException(msg))
            }

            onTerminalLine("\u001B[1;32m[BOOTSTRAP]\u001B[0m Downloading official Termux bootstrap ($arch)...")
            onTerminalLine("\u001B[90m[URL]\u001B[0m $url")

            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "BotEngine-Android/1.0")
                .build()

            var downloadedBytes = 0L
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val err = "Download failed (HTTP ${resp.code})"
                    onTerminalLine("\u001B[1;31m[ERROR]\u001B[0m $err")
                    return Result.failure(IllegalStateException(err))
                }
                val body = resp.body ?: throw IllegalStateException("Empty bootstrap response")
                val totalBytes = body.contentLength()
                if (totalBytes > 0) {
                    onTerminalLine(
                        "\u001B[1;36m[DISK]\u001B[0m Archive size: ${BotSetupManager.formatBytes(totalBytes)}"
                    )
                }

                body.byteStream().use { input ->
                    tempZip.outputStream().use { out ->
                        val buf = ByteArray(16384)
                        var lastReportedBytes = 0L
                        var read = input.read(buf)
                        while (read != -1) {
                            out.write(buf, 0, read)
                            downloadedBytes += read
                            if (downloadedBytes - lastReportedBytes >= 1024L * 1024L) {
                                lastReportedBytes = downloadedBytes
                                val pct = if (totalBytes > 0) {
                                    " (${((downloadedBytes * 100L) / totalBytes).coerceIn(0, 100)}%)"
                                } else {
                                    ""
                                }
                                val totalLabel = if (totalBytes > 0) " / ${BotSetupManager.formatBytes(totalBytes)}" else ""
                                onTerminalLine(
                                    "\u001B[1;33m[DL]\u001B[0m ${BotSetupManager.formatBytes(downloadedBytes)}$totalLabel$pct"
                                )
                            }
                            read = input.read(buf)
                        }
                    }
                }
            }

            onTerminalLine(
                "\u001B[1;32m[DL]\u001B[0m Downloaded ${BotSetupManager.formatBytes(downloadedBytes)} — extracting to filesDir/usr/..."
            )

            if (stagingDir.exists()) stagingDir.deleteRecursively()
            stagingDir.mkdirs()
            val stagingCanonical = stagingDir.canonicalPath

            var extractedFiles = 0
            val symlinks = mutableListOf<Pair<String, String>>()

            ZipInputStream(BufferedInputStream(tempZip.inputStream())).use { zip ->
                var entry = zip.nextEntry
                val buf = ByteArray(16384)
                while (entry != null) {
                    val name = entry.name.trimStart('/')
                    if (name == "SYMLINKS.txt") {
                        if (entry.size > 2_097_152L) {
                            zip.closeEntry()
                            entry = zip.nextEntry
                            continue
                        }
                        val content = zip.readBytes().toString(Charsets.UTF_8)
                        content.lineSequence().forEach { rawLine ->
                            val parts = rawLine.split('\u2190') // '←'
                            if (parts.size == 2) {
                                val target = parts[0].trim()
                                val linkRel = parts[1].trim().trimStart('/')
                                if (target.isNotEmpty() && linkRel.isNotEmpty() && !linkRel.contains("..")) {
                                    symlinks.add(target to linkRel)
                                }
                            }
                        }
                    } else if (name.isNotBlank() && !name.contains("..")) {
                        val outFile = File(stagingDir, name)
                        val outCanonical = outFile.canonicalPath
                        if (outCanonical == stagingCanonical || outCanonical.startsWith(stagingCanonical + File.separator)) {
                            if (entry.isDirectory) {
                                outFile.mkdirs()
                            } else {
                                outFile.parentFile?.mkdirs()
                                outFile.outputStream().use { out ->
                                    var r = zip.read(buf)
                                    while (r != -1) {
                                        out.write(buf, 0, r)
                                        r = zip.read(buf)
                                    }
                                }
                                extractedFiles++
                                if (shouldMakeExecutable(name)) {
                                    chmod755(outFile)
                                }
                            }
                        }
                    }
                    zip.closeEntry()
                    entry = zip.nextEntry
                }
            }

            var linkedCount = 0
            for ((target, linkRel) in symlinks) {
                val linkFile = File(stagingDir, linkRel)
                val linkParentCanonical = linkFile.parentFile?.canonicalPath ?: ""
                if (linkParentCanonical.startsWith(stagingCanonical)) {
                    linkFile.parentFile?.mkdirs()
                    if (linkFile.exists()) linkFile.delete()
                    runCatching {
                        Os.symlink(target, linkFile.absolutePath)
                        linkedCount++
                    }
                }
            }

            // Ensure bin/ binaries and libraries have 0755 permissions
            val binDir = File(stagingDir, "bin")
            if (binDir.isDirectory) {
                binDir.listFiles()?.forEach { chmod755(it) }
            }
            File(stagingDir, "tmp").mkdirs()

            if (usrDir.exists()) usrDir.deleteRecursively()
            if (!stagingDir.renameTo(usrDir)) {
                stagingDir.copyRecursively(usrDir, overwrite = true)
                stagingDir.deleteRecursively()
            }

            chmod755Binaries(usrDir)
            patchAllPrefixes(context, usrDir)

            tempZip.delete()
            ensureWorkspaceAlias(context)

            val freeAfter = readAvailableStorageBytes(context)
            val usrBytes = BotSetupManager.computeDirBytes(usrDir)
            onTerminalLine(
                "\u001B[1;32m[CHMOD]\u001B[0m Applied chmod 755 to usr/bin/* ($extractedFiles files, $linkedCount symlinks)"
            )
            onTerminalLine(
                "\u001B[1;32m[READY]\u001B[0m Termux bootstrap ready: ${BotSetupManager.formatBytes(usrBytes)} | Free: ${BotSetupManager.formatBytes(freeAfter)}"
            )
            Result.success(usrBytes)
        } catch (t: Throwable) {
            tempZip.delete()
            stagingDir.deleteRecursively()
            if (t is CancellationException) throw t
            CrashLogger.recordSetupCrash(context, 1, "Termux bootstrap", t)
            onTerminalLine("\u001B[1;31m[ERROR]\u001B[0m Bootstrap install failed: ${t::class.java.simpleName}: ${t.message}")
            Result.failure(t)
        }
    }

    fun chmod755Binaries(usrDir: File) {
        val binDir = File(usrDir, "bin")
        if (binDir.isDirectory) {
            binDir.listFiles()?.forEach { entry ->
                if (entry.isDirectory) {
                    entry.listFiles()?.forEach { chmod755(it) }
                } else {
                    chmod755(entry)
                }
            }
        }
        val libDir = File(usrDir, "lib")
        if (libDir.isDirectory) {
            libDir.listFiles()?.forEach { entry ->
                if (entry.isFile && (entry.name.endsWith(".so") || entry.name.contains(".so."))) {
                    chmod755(entry)
                }
            }
        }
    }

    fun patchAllPrefixes(context: Context, usrDir: File) {
        val defaultPrefix = "/data/data/com.termux/files/usr"
        val targetPrefix = usrDir.absolutePath
        val defaultAppPrefix = "/data/data/com.termux"
        val targetAppPrefix = context.filesDir.parentFile?.absolutePath ?: context.filesDir.absolutePath

        val dirsToScan = listOf(
            File(usrDir, "bin"),
            File(usrDir, "etc"),
            File(usrDir, "lib"),
            File(usrDir, "share")
        )

        for (dir in dirsToScan) {
            if (!dir.exists()) continue
            dir.walkTopDown().forEach { file ->
                if (file.isFile && file.length() in 1L..2_097_152L) {
                    runCatching {
                        val content = file.readText(Charsets.UTF_8)
                        if (content.contains(defaultPrefix) || content.contains(defaultAppPrefix)) {
                            val patched = content
                                .replace(defaultPrefix, targetPrefix)
                                .replace(defaultAppPrefix, targetAppPrefix)
                            file.writeText(patched, Charsets.UTF_8)
                            if (file.parentFile?.name == "bin" || file.absolutePath.contains("/bin/")) {
                                Os.chmod(file.absolutePath, 493) // 0755
                                file.setExecutable(true, false)
                            }
                        }
                    }
                }
            }
        }
    }

    fun ensureWorkspaceAlias(context: Context) {
        val lower = File(context.filesDir, "nancy-bot")
        val upper = File(context.filesDir, "Nancy-Bot")
        if (lower.exists() && !upper.exists()) {
            runCatching { Os.symlink(lower.absolutePath, upper.absolutePath) }
        }
    }

    private fun shouldMakeExecutable(relPath: String): Boolean {
        return relPath.startsWith("bin/") ||
            relPath.startsWith("libexec/") ||
            relPath.contains("/bin/") ||
            relPath.endsWith(".so") ||
            relPath.contains(".so.")
    }

    private fun chmod755(file: File) {
        if (!file.exists()) return
        runCatching { Os.chmod(file.absolutePath, 493) } // 0755 octal = 493 decimal
        file.setExecutable(true, false)
    }
}
