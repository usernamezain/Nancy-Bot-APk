package com.example.service

import com.example.model.BotProfile
import com.example.model.EnvEditorSnapshot
import com.example.model.EnvSyntaxIssue
import com.example.model.EnvVarCategory
import com.example.model.EnvVarEntry
import org.json.JSONObject
import java.io.File

/**
 * Pure Kotlin .env manager for context.filesDir/nancy-bot/.env.
 * Preserves comments, blank lines, and key ordering; writes .env.bak atomically
 * before every overwrite; enforces key validation, secret masking, and config.json sync.
 */
object EnvFileManager {
    private val SECRET_KEY_REGEX = Regex("(KEY|TOKEN|SECRET|PASSWORD|SESSION|COOKIE|API)", RegexOption.IGNORE_CASE)
    private val VALID_KEY_REGEX = Regex("^[A-Z0-9_]{1,64}$")
    private val ENV_USAGE_REGEX = Regex("""process\.env\.([A-Z][A-Z0-9_]*)""")

    private val CORE_KEYS = setOf(
        "PREFIX", "BOT_PREFIX", "BOT_NAME", "BOT_NUMBER", "OWNER_NUMBER",
        "MODE", "AUTO_READ", "ANTI_DELETE", "POWERED_BY",
        "THUMBNAIL_URL", "WELCOME_MESSAGE", "SESSION_ID"
    )

    private val CRITICAL_KEYS = setOf(
        "OWNER_NUMBER", "BOT_NAME", "PREFIX", "BOT_PREFIX", "BOT_NUMBER", "SESSION_ID"
    )

    private val KNOWN_NANCY_ENV_KEYS = listOf(
        "BOT_NAME", "PREFIX", "OWNER_NUMBER", "BOT_NUMBER",
        "MODE", "AUTO_READ", "ANTI_DELETE", "SESSION_ID",
        "POWERED_BY", "WELCOME_MESSAGE", "THUMBNAIL_URL",
        "GEMINI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY",
        "GROQ_API_KEY", "GIFTED_API_KEY", "GIFTED_API_BASE",
        "SMVD_KEY", "AHM7XMAKKI_API_BASE"
    )

    private val lock = Any()

    fun isSecretKey(key: String): Boolean = SECRET_KEY_REGEX.containsMatchIn(key)

    fun isCriticalKey(key: String): Boolean = key.uppercase() in CRITICAL_KEYS

    fun classifyVar(key: String, value: String): EnvVarCategory {
        val upper = key.uppercase()
        if (isSecretKey(upper)) return EnvVarCategory.SECRET
        val trimmed = value.trim().lowercase()
        if (trimmed == "true" || trimmed == "false") return EnvVarCategory.BOOLEAN
        if (upper in CORE_KEYS) return EnvVarCategory.CORE
        return EnvVarCategory.CUSTOM
    }

    fun maskLogValue(key: String, value: String): String {
        return if (isSecretKey(key)) "*** (masked)" else value
    }

    fun normalizeKey(rawKey: String): String {
        val upper = rawKey.trim().uppercase()
        require(VALID_KEY_REGEX.matches(upper)) {
            "Invalid variable key '$rawKey'. Use uppercase A-Z, 0-9, and _ only."
        }
        return upper
    }

    fun sanitizeSingleLineValue(rawValue: String): String {
        return rawValue.replace(Regex("[\\r\\n]+"), " ")
    }

    fun detectBotEnvKeys(botDir: File): List<String> {
        val found = LinkedHashSet<String>(KNOWN_NANCY_ENV_KEYS)
        if (!botDir.exists()) return found.toList()
        val scanRoots = listOf(
            botDir,
            File(botDir, "lib"),
            File(botDir, "plugins"),
            File(botDir, "handler"),
            File(botDir, "core")
        )
        for (root in scanRoots) {
            if (!root.exists()) continue
            val files = if (root == botDir) {
                root.listFiles()?.filter { it.isFile && it.extension == "js" } ?: emptyList()
            } else {
                root.walkTopDown()
                    .filter { it.isFile && it.extension == "js" }
                    .toList()
            }
            for (f in files) {
                runCatching {
                    val text = f.readText()
                    ENV_USAGE_REGEX.findAll(text).forEach { m ->
                        val k = m.groupValues[1]
                        if (k !in setOf("LOCALAPPDATA", "PROGRAMFILES")) {
                            found.add(k)
                        }
                    }
                }
            }
        }
        return found.toList()
    }

