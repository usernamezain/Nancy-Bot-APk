package com.example.service

import android.content.Context
import android.os.StatFs
import android.system.Os
import com.example.model.BotConfig
import com.example.model.ConfigJsonMapper
import com.example.model.LogLevel
import com.example.model.StorageStats
import okhttp3.OkHttpClient
import okhttp3.Request
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.gzip.GzipCompressorInputStream
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.InputStream
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream
import kotlin.coroutines.cancellation.CancellationException

object BotSetupManager {
    private const val BOT_DIR_NAME = "nancy-bot"
    private const val ASSET_FOLDER = "nodejs-project"
    private const val GITHUB_ARCHIVE_URL =
        "https://github.com/usernamezain/Nancy-Bot/archive/refs/heads/main.zip"

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    fun getBotDir(context: Context): File {
        val lower = File(context.filesDir, BOT_DIR_NAME)
        val upper = File(context.filesDir, "Nancy-Bot")
        return when {
            File(lower, "index.js").exists() -> lower
            File(upper, "index.js").exists() -> upper
            else -> lower
        }
    }

    fun isBotSetup(context: Context): Boolean {
        return isNancyWorkspaceValid(getBotDir(context))
    }

    fun isValidPackageJson(packageJsonFile: File): Boolean {
        if (!packageJsonFile.exists() || !packageJsonFile.isFile || packageJsonFile.length() < 2L) {
            return false
        }
        val raw = runCatching { packageJsonFile.readText(Charsets.UTF_8).trim() }.getOrNull() ?: return false
        if (!raw.startsWith("{") || !raw.endsWith("}")) return false
        return try {
            val obj = JSONObject(raw)
            obj.has("name") || obj.has("dependencies")
        } catch (t: Throwable) {
            if (t.message?.contains("not mocked", ignoreCase = true) == true) {
                raw.contains("\"name\"") || raw.contains("\"dependencies\"")
            } else {
                false
            }
        }
    }

    fun isNancyWorkspaceValid(botDir: File): Boolean {
        return File(botDir, "index.js").exists() &&
            isValidPackageJson(File(botDir, "package.json")) &&
            File(botDir, "plugins").isDirectory
    }

    fun hasBundledLibNode(context: Context): Boolean = NodeBridge.isLibNodeAvailable(context)

    fun getLibNodePath(context: Context): String? = NodeBridge.findLibNodeFile(context)?.absolutePath

    fun downloadNancyBot(
        context: Context,
        onLog: (LogLevel, String, String) -> Unit
    ): Result<StorageStats> = runLazySetupInApp(context, onLog)

    fun readStorageStats(context: Context): StorageStats {
        val botDir = getBotDir(context)
        val isSetup = isBotSetup(context)
        val statFs = StatFs(context.filesDir.absolutePath)
        val availableBytes = statFs.availableBytes
        val folderBytes = if (botDir.exists()) computeDirBytes(botDir) else 0L
        val counts = PluginScanner.scanCounts(botDir)

        val depCount = if (isSetup) {
            runCatching {
                val pkg = JSONObject(File(botDir, "package.json").readText())
                pkg.optJSONObject("dependencies")?.length() ?: 0
            }.getOrDefault(0)
        } else {
            34
        }
        val estModulesBytes = depCount * 4_200_000L

        val usrDir = TermuxBootstrapInstaller.getUsrDir(context)
        val bootstrapInstalled = TermuxBootstrapInstaller.isBootstrapInstalled(context)
        val bootstrapBytes = if (usrDir.exists()) computeDirBytes(usrDir) else 0L
        val bootstrapArch = TermuxBootstrapInstaller.resolveTermuxArch()

        return StorageStats(
            isBotSetup = isSetup,
            botFolderBytes = folderBytes,
            availableStorageBytes = availableBytes,
            estimatedModulesBytes = estModulesBytes,
            pluginCount = counts.pluginFiles,
            coreCount = counts.coreFiles,
            helperCount = counts.helperFiles,
            categoryCount = counts.categoryDirs,
            organizedCommandCount = counts.organizedCommandFiles,
            isBootstrapInstalled = bootstrapInstalled,
            bootstrapBytes = bootstrapBytes,
            bootstrapArch = bootstrapArch
        )
    }

