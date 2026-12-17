package com.example.service

import android.content.Context
import com.example.model.LogLevel
import com.example.model.PluginInstallStatus
import com.example.model.StorePluginItem
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.InetAddress
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Lazy Modular Plugin Store Manager.
 * Reads local or remote plugins-manifest.json and downloads/installs ONLY the requested single
 * plugin .js module into filesDir/nancy-bot/commands/<category>/ on explicit user tap.
 */
object PluginStoreManager {
    private const val INSTALLED_INDEX = ".installed.json"
    private const val MANIFEST_FILE = "plugins-manifest.json"

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    fun loadManifest(
        context: Context,
        remoteManifestUrl: String? = null,
        onLog: ((LogLevel, String, String) -> Unit)? = null
    ): Result<List<StorePluginItem>> = runCatching {
        val botDir = BotSetupManager.getBotDir(context)
        val commandsDir = File(botDir, "commands")
        val installedVersions = readInstalledVersions(commandsDir)

        val manifestJsonText = if (!remoteManifestUrl.isNullOrBlank()) {
            validatePublicHttpsUrl(remoteManifestUrl.trim())
            onLog?.invoke(LogLevel.PLUGIN, "STORE", "Fetching remote plugins manifest: $remoteManifestUrl")
            val req = Request.Builder()
                .url(remoteManifestUrl.trim())
                .header("User-Agent", "BotEngine-Android/1.0")
                .build()
            val downloaded = httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Manifest HTTP ${resp.code}")
                }
                resp.body?.string() ?: throw IllegalStateException("Empty remote manifest")
            }
            if (botDir.exists()) {
                File(botDir, MANIFEST_FILE).writeText(downloaded)
            }
            downloaded
        } else {
            val localFile = File(botDir, MANIFEST_FILE)
            if (localFile.exists()) {
                localFile.readText()
            } else {
                context.assets.open("nodejs-project/$MANIFEST_FILE").bufferedReader().use { it.readText() }
            }
        }

        val root = JSONObject(manifestJsonText)
        val arr = root.optJSONArray("plugins") ?: JSONArray()
        val list = mutableListOf<StorePluginItem>()
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            val id = obj.optString("id").ifBlank { obj.optString("name").lowercase().replace(" ", "-") }
            val category = sanitizeSegment(obj.optString("category", "utilities"))
            val fileName = sanitizeFileName(obj.optString("fileName", "$id.js"))
            val version = obj.optString("version", "1.0.0")
            val destFile = File(File(commandsDir, category), fileName)
            val installedVer = installedVersions[id] ?: if (destFile.exists()) "1.0.0" else null

            val status = when {
                installedVer == null && !destFile.exists() -> PluginInstallStatus.NOT_INSTALLED
                installedVer != null && installedVer != version -> PluginInstallStatus.UPDATE_AVAILABLE
                else -> PluginInstallStatus.INSTALLED
            }

            val cmdsArr = obj.optJSONArray("commands") ?: JSONArray()
            val commands = buildList {
                for (c in 0 until cmdsArr.length()) {
                    val v = cmdsArr.optString(c)
                    if (v.isNotBlank()) add(v)
                }
            }

            val pkgArr = obj.optJSONArray("requiredPackages") ?: JSONArray()
            val reqPackages = buildList {
                for (p in 0 until pkgArr.length()) {
                    val v = pkgArr.optString(p)
                    if (v.isNotBlank()) add(v)
                }
            }

            list.add(
                StorePluginItem(
                    id = id,
                    name = obj.optString("name", id),
                    category = category,
                    version = version,
                    installedVersion = installedVer,
                    sizeKb = obj.optLong("sizeKb", 2L),
                    commands = commands,
                    description = obj.optString("description", ""),
                    requiredPackages = reqPackages,
                    fileName = fileName,
                    assetPath = obj.optString("assetPath", ""),
                    downloadUrl = obj.optString("downloadUrl", ""),
                    status = status
                )
            )
        }
        list
    }

    fun installOrUpdatePlugin(
        context: Context,
        plugin: StorePluginItem,
        onLog: (LogLevel, String, String) -> Unit
    ): Result<File> = runCatching {
        val botDir = BotSetupManager.getBotDir(context)
        require(BotSetupManager.isBotSetup(context)) {
            "Run Setup Bot first before installing modular plugins."
        }

        val commandsDir = File(botDir, "commands").apply { mkdirs() }
        val categoryDir = confineToBase(commandsDir, File(commandsDir, sanitizeSegment(plugin.category)))
        if (!categoryDir.exists()) {
            categoryDir.mkdirs()
            onLog(LogLevel.SETUP, "FS", "mkdir commands/${plugin.category}")
        }

        val destFile = confineToBase(commandsDir, File(categoryDir, sanitizeFileName(plugin.fileName)))
        onLog(LogLevel.PLUGIN, "STORE", "Installing ${plugin.name} v${plugin.version} -> commands/${plugin.category}/${destFile.name}")

        val bytes: ByteArray = if (plugin.downloadUrl.isNotBlank()) {
            validatePublicHttpsUrl(plugin.downloadUrl)
            onLog(LogLevel.PLUGIN, "STORE", "Downloading ${plugin.downloadUrl} ...")
            val req = Request.Builder()
                .url(plugin.downloadUrl)
                .header("User-Agent", "BotEngine-Android/1.0")
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Download failed: HTTP ${resp.code}")
                }
                resp.body?.bytes() ?: throw IllegalStateException("Empty plugin download")
            }
        } else if (plugin.assetPath.isNotBlank()) {
            context.assets.open(plugin.assetPath).use { it.readBytes() }
        } else {
            throw IllegalStateException("Plugin manifest entry lacks downloadUrl or assetPath.")
        }

        destFile.writeBytes(bytes)
        val installed = readInstalledVersions(commandsDir).toMutableMap()
        installed[plugin.id] = plugin.version
        writeInstalledVersions(commandsDir, installed)

        onLog(
            LogLevel.DISK,
            "DISK",
            "Wrote ${destFile.name} (${bytes.size} bytes) to commands/${plugin.category}/ | commands: ${plugin.commands.joinToString(", ") { ".$it" }}"
        )
        if (plugin.requiredPackages.isNotEmpty()) {
            onLog(
                LogLevel.INFO,
                "STORE",
                "Required npm dependencies for ${plugin.name}: ${plugin.requiredPackages.joinToString(", ")}"
            )
        }
        destFile
    }

    fun removePlugin(
        context: Context,
        plugin: StorePluginItem,
        onLog: (LogLevel, String, String) -> Unit
    ): Result<Long> = runCatching {
        val botDir = BotSetupManager.getBotDir(context)
        val commandsDir = File(botDir, "commands")
        val target = confineToBase(
            commandsDir,
            File(File(commandsDir, sanitizeSegment(plugin.category)), sanitizeFileName(plugin.fileName))
        )
        var freed = 0L
        if (target.exists()) {
            freed = target.length()
            target.delete()
        }
        val installed = readInstalledVersions(commandsDir).toMutableMap()
        installed.remove(plugin.id)
        writeInstalledVersions(commandsDir, installed)
        onLog(
            LogLevel.WARN,
            "STORE",
            "Removed commands/${plugin.category}/${plugin.fileName} (${freed} bytes freed)"
        )
        freed
    }

    private fun readInstalledVersions(commandsDir: File): Map<String, String> {
        val idxFile = File(commandsDir, INSTALLED_INDEX)
        if (!idxFile.exists()) return emptyMap()
        return runCatching {
            val obj = JSONObject(idxFile.readText())
            buildMap {
                val keys = obj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    put(k, obj.optString(k, "1.0.0"))
                }
            }
        }.getOrDefault(emptyMap())
    }

    private fun writeInstalledVersions(commandsDir: File, map: Map<String, String>) {
        commandsDir.mkdirs()
        val obj = JSONObject()
        for ((k, v) in map) {
            obj.put(k, v)
        }
        File(commandsDir, INSTALLED_INDEX).writeText(obj.toString(2))
    }

    private fun sanitizeSegment(raw: String): String {
        return raw.replace(Regex("[^a-zA-Z0-9_-]"), "").ifBlank { "utilities" }
    }

    private fun sanitizeFileName(raw: String): String {
        val base = raw.replace(Regex("[^a-zA-Z0-9._-]"), "_")
        return if (base.endsWith(".js")) base else "$base.js"
    }

    private fun confineToBase(baseDir: File, target: File): File {
        val baseCanon = baseDir.canonicalPath
        val targetCanon = target.canonicalPath
        require(targetCanon.startsWith(baseCanon + File.separator)) {
            "Invalid plugin path outside commands directory."
        }
        return target
    }

    /**
     * Prevents SSRF by requiring HTTPS and rejecting loopback/private/link-local addresses.
     */
    private fun validatePublicHttpsUrl(rawUrl: String) {
        val parsed = URL(rawUrl)
        require(parsed.protocol.equals("https", ignoreCase = true)) {
            "Only HTTPS URLs are allowed for remote manifests and plugins."
        }
        val host = parsed.host.lowercase()
        require(host.isNotBlank() && host != "localhost" && host != "127.0.0.1" && host != "::1") {
            "Localhost URLs are blocked."
        }
        val resolved = InetAddress.getAllByName(host)
        for (addr in resolved) {
            require(
                !addr.isLoopbackAddress &&
                    !addr.isSiteLocalAddress &&
                    !addr.isLinkLocalAddress &&
                    !addr.isAnyLocalAddress &&
                    !addr.isMulticastAddress
            ) {
                "Private or link-local hosts are not permitted."
            }
        }
    }
}