    fun ensureEnvFile(botDir: File): File = synchronized(lock) {
        botDir.mkdirs()
        val envFile = confineToBotDir(botDir, ".env")
        if (!envFile.exists()) {
            writeAtomic(envFile, buildDefaultEnvText(botDir))
        }
        envFile
    }

    fun getSnapshot(botDir: File): EnvEditorSnapshot = synchronized(lock) {
        val envFile = ensureEnvFile(botDir)
        val bakFile = confineToBotDir(botDir, ".env.bak")
        val raw = envFile.readText()
        val (entries, issues) = parseRawEnv(raw)
        EnvEditorSnapshot(
            entries = entries,
            rawText = raw,
            issues = issues,
            hasBackup = bakFile.exists(),
            detectedKeys = detectBotEnvKeys(botDir)
        )
    }

    fun parseRawEnv(rawText: String): Pair<List<EnvVarEntry>, List<EnvSyntaxIssue>> {
        val lines = rawText.replace("\r\n", "\n").split("\n")
        val entries = mutableListOf<EnvVarEntry>()
        val issues = mutableListOf<EnvSyntaxIssue>()
        val seenKeys = mutableMapOf<String, Int>()

        lines.forEachIndexed { idx, rawLine ->
            val lineNumber = idx + 1
            val trimmed = rawLine.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("#")) return@forEachIndexed

            val eqIdx = rawLine.indexOf('=')
            if (eqIdx == -1) {
                issues.add(
                    EnvSyntaxIssue(
                        lineNumber = lineNumber,
                        lineText = rawLine,
                        message = "Missing '=' separator (expected KEY=VALUE)"
                    )
                )
                return@forEachIndexed
            }

            val rawKey = rawLine.substring(0, eqIdx).trim()
            val upperKey = rawKey.uppercase()
            if (!VALID_KEY_REGEX.matches(upperKey)) {
                issues.add(
                    EnvSyntaxIssue(
                        lineNumber = lineNumber,
                        lineText = rawLine,
                        message = "Invalid key '$rawKey' (allowed: A-Z, 0-9, _)"
                    )
                )
                return@forEachIndexed
            }

            val value = unquoteEnvValue(rawLine.substring(eqIdx + 1))
            val prevLine = seenKeys[upperKey]
            if (prevLine != null) {
                issues.add(
                    EnvSyntaxIssue(
                        lineNumber = lineNumber,
                        lineText = rawLine,
                        message = "Duplicate key '$upperKey' overrides line $prevLine"
                    )
                )
            }
            seenKeys[upperKey] = lineNumber

            entries.add(
                EnvVarEntry(
                    key = upperKey,
                    value = value,
                    category = classifyVar(upperKey, value),
                    isSecret = isSecretKey(upperKey),
                    isCritical = isCriticalKey(upperKey),
                    lineNumber = lineNumber
                )
            )
        }
        return entries to issues
    }

    fun setVar(botDir: File, rawKey: String, rawValue: String): Pair<EnvVarEntry, EnvEditorSnapshot> = synchronized(lock) {
        val key = normalizeKey(rawKey)
        val value = sanitizeSingleLineValue(rawValue)
        val envFile = ensureEnvFile(botDir)
        val bakFile = confineToBotDir(botDir, ".env.bak")

        val lines = envFile.readText().replace("\r\n", "\n").split("\n").toMutableList()
        var found = false
        for (i in lines.indices) {
            val line = lines[i]
            val trimmed = line.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("#")) continue
            val eqIdx = line.indexOf('=')
            if (eqIdx == -1) continue
            val existingKey = line.substring(0, eqIdx).trim().uppercase()
            if (existingKey == key) {
                lines[i] = "$key=${formatEnvLineValue(value)}"
                found = true
                break
            }
        }
        if (!found) {
            if (lines.isNotEmpty() && lines.last().isBlank()) {
                lines[lines.lastIndex] = "$key=${formatEnvLineValue(value)}"
            } else {
                lines.add("$key=${formatEnvLineValue(value)}")
            }
        }

        val nextRaw = lines.joinToString("\n").trimEnd('\n') + "\n"
        envFile.copyTo(bakFile, overwrite = true)
        writeAtomic(envFile, nextRaw)

        val (entries, issues) = parseRawEnv(nextRaw)
        syncToConfigJson(botDir, entries)
        val snap = EnvEditorSnapshot(
            entries = entries,
            rawText = nextRaw,
            issues = issues,
            hasBackup = bakFile.exists(),
            detectedKeys = detectBotEnvKeys(botDir)
        )
        val entry = entries.first { it.key == key }
        entry to snap
    }

    fun deleteVar(botDir: File, rawKey: String): Pair<Boolean, EnvEditorSnapshot> = synchronized(lock) {
        val key = normalizeKey(rawKey)
        val envFile = ensureEnvFile(botDir)
        val bakFile = confineToBotDir(botDir, ".env.bak")

        val lines = envFile.readText().replace("\r\n", "\n").split("\n")
        var existed = false
        val kept = lines.filter { line ->
            val trimmed = line.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("#")) return@filter true
            val eqIdx = line.indexOf('=')
            if (eqIdx == -1) return@filter true
            val existingKey = line.substring(0, eqIdx).trim().uppercase()
            if (existingKey == key) {
                existed = true
                false
            } else {
                true
            }
        }

        val nextRaw = kept.joinToString("\n").trimEnd('\n') + "\n"
        if (existed) {
            envFile.copyTo(bakFile, overwrite = true)
            writeAtomic(envFile, nextRaw)
        }

        val (entries, issues) = parseRawEnv(nextRaw)
        syncToConfigJson(botDir, entries)
        existed to EnvEditorSnapshot(
            entries = entries,
            rawText = nextRaw,
            issues = issues,
            hasBackup = bakFile.exists(),
            detectedKeys = detectBotEnvKeys(botDir)
        )
    }

    fun saveRaw(botDir: File, rawText: String): EnvEditorSnapshot = synchronized(lock) {
        val envFile = ensureEnvFile(botDir)
        val bakFile = confineToBotDir(botDir, ".env.bak")

        val normalized = rawText.replace("\r\n", "\n").trimEnd('\n') + "\n"
        val (entries, issues) = parseRawEnv(normalized)
        val hardErrors = issues.filterNot { it.message.startsWith("Duplicate key") }
        require(hardErrors.isEmpty()) {
            val first = hardErrors.first()
            "Line ${first.lineNumber}: ${first.message}"
        }

        envFile.copyTo(bakFile, overwrite = true)
        writeAtomic(envFile, normalized)
        syncToConfigJson(botDir, entries)
        EnvEditorSnapshot(
            entries = entries,
            rawText = normalized,
            issues = issues,
            hasBackup = bakFile.exists(),
            detectedKeys = detectBotEnvKeys(botDir)
        )
    }

    fun restoreBackup(botDir: File): EnvEditorSnapshot = synchronized(lock) {
        val envFile = confineToBotDir(botDir, ".env")
        val bakFile = confineToBotDir(botDir, ".env.bak")
        require(bakFile.exists()) { "No .env.bak backup found." }

        val bakText = bakFile.readText()
        writeAtomic(envFile, bakText)
        val (entries, issues) = parseRawEnv(bakText)
        syncToConfigJson(botDir, entries)
        EnvEditorSnapshot(
            entries = entries,
            rawText = bakText,
            issues = issues,
            hasBackup = bakFile.exists(),
            detectedKeys = detectBotEnvKeys(botDir)
        )
    }

    fun syncProfileToEnv(botDir: File, profile: BotProfile): Unit = synchronized(lock) {
        val envFile = confineToBotDir(botDir, ".env")
        if (!envFile.exists()) return
        upsertQuiet(envFile, "BOT_NAME", profile.botName)
        upsertQuiet(envFile, "PREFIX", profile.prefix)
        upsertQuiet(envFile, "OWNER_NUMBER", profile.ownerNumber)
        upsertQuiet(envFile, "AUTO_READ", profile.autoRead.toString())
        upsertQuiet(envFile, "ANTI_DELETE", profile.antiDelete.toString())
    }

    fun exportTextForClipboard(rawText: String, maskSecrets: Boolean): String {
        if (!maskSecrets) return rawText
        return rawText.replace("\r\n", "\n").split("\n").joinToString("\n") { line ->
            val trimmed = line.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("#")) return@joinToString line
            val eqIdx = line.indexOf('=')
            if (eqIdx == -1) return@joinToString line
            val key = line.substring(0, eqIdx).trim().uppercase()
            if (isSecretKey(key)) "$key=••••••••" else line
        }
    }

    private fun upsertQuiet(envFile: File, key: String, value: String) {
        val cleanVal = formatEnvLineValue(value)
        val lines = envFile.readText().replace("\r\n", "\n").split("\n").toMutableList()
        var found = false
        for (i in lines.indices) {
            val line = lines[i]
            val trimmed = line.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("#")) continue
            val eqIdx = line.indexOf('=')
            if (eqIdx == -1) continue
            if (line.substring(0, eqIdx).trim().uppercase() == key) {
                lines[i] = "$key=$cleanVal"
                found = true
                break
            }
        }
        if (!found) lines.add("$key=$cleanVal")
        writeAtomic(envFile, lines.joinToString("\n").trimEnd('\n') + "\n")
    }

    private fun syncToConfigJson(botDir: File, entries: List<EnvVarEntry>) {
        val map = entries.associate { it.key to it.value }
        runCatching {
            val configFile = confineToBotDir(botDir, "config.json")
            if (configFile.exists()) {
                val cfg = JSONObject(configFile.readText())
                var changed = false
                map["BOT_NAME"]?.takeIf { it.isNotBlank() }?.let {
                    cfg.put("botName", it)
                    changed = true
                }
                (map["PREFIX"] ?: map["BOT_PREFIX"])?.takeIf { it.isNotBlank() }?.let {
                    cfg.put("prefix", it)
                    changed = true
                }
                map["OWNER_NUMBER"]?.takeIf { it.isNotBlank() }?.let {
                    cfg.put("ownerNumber", it)
                    changed = true
                }
                map["AUTO_READ"]?.let {
                    cfg.put("autoRead", it.trim().equals("true", ignoreCase = true))
                    changed = true
                }
                map["ANTI_DELETE"]?.let {
                    cfg.put("antiDelete", it.trim().equals("true", ignoreCase = true))
                    changed = true
                }
                if (changed) {
                    writeAtomic(configFile, cfg.toString(2))
                }
            }
        }
        runCatching {
            val mode = map["MODE"]?.trim()?.lowercase()
            if (mode == "public" || mode == "private") {
                val settingsFile = confineToBotDir(botDir, "settings.json")
                if (settingsFile.exists()) {
                    val settings = JSONObject(settingsFile.readText())
                    settings.put("open_mode", mode == "public")
                    writeAtomic(settingsFile, settings.toString(4))
                }
            }
        }
    }

    private fun buildDefaultEnvText(botDir: File): String {
        val profile = runCatching { PluginScanner.readProfileDefaultsFromConfigJs(botDir) }
            .getOrDefault(BotProfile())
        val cfgObj = runCatching {
            val f = File(botDir, "config.json")
            if (f.exists()) JSONObject(f.readText()) else null
        }.getOrNull()
        val settingsObj = runCatching {
            val f = File(botDir, "settings.json")
            if (f.exists()) JSONObject(f.readText()) else null
        }.getOrNull()

        val botName = cfgObj?.optString("botName")?.takeIf { it.isNotBlank() } ?: profile.botName
        val prefix = cfgObj?.optString("prefix")?.takeIf { it.isNotBlank() } ?: profile.prefix
        val owner = cfgObj?.optString("ownerNumber")?.takeIf { it.isNotBlank() } ?: profile.ownerNumber
        val autoRead = cfgObj?.optBoolean("autoRead", profile.autoRead) ?: profile.autoRead
        val antiDelete = cfgObj?.optBoolean("antiDelete", profile.antiDelete) ?: profile.antiDelete
        val openMode = settingsObj?.optBoolean("open_mode", false) ?: false

        val defaults = linkedMapOf(
            "BOT_NAME" to botName,
            "PREFIX" to prefix,
            "OWNER_NUMBER" to owner,
            "BOT_NUMBER" to owner,
            "MODE" to if (openMode) "public" else "private",
            "AUTO_READ" to autoRead.toString(),
            "ANTI_DELETE" to antiDelete.toString(),
            "SESSION_ID" to "",
            "POWERED_BY" to "Mughal Dev",
            "WELCOME_MESSAGE" to "Nancy Working Type .help to Continue..",
            "THUMBNAIL_URL" to "",
            "GEMINI_API_KEY" to "",
            "OPENAI_API_KEY" to "",
            "OPENROUTER_API_KEY" to "",
            "GROQ_API_KEY" to "",
            "GIFTED_API_KEY" to "gifted",
            "GIFTED_API_BASE" to "https://api.gifted.co.ke",
            "SMVD_KEY" to ""
        )

        val sb = StringBuilder()
        sb.appendLine("# ── Nancy-Bot Live Environment Configuration ──")
        sb.appendLine("# Managed dynamically by BotEngine & WhatsApp owner commands")
        sb.appendLine()
        sb.appendLine("# Core Identity & Behavior")
        listOf(
            "BOT_NAME", "PREFIX", "OWNER_NUMBER", "BOT_NUMBER", "MODE",
            "AUTO_READ", "ANTI_DELETE", "SESSION_ID", "POWERED_BY",
            "WELCOME_MESSAGE", "THUMBNAIL_URL"
        ).forEach { k ->
            sb.appendLine("$k=${formatEnvLineValue(defaults[k].orEmpty())}")
        }
        sb.appendLine()
        sb.appendLine("# AI & API Keys")
        listOf(
            "GEMINI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY",
            "GROQ_API_KEY", "GIFTED_API_KEY", "GIFTED_API_BASE", "SMVD_KEY"
        ).forEach { k ->
            sb.appendLine("$k=${formatEnvLineValue(defaults[k].orEmpty())}")
        }

        val extras = detectBotEnvKeys(botDir).filter { it !in defaults.keys && it != "BOT_PREFIX" }
        if (extras.isNotEmpty()) {
            sb.appendLine()
            sb.appendLine("# Detected Plugin Variables")
            extras.forEach { sb.appendLine("$it=") }
        }
        return sb.toString()
    }

    private fun unquoteEnvValue(rawVal: String): String {
        val trimmed = rawVal.trim()
        if (trimmed.length >= 2) {
            if ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
                (trimmed.startsWith('\'') && trimmed.endsWith('\''))
            ) {
                return trimmed.substring(1, trimmed.length - 1)
            }
        }
        return trimmed
    }

    private fun formatEnvLineValue(value: String): String {
        val clean = sanitizeSingleLineValue(value)
        return if (clean.startsWith(' ') || clean.endsWith(' ') || clean.contains('#')) {
            "\"${clean.replace("\"", "\\\"")}\""
        } else {
            clean
        }
    }

    private fun confineToBotDir(botDir: File, relativeName: String): File {
        val baseCanon = botDir.canonicalPath
        val target = File(botDir, relativeName)
        val targetCanon = target.canonicalPath
        require(targetCanon.startsWith(baseCanon + File.separator)) {
            "Invalid path outside bot directory."
        }
        return target
    }

    private fun writeAtomic(target: File, content: String) {
        val tmp = File(target.parentFile, "${target.name}.tmp")
        tmp.writeText(content)
        if (!tmp.renameTo(target)) {
            target.writeText(content)
            tmp.delete()
        }
    }
}