    fun runLazySetupInApp(
        context: Context,
        onLog: (LogLevel, String, String) -> Unit
    ): Result<StorageStats> {
        val botDir = getBotDir(context)
        return try {
            onLog(LogLevel.SETUP, "SETUP", "Target workspace: ${botDir.absolutePath}")
            val preStats = readStorageStats(context)
            onLog(
                LogLevel.DISK,
                "DISK",
                "Available phone storage: ${formatBytes(preStats.availableStorageBytes)} | Estimated node_modules: ~${formatBytes(preStats.estimatedModulesBytes)}"
            )

            botDir.mkdirs()
            File(botDir, "node_modules").mkdirs()
            File(botDir, "sessions/nancy_main").mkdirs()
            File(botDir, "databases").mkdirs()
            File(botDir, "auth_info_baileys").mkdirs()
            com.example.vault.VaultRepository.ensureVaultLayout(botDir)
            onLog(LogLevel.SETUP, "VAULT", "Initialized encrypted vault/ with .nomedia privacy guard")

            var downloadedBytes = 0L
            var copiedFiles = 0
            val createdDirs = HashSet<String>()

            val githubResult = runCatching {
                onLog(LogLevel.SETUP, "SETUP", "Cloning $GITHUB_ARCHIVE_URL ...")
                val req = Request.Builder()
                    .url(GITHUB_ARCHIVE_URL)
                    .header("User-Agent", "BotEngine-Android/1.0")
                    .build()

                httpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        throw IllegalStateException("GitHub HTTP ${resp.code}")
                    }
                    val stream = resp.body?.byteStream()
                        ?: throw IllegalStateException("Empty GitHub zip stream")

                    ZipInputStream(BufferedInputStream(stream)).use { zip ->
                        var entry = zip.nextEntry
                        val buf = ByteArray(8192)
                        while (entry != null) {
                            val rel = entry.name.substringAfter("/", "").trimStart('/')
                            if (rel.isNotBlank() && !rel.contains("..") && !shouldSkipRepoPath(rel)) {
                                val outFile = File(botDir, rel)
                                if (entry.isDirectory) {
                                    if (!outFile.exists() && createdDirs.add(rel)) {
                                        outFile.mkdirs()
                                        onLog(LogLevel.SETUP, "FS", "mkdir $rel")
                                    }
                                } else {
                                    outFile.parentFile?.let { parent ->
                                        if (!parent.exists()) {
                                            parent.mkdirs()
                                            val parentRel = parent.relativeTo(botDir).path
                                            if (parentRel.isNotBlank() && createdDirs.add(parentRel)) {
                                                onLog(LogLevel.SETUP, "FS", "mkdir $parentRel")
                                            }
                                        }
                                    }
                                    outFile.outputStream().use { out ->
                                        var read = zip.read(buf)
                                        while (read != -1) {
                                            out.write(buf, 0, read)
                                            downloadedBytes += read
                                            read = zip.read(buf)
                                        }
                                    }
                                    copiedFiles++
                                    if (copiedFiles % 20 == 0) {
                                        onLog(
                                            LogLevel.SETUP,
                                            "SETUP",
                                            "Extracted $copiedFiles files (${formatBytes(downloadedBytes)})..."
                                        )
                                    }
                                }
                            }
                            zip.closeEntry()
                            entry = zip.nextEntry
                        }
                    }
                }
            }

            if (githubResult.isFailure) {
                githubResult.exceptionOrNull()?.let { err ->
                    if (err is CancellationException) throw err
                }
                onLog(
                    LogLevel.WARN,
                    "SETUP",
                    "GitHub clone unavailable (${githubResult.exceptionOrNull()?.message}); extracting bundled Nancy-Bot snapshot..."
                )
                val (files, bytes) = copyAssetTreeWithLogging(
                    context = context,
                    assetPath = ASSET_FOLDER,
                    destDir = botDir,
                    rootDir = botDir,
                    onLog = onLog
                )
                copiedFiles = files
                downloadedBytes = bytes
            } else {
                onLog(LogLevel.SETUP, "BRIDGE", "Applying 127.0.0.1:3000 HTTP/WS bridge & Vault adapters...")
                overlayBridgeFilesFromAssets(context, botDir)
            }

            finalizeClonedWorkspace(context, botDir, onLog)

