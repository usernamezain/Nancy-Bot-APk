package com.example.service

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.ResponseBody
import okio.Buffer
import okio.BufferedSource
import okio.ForwardingSource
import okio.Source
import okio.buffer
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

data class InstalledAppVersion(
    val versionName: String,
    val versionCode: Long,
    val lastUpdateTimeMs: Long
)

data class RemoteReleaseInfo(
    val tagName: String,
    val releaseName: String,
    val releaseNotes: String,
    val publishedAt: String,
    val assetUpdatedAt: String,
    val assetUrl: String,
    val assetSizeBytes: Long,
    val parsedVersionCode: Long?,
    val updateAvailable: Boolean
)

class InstallPermissionRequiredException(
    message: String = "Allow 'Install unknown apps' permission for BotEngine to install updates."
) : SecurityException(message)

/**
 * Custom OkHttp ResponseBody wrapper that streams byte-accurate download progress
 * as the APK body is read into the app's external cache directory.
 */
class ProgressResponseBody(
    private val delegate: ResponseBody,
    private val onProgress: (bytesRead: Long, contentLength: Long) -> Unit
) : ResponseBody() {

    private var bufferedSource: BufferedSource? = null

    override fun contentType(): MediaType? = delegate.contentType()

    override fun contentLength(): Long = delegate.contentLength()

    override fun source(): BufferedSource {
        if (bufferedSource == null) {
            bufferedSource = wrapSource(delegate.source()).buffer()
        }
        return bufferedSource!!
    }

    private fun wrapSource(source: Source): Source {
        val totalBytes = contentLength()
        return object : ForwardingSource(source) {
            private var totalBytesRead = 0L

            @Throws(IOException::class)
            override fun read(sink: Buffer, byteCount: Long): Long {
                val bytesRead = super.read(sink, byteCount)
                if (bytesRead != -1L) {
                    totalBytesRead += bytesRead
                }
                onProgress(totalBytesRead, totalBytes)
                return bytesRead
            }
        }
    }
}

object UpdateManager {
    const val GITHUB_LATEST_RELEASE_API =
        "https://api.github.com/repos/usernamezain/Nancy-Bot-APk/releases/latest"
    const val DEFAULT_APK_DOWNLOAD_URL =
        "https://github.com/usernamezain/Nancy-Bot-APk/releases/latest/download/BotEngine-latest.apk"
    const val APK_MIME_TYPE = "application/vnd.android.package-archive"
    private const val UPDATE_DIR_NAME = "updates"
    private const val APK_FILE_NAME = "BotEngine-latest.apk"
    private const val ROLLING_TIMESTAMP_SKEW_MS = 120_000L

    private val apiClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    fun readInstalledVersion(context: Context): InstalledAppVersion {
        return runCatching {
            val pm = context.packageManager
            val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(
                    context.packageName,
                    android.content.pm.PackageManager.PackageInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(context.packageName, 0)
            }
            InstalledAppVersion(
                versionName = pkgInfo.versionName ?: "1.0",
                versionCode = PackageInfoCompat.getLongVersionCode(pkgInfo),
                lastUpdateTimeMs = pkgInfo.lastUpdateTime
            )
        }.getOrElse {
            InstalledAppVersion(
                versionName = "1.0",
                versionCode = 1L,
                lastUpdateTimeMs = 0L
            )
        }
    }

