package com.example.service

import android.os.StatFs
import com.example.model.InstalledPackage
import com.example.model.LogLevel
import okhttp3.OkHttpClient
import okhttp3.Request
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.gzip.GzipCompressorInputStream
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.InputStream
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class BatchInstallReport(
    val installedCount: Int,
    val skippedNativeCount: Int,
    val failedCount: Int
)

class NpmTarballInstaller(
    private val projectDir: File,
    private val onLog: (LogLevel, String, String) -> Unit
) {
    companion object {
        private const val MAX_DEPENDENCY_COUNT = 350
        private val NATIVE_ADDON_HINTS = listOf(
            "binding.gyp",
            "node-gyp",
            "prebuild-install",
            "node-pre-gyp",
            "cmake-js",
            "napi-build-utils"
        )
        private val KNOWN_NATIVE_PACKAGES = setOf(
            "sharp",
            "canvas",
            "sqlite3",
            "better-sqlite3",
            "bcrypt",
            "argon2",
            "re2"
        )
    }

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    private val packageJsonFile: File
        get() = File(projectDir, "package.json")

    private val nodeModulesDir: File
        get() = File(projectDir, "node_modules").apply { mkdirs() }

    fun listPackages(): List<InstalledPackage> {
        val pkgJson = readPackageJson()
        val deps = pkgJson.optJSONObject("dependencies") ?: return emptyList()
        val result = mutableListOf<InstalledPackage>()
        val keys = deps.keys()
        while (keys.hasNext()) {
            val name = keys.next()
            val version = deps.optString(name, "latest")
            val modDir = resolvePackageDir(name)
            val exists = modDir.exists() && modDir.isDirectory
            val sizeKb = if (exists) computeDirectorySizeBytes(modDir) / 1024L else 0L
            result.add(
                InstalledPackage(
                    name = name,
                    version = version,
                    installedOnDisk = exists,
                    sizeKb = sizeKb
                )
            )
        }
        return result.sortedBy { it.name.lowercase() }
    }

    /**
     * Pure-Kotlin dependency resolver & tarball extractor reading projectDir/package.json.
     * Bypasses broken glibc Node/npm binaries completely on Android Bionic.
     */
    fun installDependenciesFromPackageJson(
        onProgress: ((String) -> Unit)? = null
    ): Result<BatchInstallReport> {
        if (!packageJsonFile.exists()) {
            val msg = "package.json not found in ${projectDir.absolutePath}"
            onLog(LogLevel.ERROR, "NPM", msg)
            onProgress?.invoke("\u001B[1;31m[ERROR]\u001B[0m $msg")
            return Result.failure(IllegalStateException(msg))
        }

        val rootPkgJson = readPackageJson()
        val rootDeps = rootPkgJson.optJSONObject("dependencies")
        if (rootDeps == null || rootDeps.length() == 0) {
            onProgress?.invoke("\u001B[1;32m[NPM]\u001B[0m No dependencies declared in package.json.")
            return Result.success(BatchInstallReport(0, 0, 0))
        }

        val queue = ArrayDeque<Pair<String, String>>()
        val queuedOrDone = HashSet<String>()
        val rootKeys = rootDeps.keys()
        while (rootKeys.hasNext()) {
            val dep = rootKeys.next()
            val spec = rootDeps.optString(dep, "latest")
            if (queuedOrDone.add(dep)) {
                queue.addLast(dep to spec)
            }
        }

        var installedCount = 0
        var skippedNativeCount = 0
        var failedCount = 0

        onProgress?.invoke(
            "\u001B[1;32m[NPM]\u001B[0m Resolving ${queue.size} root packages from registry.npmjs.org (pure-Kotlin tarball installer)..."
        )

        while (queue.isNotEmpty() && installedCount + skippedNativeCount + failedCount < MAX_DEPENDENCY_COUNT) {
            val (pkgName, versionSpec) = queue.removeFirst()
            if (!isValidPackageName(pkgName)) continue

            val targetDir = resolvePackageDir(pkgName)
            if (targetDir.exists() && File(targetDir, "package.json").exists()) {
                // Already installed on disk; still enqueue any missing direct sub-dependencies
                runCatching {
                    val existingJson = JSONObject(File(targetDir, "package.json").readText())
                    val subDeps = existingJson.optJSONObject("dependencies")
                    if (subDeps != null) {
                        val ks = subDeps.keys()
                        while (ks.hasNext()) {
                            val sub = ks.next()
                            val subSpec = subDeps.optString(sub, "latest")
                            if (queuedOrDone.add(sub)) queue.addLast(sub to subSpec)
                        }
                    }
                }
                installedCount++
                continue
            }

            if (pkgName.lowercase() in KNOWN_NATIVE_PACKAGES) {
                skippedNativeCount++
                val warn = "[WARN] Skipping native C++ addon '$pkgName' ($versionSpec)"
                onLog(LogLevel.WARN, "NPM", warn)
                onProgress?.invoke("\u001B[1;33m$warn\u001B[0m")
                continue
            }

            var resolvedVersionObj: JSONObject? = null
            var lastErr: Exception? = null
            for (attempt in 1..2) {
                try {
                    val (resolvedVer, verObj) = resolvePackageVersion(pkgName, versionSpec)
                    resolvedVersionObj = verObj

                    if (hasNativeAddonMetadata(pkgName, verObj)) {
                        skippedNativeCount++
                        val warn = "[WARN] Skipping native package '$pkgName@$resolvedVer'"
                        onLog(LogLevel.WARN, "NPM", warn)
                        onProgress?.invoke("\u001B[1;33m$warn\u001B[0m")
                        lastErr = null
                        break
                    }

                    val tarballUrl = verObj.optJSONObject("dist")?.optString("tarball").orEmpty()
                    if (tarballUrl.isBlank()) {
                        throw IllegalStateException("Missing tarball URL for $pkgName@$resolvedVer")
                    }

                    if (targetDir.exists()) targetDir.deleteRecursively()
                    targetDir.mkdirs()

                    val tarReq = Request.Builder()
                        .url(tarballUrl)
                        .header("User-Agent", "BotEngine-Android/1.0")
                        .build()

                    httpClient.newCall(tarReq).execute().use { resp ->
                        if (!resp.isSuccessful) {
                            throw IllegalStateException("HTTP ${resp.code} downloading $pkgName@$resolvedVer")
                        }
                        val stream = resp.body?.byteStream() ?: throw IllegalStateException("Empty tarball")
                        extractTarGzStream(stream, targetDir, pkgName, skipNativeCheck = true)
                    }

                    installedCount++
                    if (installedCount <= 12 || installedCount % 10 == 0) {
                        val msg = "[$installedCount] Installed $pkgName@$resolvedVer"
                        onLog(LogLevel.PLUGIN, "NPM", msg)
                        onProgress?.invoke("\u001B[1;32m[NPM]\u001B[0m $msg (remaining queue: ${queue.size})")
                    }

                    val transitive = verObj.optJSONObject("dependencies")
                    if (transitive != null) {
                        val ks = transitive.keys()
                        while (ks.hasNext()) {
                            val sub = ks.next()
                            val subSpec = transitive.optString(sub, "latest")
                            if (queuedOrDone.add(sub)) {
                                queue.addLast(sub to subSpec)
                            }
                        }
                    }
                    lastErr = null
                    break
                } catch (e: Exception) {
                    lastErr = e
                    if (targetDir.exists()) targetDir.deleteRecursively()
                }
            }

            if (lastErr != null && resolvedVersionObj == null || (lastErr != null && !targetDir.exists())) {
                failedCount++
                val errMsg = "Failed $pkgName ($versionSpec): ${lastErr?.message}"
                onLog(LogLevel.WARN, "NPM", errMsg)
                onProgress?.invoke("\u001B[1;33m[NPM_WARN]\u001B[0m $errMsg")
            }
        }

        val summary = "Pure-Kotlin npm install complete: $installedCount packages installed, $skippedNativeCount native skipped, $failedCount warnings."
        onLog(LogLevel.DISK, "NPM", summary)
        onProgress?.invoke("\u001B[1;32m[NPM]\u001B[0m $summary")

        return if (installedCount > 0) {
            Result.success(BatchInstallReport(installedCount, skippedNativeCount, failedCount))
        } else {
            Result.failure(IllegalStateException("Could not install any dependencies from package.json ($failedCount failures)"))
        }
    }

    fun installFromPackageJson(onProgress: ((String) -> Unit)? = null): Result<BatchInstallReport> =
        installDependenciesFromPackageJson(onProgress)

    private fun resolvePackageVersion(pkgName: String, versionSpec: String): Pair<String, JSONObject> {
        val encodedName = if (pkgName.startsWith("@")) {
            pkgName.replace("/", "%2F")
        } else {
            URLEncoder.encode(pkgName, "UTF-8")
        }
        val url = "https://registry.npmjs.org/$encodedName"
        val metaJson = httpClient.newCall(
            Request.Builder()
                .url(url)
                .header("Accept", "application/json")
                .header("User-Agent", "BotEngine-Android/1.0")
                .build()
        ).execute().use { resp ->
            if (!resp.isSuccessful) {
                throw IllegalStateException("Registry returned HTTP ${resp.code} for $pkgName")
            }
            val body = resp.body?.string() ?: throw IllegalStateException("Empty metadata body")
            JSONObject(body)
        }

        val distTags = metaJson.optJSONObject("dist-tags")
        val latestTag = distTags?.optString("latest").orEmpty()
        val versions = metaJson.optJSONObject("versions")
            ?: throw IllegalStateException("Missing versions object for $pkgName")

        val chosenVersion = pickBestVersion(versions, versionSpec, latestTag)
        val verObj = versions.optJSONObject(chosenVersion)
            ?: throw IllegalStateException("Version $chosenVersion metadata missing for $pkgName")
        return chosenVersion to verObj
    }

    private fun pickBestVersion(versions: JSONObject, spec: String, latestTag: String): String {
        val trimmed = spec.trim()
        if (trimmed.isEmpty() || trimmed == "*" || trimmed.equals("latest", ignoreCase = true)) {
            if (latestTag.isNotBlank() && versions.has(latestTag)) return latestTag
        }
        if (versions.has(trimmed)) return trimmed

        val cleanSpec = trimmed.removePrefix("^").removePrefix("~").removePrefix("=").trim()
        if (versions.has(cleanSpec)) return cleanSpec

        val targetParts = parseSemver(cleanSpec)
        if (targetParts != null) {
            val isCaret = trimmed.startsWith("^")
            val isTilde = trimmed.startsWith("~")
            var bestKey: String? = null
            var bestParts: Triple<Int, Int, Int>? = null
            val keys = versions.keys()
            while (keys.hasNext()) {
                val candidate = keys.next()
                if (candidate.contains("-")) continue // prefer stable releases
                val cParts = parseSemver(candidate) ?: continue
                val matches = when {
                    isCaret -> {
                        if (targetParts.first > 0) {
                            cParts.first == targetParts.first && compareSemver(cParts, targetParts) >= 0
                        } else {
                            cParts.first == 0 && cParts.second == targetParts.second && compareSemver(cParts, targetParts) >= 0
                        }
                    }
                    isTilde -> {
                        cParts.first == targetParts.first &&
                            cParts.second == targetParts.second &&
                            cParts.third >= targetParts.third
                    }
                    else -> compareSemver(cParts, targetParts) >= 0
                }
                if (matches && (bestParts == null || compareSemver(cParts, bestParts) > 0)) {
                    bestParts = cParts
                    bestKey = candidate
                }
            }
            if (bestKey != null) return bestKey
        }

        if (latestTag.isNotBlank() && versions.has(latestTag)) return latestTag
        val fallbackKeys = versions.keys()
        if (fallbackKeys.hasNext()) return fallbackKeys.next()
        throw IllegalStateException("No matching versions for spec '$spec'")
    }

    private fun parseSemver(raw: String): Triple<Int, Int, Int>? {
        val core = raw.substringBefore("-").substringBefore("+")
        val parts = core.split(".")
        if (parts.isEmpty()) return null
        val major = parts.getOrNull(0)?.toIntOrNull() ?: return null
        val minor = parts.getOrNull(1)?.toIntOrNull() ?: 0
        val patch = parts.getOrNull(2)?.toIntOrNull() ?: 0
        return Triple(major, minor, patch)
    }

    private fun compareSemver(a: Triple<Int, Int, Int>, b: Triple<Int, Int, Int>): Int {
        if (a.first != b.first) return a.first.compareTo(b.first)
        if (a.second != b.second) return a.second.compareTo(b.second)
        return a.third.compareTo(b.third)
    }

    fun installPackage(rawName: String): Result<InstalledPackage> {
        val pkgName = rawName.trim()
        if (!isValidPackageName(pkgName)) {
            val err = "Invalid npm package name: '$rawName'"
            onLog(LogLevel.ERROR, "NPM", err)
            return Result.failure(IllegalArgumentException(err))
        }

        val targetDir = resolvePackageDir(pkgName)
        val previousBytes = if (targetDir.exists()) computeDirectorySizeBytes(targetDir) else 0L

        return try {
            val isScoped = pkgName.startsWith("@")
            val registryUrl = if (isScoped) {
                "https://registry.npmjs.org/${pkgName.replace("/", "%2F")}"
            } else {
                "https://registry.npmjs.org/${URLEncoder.encode(pkgName, "UTF-8")}/latest"
            }

            onLog(LogLevel.INFO, "NPM", "Fetching metadata: $registryUrl")
            val metaJson = httpClient.newCall(
                Request.Builder()
                    .url(registryUrl)
                    .header("Accept", "application/json")
                    .header("User-Agent", "BotEngine-Android/1.0")
                    .build()
            ).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Registry returned HTTP ${resp.code} for $pkgName")
                }
                val body = resp.body?.string() ?: throw IllegalStateException("Empty metadata body")
                JSONObject(body)
            }

            val versionObj = if (isScoped) {
                val distTags = metaJson.optJSONObject("dist-tags")
                    ?: throw IllegalStateException("Missing dist-tags in registry response")
                val latest = distTags.optString("latest")
                val versions = metaJson.optJSONObject("versions")
                    ?: throw IllegalStateException("Missing versions object")
                versions.optJSONObject(latest)
                    ?: throw IllegalStateException("Version $latest metadata missing")
            } else {
                metaJson
            }

            val latestVersion = versionObj.optString("version")
                .ifBlank { throw IllegalStateException("Missing version field for $pkgName") }

            if (hasNativeAddonMetadata(pkgName, versionObj)) {
                val warnMsg = nativeAddonWarning(pkgName)
                onLog(LogLevel.WARN, "NPM", warnMsg)
                return Result.failure(NativeAddonException(warnMsg))
            }

            val dist = versionObj.optJSONObject("dist")
                ?: throw IllegalStateException("Missing dist object for $pkgName@$latestVersion")
            val tarballUrl = dist.optString("tarball")
            val unpackedSize = dist.optLong("unpackedSize", 0L)
            if (tarballUrl.isBlank()) {
                throw IllegalStateException("Missing tarball URL for $pkgName@$latestVersion")
            }

            onLog(
                LogLevel.INFO,
                "NPM",
                "Downloading $pkgName@$latestVersion (${if (unpackedSize > 0) BotSetupManager.formatBytes(unpackedSize) else "tarball"})..."
            )
            if (targetDir.exists()) {
                targetDir.deleteRecursively()
            }
            targetDir.mkdirs()

            val tarReq = Request.Builder()
                .url(tarballUrl)
                .header("User-Agent", "BotEngine-Android/1.0")
                .build()

            var extractedFiles = 0
            var downloadedTarBytes = 0L
            httpClient.newCall(tarReq).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Tarball download failed (HTTP ${resp.code})")
                }
                downloadedTarBytes = resp.body?.contentLength()?.coerceAtLeast(0L) ?: 0L
                val stream = resp.body?.byteStream()
                    ?: throw IllegalStateException("Empty tarball stream")
                extractedFiles = extractTarGzStream(stream, targetDir, pkgName, skipNativeCheck = false)
            }

            val pkgJson = readPackageJson()
            val deps = pkgJson.optJSONObject("dependencies") ?: JSONObject().also {
                pkgJson.put("dependencies", it)
            }
            deps.put(pkgName, "^$latestVersion")
            writePackageJson(pkgJson)

            val newBytes = computeDirectorySizeBytes(targetDir)
            val deltaBytes = newBytes - previousBytes
            val sizeKb = newBytes / 1024L
            val freeBytes = runCatching { StatFs(projectDir.absolutePath).availableBytes }.getOrDefault(0L)

            onLog(
                LogLevel.DISK,
                "DISK",
                "Extracted $pkgName@$latestVersion: $extractedFiles files | +${BotSetupManager.formatBytes(deltaBytes.coerceAtLeast(0L))} (archive ${BotSetupManager.formatBytes(downloadedTarBytes)}) | Free: ${BotSetupManager.formatBytes(freeBytes)}"
            )
            Result.success(
                InstalledPackage(
                    name = pkgName,
                    version = "^$latestVersion",
                    installedOnDisk = true,
                    sizeKb = sizeKb
                )
            )
        } catch (e: NativeAddonException) {
            if (targetDir.exists()) targetDir.deleteRecursively()
            onLog(LogLevel.WARN, "NPM", e.message ?: nativeAddonWarning(pkgName))
            Result.failure(e)
        } catch (e: Exception) {
            if (targetDir.exists()) targetDir.deleteRecursively()
            onLog(LogLevel.ERROR, "NPM", "Install failed for $pkgName: ${e.message}")
            Result.failure(e)
        }
    }

    fun removePackage(rawName: String, removeFromPackageJson: Boolean = false): Result<Unit> {
        val pkgName = rawName.trim()
        if (!isValidPackageName(pkgName)) {
            return Result.failure(IllegalArgumentException("Invalid package name"))
        }
        return try {
            val targetDir = resolvePackageDir(pkgName)
            val freedBytes = if (targetDir.exists()) computeDirectorySizeBytes(targetDir) else 0L
            if (targetDir.exists()) {
                targetDir.deleteRecursively()
            }
            if (pkgName.startsWith("@")) {
                val scopeDir = targetDir.parentFile
                if (scopeDir != null && scopeDir.exists() && scopeDir.listFiles().isNullOrEmpty()) {
                    scopeDir.delete()
                }
            }
            if (removeFromPackageJson) {
                val pkgJson = readPackageJson()
                val deps = pkgJson.optJSONObject("dependencies")
                deps?.remove(pkgName)
                writePackageJson(pkgJson)
            }
            onLog(
                LogLevel.DISK,
                "DISK",
                "Removed node_modules/$pkgName (-${BotSetupManager.formatBytes(freedBytes)})"
            )
            Result.success(Unit)
        } catch (e: Exception) {
            onLog(LogLevel.ERROR, "NPM", "Failed to remove $pkgName: ${e.message}")
            Result.failure(e)
        }
    }

    private fun extractTarGzStream(
        input: InputStream,
        destDir: File,
        pkgName: String,
        skipNativeCheck: Boolean
    ): Int {
        val canonicalDest = destDir.canonicalPath
        var count = 0
        GzipCompressorInputStream(BufferedInputStream(input)).use { gzipIn ->
            TarArchiveInputStream(gzipIn).use { tarIn ->
                var entry = tarIn.nextEntry
                while (entry != null) {
                    val cleanRaw = entry.name.replace('\\', '/').removePrefix("./").trimStart('/')
                    val relPath = if (cleanRaw.startsWith("package/")) {
                        cleanRaw.removePrefix("package/")
                    } else {
                        val idx = cleanRaw.indexOf('/')
                        if (idx >= 0) cleanRaw.substring(idx + 1) else cleanRaw
                    }.trimStart('/')

                    if (!skipNativeCheck && (relPath.lowercase().endsWith("binding.gyp") || relPath.lowercase().endsWith(".node"))) {
                        throw NativeAddonException(nativeAddonWarning(pkgName))
                    }

                    if (relPath.isNotBlank() && !relPath.contains("..")) {
                        val outFile = File(destDir, relPath)
                        val outCanonical = outFile.canonicalPath
                        if (outCanonical == canonicalDest || outCanonical.startsWith(canonicalDest + File.separator)) {
                            if (entry.isDirectory) {
                                if (outFile.exists() && !outFile.isDirectory) outFile.delete()
                                outFile.mkdirs()
                            } else if (!entry.isSymbolicLink) {
                                outFile.parentFile?.mkdirs()
                                if (outFile.exists() && outFile.isDirectory) {
                                    outFile.deleteRecursively()
                                }
                                outFile.outputStream().use { out ->
                                    tarIn.copyTo(out)
                                }
                                count++
                            }
                        }
                    }
                    entry = tarIn.nextEntry
                }
            }
        }
        return count
    }

    private fun hasNativeAddonMetadata(pkgName: String, versionObj: JSONObject): Boolean {
        if (pkgName.lowercase() in KNOWN_NATIVE_PACKAGES) return true
        if (versionObj.optBoolean("gypfile", false)) return true

        val scripts = versionObj.optJSONObject("scripts")
        if (scripts != null) {
            val blob = listOf(
                scripts.optString("install"),
                scripts.optString("preinstall"),
                scripts.optString("postinstall")
            ).joinToString(" ").lowercase()
            if (NATIVE_ADDON_HINTS.any { blob.contains(it) }) return true
        }

        val deps = versionObj.optJSONObject("dependencies")
        val optDeps = versionObj.optJSONObject("optionalDependencies")
        for (obj in listOfNotNull(deps, optDeps)) {
            val keys = obj.keys()
            while (keys.hasNext()) {
                if (keys.next().lowercase() in NATIVE_ADDON_HINTS) return true
            }
        }
        return false
    }

    private fun nativeAddonWarning(pkgName: String): String =
        "Native C++ addon '$pkgName' cannot compile on Android. Use a pure-JS alternative like 'jimp'."

    private fun resolvePackageDir(pkgName: String): File {
        val parts = pkgName.split("/").filter { it.isNotBlank() }
        var current = nodeModulesDir
        for (part in parts) {
            current = File(current, part)
        }
        return current
    }

    private fun isValidPackageName(name: String): Boolean {
        if (name.isBlank() || name.contains("..") || name.contains("\\")) return false
        return Regex("^(@[a-zA-Z0-9._-]+/)?[a-zA-Z0-9._-]+$").matches(name)
    }

    private fun readPackageJson(): JSONObject {
        return try {
            if (packageJsonFile.exists()) {
                JSONObject(packageJsonFile.readText())
            } else {
                JSONObject().apply {
                    put("name", "nancy-bot")
                    put("version", "1.0.0")
                    put("dependencies", JSONObject())
                }
            }
        } catch (_: Exception) {
            JSONObject().apply {
                put("name", "nancy-bot")
                put("version", "1.0.0")
                put("dependencies", JSONObject())
            }
        }
    }

    private fun writePackageJson(json: JSONObject) {
        packageJsonFile.writeText(json.toString(2))
    }

    private fun computeDirectorySizeBytes(dir: File): Long {
        if (!dir.exists()) return 0L
        var total = 0L
        dir.walkTopDown().forEach { f ->
            if (f.isFile) total += f.length()
        }
        return total
    }
}

class NativeAddonException(message: String) : IllegalStateException(message)