            val postStats = readStorageStats(context)
            onLog(
                LogLevel.PLUGIN,
                "PLUGIN",
                "Detected ${postStats.pluginCount} plugins (${postStats.organizedCommandCount} organized in commands/), ${postStats.coreCount} core files, ${postStats.helperCount} helpers."
            )
            onLog(
                LogLevel.DISK,
                "DISK",
                "Setup complete: $copiedFiles files (${formatBytes(downloadedBytes)}) | Bot Folder: ${formatBytes(postStats.botFolderBytes)} / ${formatBytes(postStats.availableStorageBytes)} Free"
            )
            Result.success(postStats)
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            CrashLogger.recordSetupCrash(context, 3, "Nancy-Bot download", t)
            onLog(LogLevel.ERROR, "SETUP", "Setup failed: ${t::class.java.simpleName}: ${t.message}")
            Result.failure(t)
        }
    }

    fun finalizeClonedWorkspace(
        context: Context,
        botDir: File,
        onLog: (LogLevel, String, String) -> Unit
    ) {
        botDir.mkdirs()
        File(botDir, "node_modules").mkdirs()
        File(botDir, "sessions/nancy_main").mkdirs()
        File(botDir, "databases").mkdirs()
        File(botDir, "auth_info_baileys").mkdirs()
        com.example.vault.VaultRepository.ensureVaultLayout(botDir)

        onLog(LogLevel.SETUP, "BRIDGE", "Applying 127.0.0.1:3000 HTTP/WS bridge & Vault adapters...")
        overlayBridgeFilesFromAssets(context, botDir)

        // Organize Nancy-Bot plugins/ into commands/<category>/ without touching plugin-registry lazy items
        PluginScanner.organizePluginsIntoCommands(botDir, onLog)

        // Build dynamic config.json directly from real scanned plugins/ + config.js defaults
        val scannedCategories = PluginScanner.scanCategories(botDir)
        val profileDefaults = PluginScanner.readProfileDefaultsFromConfigJs(botDir)
        val configFile = File(botDir, "config.json")
        if (!configFile.exists()) {
            val initialConfig = BotConfig(
                profile = profileDefaults,
                categories = scannedCategories
            )
            configFile.writeText(ConfigJsonMapper.toJson(initialConfig).toString(2))
            onLog(LogLevel.SETUP, "CONFIG", "Generated config.json from plugins/ (${scannedCategories.size} categories)")
        }
        EnvFileManager.ensureEnvFile(botDir)
        onLog(LogLevel.ENV, "ENV", "Verified live .env configuration file inside nancy-bot/.env")
        TermuxBootstrapInstaller.ensureWorkspaceAlias(context)
    }

    fun buildTermuxScript(): String {
        return """
            pkg update -y && pkg install -y nodejs-lts git && \
            git clone https://github.com/usernamezain/Nancy-Bot.git ~/nancy-bot && \
            cd ~/nancy-bot && \
            npm install --no-optional && \
            node index.js
        """.trimIndent()
    }

    private fun overlayBridgeFilesFromAssets(context: Context, botDir: File) {
        val bridgePaths = listOf(
            "server.js",
            "package-installer.js",
            "plugins-manifest.json",
            "core/PluginLoader.js",
            "lib/runtimeConfig.js",
            "lib/vaultBridge.js",
            "lib/envManager.js",
            "lib/vars.js",
            "lib/messageHelper.js",
            "plugins/developer/env.js",
            "config.js",
            "index.js",
            "handler/MasterHandler.js"
        )
        for (rel in bridgePaths) {
            runCatching {
                val dest = File(botDir, rel)
                dest.parentFile?.mkdirs()
                context.assets.open("$ASSET_FOLDER/$rel").use { input ->
                    dest.outputStream().use { out -> input.copyTo(out) }
                }
            }
        }
    }

    private fun copyAssetTreeWithLogging(
        context: Context,
        assetPath: String,
        destDir: File,
        rootDir: File,
        onLog: (LogLevel, String, String) -> Unit
    ): Pair<Int, Long> {
        val children = context.assets.list(assetPath) ?: return 0 to 0L
        if (children.isEmpty()) return 0 to 0L
        if (!destDir.exists()) {
            destDir.mkdirs()
            val relDir = destDir.relativeTo(rootDir).path
            if (relDir.isNotBlank()) {
                onLog(LogLevel.SETUP, "FS", "mkdir $relDir")
            }
        }

        var count = 0
        var totalBytes = 0L

        for (child in children) {
            if (child == "config.json") continue
            val childAssetPath = "$assetPath/$child"
            val destChild = File(destDir, child)
            val subChildren = context.assets.list(childAssetPath)
            if (!subChildren.isNullOrEmpty()) {
                val (subCount, subBytes) = copyAssetTreeWithLogging(
                    context = context,
                    assetPath = childAssetPath,
                    destDir = destChild,
                    rootDir = rootDir,
                    onLog = onLog
                )
                count += subCount
                totalBytes += subBytes
            } else {
                context.assets.open(childAssetPath).use { input ->
                    destChild.outputStream().use { out ->
                        totalBytes += input.copyTo(out)
                    }
                }
                count++
                if (count % 20 == 0) {
                    onLog(
                        LogLevel.SETUP,
                        "SETUP",
                        "Copied $count files (${formatBytes(totalBytes)})..."
                    )
                }
            }
        }
        return count to totalBytes
    }

    private fun shouldSkipRepoPath(rel: String): Boolean {
        val lower = rel.lowercase()
        return lower.startsWith(".git/") ||
            lower.startsWith(".antigravitycli/") ||
            lower.startsWith(".gemini/") ||
            lower.startsWith(".planning/") ||
            lower.startsWith("scratch/") ||
            lower.startsWith("node_modules/")
    }

    internal fun stripNodeTarRoot(entryName: String): String {
        val clean = entryName.replace('\\', '/').removePrefix("./").trimStart('/')
        if (clean.isBlank()) return ""
        val slashIdx = clean.indexOf('/')
        return if (slashIdx >= 0) {
            clean.substring(slashIdx + 1).trimStart('/')
        } else {
            ""
        }
    }

    fun extractNodeTarGz(
        input: InputStream,
        destUsrDir: File,
        onTerminalLine: (String) -> Unit
    ): Int {
        destUsrDir.mkdirs()
        val canonicalDest = destUsrDir.canonicalPath
        var count = 0
        GzipCompressorInputStream(BufferedInputStream(input)).use { gzipIn ->
            TarArchiveInputStream(gzipIn).use { tarIn ->
                var entry = tarIn.nextEntry
                while (entry != null) {
                    val relPath = stripNodeTarRoot(entry.name)
                    if (relPath.isNotBlank() && !relPath.contains("..")) {
                        val outFile = File(destUsrDir, relPath)
                        val outCanonical = outFile.canonicalPath
                        if (outCanonical == canonicalDest || outCanonical.startsWith(canonicalDest + File.separator)) {
                            when {
                                entry.isDirectory -> {
                                    if (outFile.exists() && !outFile.isDirectory) {
                                        outFile.delete()
                                    }
                                    outFile.mkdirs()
                                }
                                entry.isSymbolicLink -> {
                                    outFile.parentFile?.mkdirs()
                                    if (outFile.exists()) {
                                        outFile.deleteRecursively()
                                    }
                                    runCatching { Os.symlink(entry.linkName, outFile.absolutePath) }
                                }
                                else -> {
                                    outFile.parentFile?.mkdirs()
                                    if (outFile.exists() && outFile.isDirectory) {
                                        outFile.deleteRecursively()
                                    }
                                    outFile.outputStream().use { out ->
                                        tarIn.copyTo(out)
                                    }
                                    count++
                                    if (count % 150 == 0) {
                                        onTerminalLine("\u001B[90m[TAR]\u001B[0m Extracted $count files into filesDir/usr/...")
                                    }
                                    if ((entry.mode and 64) != 0 || relPath.startsWith("bin/") || relPath.contains("/bin/")) {
                                        runCatching { Os.chmod(outFile.absolutePath, 493) }
                                        outFile.setExecutable(true, false)
                                    }
                                }
                            }
                        }
                    }
                    entry = tarIn.nextEntry
                }
            }
        }
        TermuxBootstrapInstaller.chmod755Binaries(destUsrDir)
        val nodeBin = File(destUsrDir, "bin/node")
        if (nodeBin.exists()) {
            runCatching { Os.chmod(nodeBin.absolutePath, 493) }
            nodeBin.setExecutable(true, false)
        }
        onTerminalLine(
            "\u001B[1;32m[TAR]\u001B[0m Extracted $count entries directly to filesDir/usr/ (node.exists=${nodeBin.exists()}, size=${nodeBin.length()}, canExec=${nodeBin.canExecute()})"
        )
        return count
    }

    internal fun computeDirBytes(dir: File): Long {
        if (!dir.exists()) return 0L
        var total = 0L
        dir.walkTopDown().forEach { f ->
            if (f.isFile) total += f.length()
        }
        return total
    }

    fun formatBytes(bytes: Long): String {
        if (bytes <= 0L) return "0 B"
        val kb = bytes / 1024.0
        if (kb < 1024.0) return String.format("%.1f KB", kb)
        val mb = kb / 1024.0
        if (mb < 1024.0) return String.format("%.1f MB", mb)
        val gb = mb / 1024.0
        return String.format("%.2f GB", gb)
    }
}