    fun canRequestPackageInstalls(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching { context.packageManager.canRequestPackageInstalls() }.getOrDefault(false)
        } else {
            true
        }
    }

    fun buildUnknownAppSourcesIntent(context: Context): Intent {
        return Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${context.packageName}")
        )
    }

    fun resolveUpdateApkFile(context: Context): File {
        val baseCache = context.externalCacheDir ?: context.cacheDir
        val dir = File(baseCache, UPDATE_DIR_NAME).apply { mkdirs() }
        return File(dir, APK_FILE_NAME)
    }

    suspend fun checkForUpdates(context: Context): Result<RemoteReleaseInfo> = withContext(Dispatchers.IO) {
        val local = readInstalledVersion(context)
        try {
            val req = Request.Builder()
                .url(GITHUB_LATEST_RELEASE_API)
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "BotEngine-Android/${local.versionName}")
                .build()

            apiClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val hint = if (resp.code == 404) {
                        "No published GitHub Release found yet (HTTP 404)."
                    } else {
                        "GitHub Releases API returned HTTP ${resp.code}."
                    }
                    return@withContext Result.failure(IllegalStateException(hint))
                }
                val rawJson = resp.body?.string().orEmpty()
                if (rawJson.isBlank()) {
                    return@withContext Result.failure(IllegalStateException("Empty response from GitHub Releases API."))
                }
                val parsed = parseGitHubReleaseJson(
                    rawJson = rawJson,
                    localVersionName = local.versionName,
                    localVersionCode = local.versionCode,
                    localLastUpdateTimeMs = local.lastUpdateTimeMs
                )
                Result.success(parsed)
            }
        } catch (t: Throwable) {
            Result.failure(
                IllegalStateException(t.message ?: "Failed to check GitHub Releases")
            )
        }
    }

    internal fun parseGitHubReleaseJson(
        rawJson: String,
        localVersionName: String,
        localVersionCode: Long,
        localLastUpdateTimeMs: Long
    ): RemoteReleaseInfo {
        val json = JSONObject(rawJson)
        val tagName = json.optString("tag_name", "").ifBlank { "latest" }
        val releaseName = json.optString("name", "").ifBlank { tagName }
        val body = json.optString("body", "").trim()
        val publishedAt = json.optString("published_at", "")

        var assetUrl = DEFAULT_APK_DOWNLOAD_URL
        var assetSize = 0L
        var assetUpdatedAt = publishedAt
        val assets = json.optJSONArray("assets")
        if (assets != null) {
            for (i in 0 until assets.length()) {
                val asset = assets.optJSONObject(i) ?: continue
                val name = asset.optString("name", "")
                val dl = asset.optString("browser_download_url", "")
                if (dl.isNotBlank() && (name.endsWith(".apk", ignoreCase = true) || dl.endsWith(".apk", ignoreCase = true))) {
                    assetUrl = dl
                    assetSize = asset.optLong("size", 0L)
                    assetUpdatedAt = asset.optString("updated_at", "").ifBlank { publishedAt }
                    if (name.equals(APK_FILE_NAME, ignoreCase = true)) {
                        break
                    }
                }
            }
        }

        val remoteCode = extractRemoteVersionCode(tagName, body)
        val remoteTimestampMs = parseIso8601Millis(assetUpdatedAt.ifBlank { publishedAt })
        val isNewer = evaluateUpdateAvailability(
            remoteTag = tagName,
            remoteVersionCode = remoteCode,
            remoteTimestampMs = remoteTimestampMs,
            localVersionName = localVersionName,
            localVersionCode = localVersionCode,
            localLastUpdateTimeMs = localLastUpdateTimeMs
        )

        return RemoteReleaseInfo(
            tagName = tagName,
            releaseName = releaseName,
            releaseNotes = body.ifBlank { "GitHub Release $tagName" },
            publishedAt = assetUpdatedAt.ifBlank { publishedAt },
            assetUpdatedAt = assetUpdatedAt,
            assetUrl = assetUrl,
            assetSizeBytes = assetSize,
            parsedVersionCode = remoteCode,
            updateAvailable = isNewer
        )
    }

    internal fun evaluateUpdateAvailability(
        remoteTag: String,
        remoteVersionCode: Long?,
        remoteTimestampMs: Long?,
        localVersionName: String,
        localVersionCode: Long,
        localLastUpdateTimeMs: Long
    ): Boolean {
        if (remoteVersionCode != null && remoteVersionCode > localVersionCode) {
            return true
        }
        val remoteParts = parseSemVerParts(remoteTag)
        val localParts = parseSemVerParts(localVersionName)
        if (remoteParts.isNotEmpty() && localParts.isNotEmpty()) {
            val cmp = compareSemVer(remoteParts, localParts)
            if (cmp != 0) {
                return cmp > 0
            }
            // Exact semver match: only update if explicit remote versionCode is strictly higher
            return remoteVersionCode != null && remoteVersionCode > localVersionCode
        }

        // Rolling tag like "latest": compare release asset timestamp against installed APK update time
        if (remoteTimestampMs != null && localLastUpdateTimeMs > 0L) {
            return remoteTimestampMs > (localLastUpdateTimeMs + ROLLING_TIMESTAMP_SKEW_MS)
        }
        return false
    }

    internal fun extractRemoteVersionCode(tagName: String, releaseBody: String): Long? {
        val tagPlus = Regex("\\+(\\d+)").find(tagName)?.groupValues?.getOrNull(1)?.toLongOrNull()
        if (tagPlus != null) return tagPlus

        val pureDigits = Regex("^(?:build[-_]?)?(\\d+)$", RegexOption.IGNORE_CASE)
            .find(tagName.trim())
            ?.groupValues
            ?.getOrNull(1)
            ?.toLongOrNull()
        if (pureDigits != null) return pureDigits

        val bodyCode = Regex("versionCode\\s*[:=]\\s*(\\d+)", RegexOption.IGNORE_CASE)
            .find(releaseBody)
            ?.groupValues
            ?.getOrNull(1)
            ?.toLongOrNull()
        if (bodyCode != null) return bodyCode

        return null
    }

    internal fun parseSemVerParts(raw: String): List<Int> {
        val clean = raw.trim()
            .removePrefix("v")
            .removePrefix("V")
            .substringBefore("+")
            .substringBefore("-")
        if (clean.isEmpty() || !clean.first().isDigit()) return emptyList()
        val parts = clean.split(".")
        if (parts.any { it.isEmpty() || !it.all(Char::isDigit) }) return emptyList()
        return parts.mapNotNull { it.toIntOrNull() }
    }

    private fun compareSemVer(left: List<Int>, right: List<Int>): Int {
        val maxLen = maxOf(left.size, right.size)
        for (i in 0 until maxLen) {
            val l = left.getOrElse(i) { 0 }
            val r = right.getOrElse(i) { 0 }
            if (l != r) return l.compareTo(r)
        }
        return 0
    }

    private fun parseIso8601Millis(iso: String): Long? {
        if (iso.isBlank()) return null
        val patterns = listOf(
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ssXXX"
        )
        for (pattern in patterns) {
            val parsed = runCatching {
                SimpleDateFormat(pattern, Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }.parse(iso)?.time
            }.getOrNull()
            if (parsed != null) return parsed
        }
        return null
    }

    /**
     * Downloads the APK from [downloadUrl] into externalCacheDir/updates/BotEngine-latest.apk
     * using OkHttp + [ProgressResponseBody] so real-time progress and MB transferred stream to UI.
     */
    suspend fun downloadApk(
        context: Context,
        downloadUrl: String,
        onProgress: (bytesRead: Long, totalBytes: Long, progress: Float) -> Unit
    ): Result<File> = withContext(Dispatchers.IO) {
        val trimmedUrl = downloadUrl.trim()
        if (!trimmedUrl.startsWith("https://", ignoreCase = true) &&
            !trimmedUrl.startsWith("http://", ignoreCase = true)
        ) {
            return@withContext Result.failure(IllegalArgumentException("Enter a valid HTTP/HTTPS APK URL."))
        }

        val destFile = resolveUpdateApkFile(context)
        val partFile = File(destFile.parentFile, "$APK_FILE_NAME.part")
        if (partFile.exists()) partFile.delete()

        try {
            var lastUiEmitMs = 0L
            val downloadClient = apiClient.newBuilder()
                .readTimeout(120, TimeUnit.SECONDS)
                .addNetworkInterceptor { chain ->
                    val originalResponse = chain.proceed(chain.request())
                    val body = originalResponse.body ?: return@addNetworkInterceptor originalResponse
                    originalResponse.newBuilder()
                        .body(
                            ProgressResponseBody(body) { bytesRead, contentLength ->
                                val now = System.currentTimeMillis()
                                val done = contentLength > 0L && bytesRead >= contentLength
                                if (done || now - lastUiEmitMs >= 80L) {
                                    lastUiEmitMs = now
                                    val frac = if (contentLength > 0L) {
                                        (bytesRead.toFloat() / contentLength.toFloat()).coerceIn(0f, 1f)
                                    } else {
                                        0f
                                    }
                                    onProgress(bytesRead, contentLength.coerceAtLeast(0L), frac)
                                }
                            }
                        )
                        .build()
                }
                .build()

            val request = Request.Builder()
                .url(trimmedUrl)
                .header("User-Agent", "BotEngine-Android/${readInstalledVersion(context).versionName}")
                .build()

            downloadClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    return@withContext Result.failure(
                        IllegalStateException("APK download failed (HTTP ${response.code}).")
                    )
                }
                val body = response.body
                    ?: return@withContext Result.failure(IllegalStateException("Empty APK download stream."))
                val expectedLength = body.contentLength().coerceAtLeast(0L)

                FileOutputStream(partFile).use { fos ->
                    body.source().use { source ->
                        val buffer = ByteArray(16_384)
                        while (true) {
                            val read = source.read(buffer)
                            if (read == -1) break
                            fos.write(buffer, 0, read)
                        }
                        fos.flush()
                    }
                }

                if (!hasValidApkMagicHeader(partFile)) {
                    partFile.delete()
                    return@withContext Result.failure(
                        IllegalStateException("Downloaded file is not a valid Android APK archive.")
                    )
                }

                if (destFile.exists()) destFile.delete()
                if (!partFile.renameTo(destFile)) {
                    partFile.copyTo(destFile, overwrite = true)
                    partFile.delete()
                }
                val finalSize = destFile.length().coerceAtLeast(expectedLength)
                onProgress(destFile.length(), finalSize, 1f)
                Result.success(destFile)
            }
        } catch (t: Throwable) {
            if (partFile.exists()) partFile.delete()
            Result.failure(
                IllegalStateException(t.message ?: "APK download failed")
            )
        }
    }

    /**
     * Optional system DownloadManager request builder for devices/flows that delegate queueing.
     */
    fun buildDownloadManagerRequest(context: Context, downloadUrl: String): DownloadManager.Request {
        val destFile = resolveUpdateApkFile(context)
        return DownloadManager.Request(Uri.parse(downloadUrl.trim()))
            .setTitle("BotEngine Update")
            .setDescription("Downloading BotEngine APK")
            .setMimeType(APK_MIME_TYPE)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationUri(Uri.fromFile(destFile))
            .setAllowedOverMetered(true)
            .setAllowedOverRoaming(true)
    }

    internal fun hasValidApkMagicHeader(file: File): Boolean {
        if (!file.exists() || !file.isFile || file.length() < 4L) return false
        return runCatching {
            val header = ByteArray(4)
            file.inputStream().use { it.read(header) }
            header[0] == 0x50.toByte() &&
                header[1] == 0x4B.toByte() &&
                header[2] == 0x03.toByte() &&
                header[3] == 0x04.toByte()
        }.getOrDefault(false)
    }

    fun buildPackageInstallerIntent(context: Context, apkFile: File): Intent {
        val apkUri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, APK_MIME_TYPE)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }

    fun launchPackageInstaller(context: Context, apkFile: File): Result<Unit> {
        if (!hasValidApkMagicHeader(apkFile)) {
            return Result.failure(IllegalStateException("APK file is missing or corrupted on disk."))
        }
        if (!canRequestPackageInstalls(context)) {
            return Result.failure(InstallPermissionRequiredException())
        }
        return runCatching {
            val intent = buildPackageInstallerIntent(context, apkFile)
            context.startActivity(intent)
        }
    }
}
