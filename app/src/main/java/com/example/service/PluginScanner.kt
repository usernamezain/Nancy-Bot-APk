package com.example.service

import com.example.model.BotProfile
import com.example.model.FeatureCategory
import com.example.model.FeatureToggleItem
import com.example.model.LogLevel
import java.io.File

data class RepoStructureCounts(
    val pluginFiles: Int,
    val categoryDirs: Int,
    val coreFiles: Int,
    val helperFiles: Int,
    val organizedCommandFiles: Int
)

object PluginScanner {

    fun mapToOrganizedCategory(rawCategory: String): String {
        return when (rawCategory.lowercase()) {
            "group", "groups" -> "groups"
            "media" -> "media"
            "ai" -> "ai"
            "admin", "owner", "moderation" -> "moderation"
            "autoreplies", "autoreply" -> "autoReplies"
            "vault" -> "vault"
            else -> "utilities"
        }
    }

    fun scanCounts(botDir: File): RepoStructureCounts {
        if (!botDir.exists()) return RepoStructureCounts(0, 0, 0, 0, 0)
        val pluginsDir = File(botDir, "plugins")
        val commandsDir = File(botDir, "commands")
        val coreDir = File(botDir, "core")
        val libDir = File(botDir, "lib")

        val categoryDirs = pluginsDir.listFiles()?.count { it.isDirectory } ?: 0
        val pluginFiles = countJsFiles(pluginsDir)
        val coreFiles = countJsFiles(coreDir)
        val helperFiles = countJsFiles(libDir)
        val organizedCommandFiles = countJsFiles(commandsDir)

        return RepoStructureCounts(
            pluginFiles = pluginFiles,
            categoryDirs = categoryDirs,
            coreFiles = coreFiles,
            helperFiles = helperFiles,
            organizedCommandFiles = organizedCommandFiles
        )
    }

    /**
     * Inspects every real command inside plugins/ and organizes standardized wrappers into
     * commands/<category>/ (groups/, media/, ai/, moderation/, utilities/, autoReplies/, vault/).
     */
    fun organizePluginsIntoCommands(
        botDir: File,
        onLog: (LogLevel, String, String) -> Unit
    ): Int {
        val pluginsDir = File(botDir, "plugins")
        val commandsRoot = File(botDir, "commands")
        val canonicalFolders = listOf("groups", "media", "ai", "moderation", "utilities", "autoReplies", "vault")
        for (folder in canonicalFolders) {
            File(commandsRoot, folder).mkdirs()
        }
        if (!pluginsDir.exists()) return 0

        var organizedCount = 0
        val catDirs = pluginsDir.listFiles()?.filter { it.isDirectory }?.sortedBy { it.name.lowercase() } ?: emptyList()
        for (catDir in catDirs) {
            val mappedCat = mapToOrganizedCategory(catDir.name)
            val destCatDir = File(commandsRoot, mappedCat)
            destCatDir.mkdirs()

            val entries = catDir.listFiles()?.sortedBy { it.name.lowercase() } ?: emptyList()
            for (entry in entries) {
                val targetJs: File?
                val cmdName: String
                if (entry.isDirectory) {
                    val indexJs = File(entry, "index.js")
                    targetJs = if (indexJs.exists()) indexJs else entry.listFiles()?.firstOrNull { it.extension == "js" }
                    cmdName = entry.name.lowercase()
                } else if (entry.isFile && entry.extension == "js") {
                    targetJs = entry
                    val base = entry.nameWithoutExtension.lowercase()
                    cmdName = if (base == "index") catDir.name.lowercase() else base
                } else {
                    continue
                }

                if (targetJs == null || !targetJs.exists()) continue

                val relImport = "../../${targetJs.relativeTo(botDir).path.replace('\\', '/')}"
                val safeName = cmdName.replace(Regex("[^a-zA-Z0-9_-]"), "_")
                val wrapperFile = File(destCatDir, "$safeName.js")
                val wrapperCode = """
                    |const legacy = require("${relImport}");
                    |const target = Array.isArray(legacy) ? legacy[0] : legacy;
                    |module.exports = {
                    |  name: (target && target.name) || "${safeName}",
                    |  category: "${mappedCat}",
                    |  commands: (target && (target.commands || target.aliases)) || ["${safeName}"],
                    |  description: (target && target.description) || "Nancy-Bot ${safeName} command",
                    |  version: (target && target.version) || "1.0.0",
                    |  ownerOnly: Boolean(target && target.ownerOnly),
                    |  groupOnly: Boolean(target && target.groupOnly),
                    |  privateOnly: Boolean(target && target.privateOnly),
                    |  async run({ sock, msg, args, config, db, settings }) {
                    |    if (target && typeof target.execute === "function") {
                    |      return target.execute(sock, msg, args, config, db, settings);
                    |    }
                    |    if (target && typeof target.run === "function") {
                    |      return target.run({ sock, msg, args, config, db, settings });
                    |    }
                    |  }
                    |};
                """.trimMargin() + "\n"

                wrapperFile.writeText(wrapperCode)
                organizedCount++
            }
        }
        onLog(
            LogLevel.PLUGIN,
            "ORGANIZER",
            "Organized $organizedCount Nancy-Bot commands into commands/<category>/ (${canonicalFolders.joinToString(", ")})"
        )
        return organizedCount
    }

    fun scanCategories(botDir: File): List<FeatureCategory> {
        val pluginsDir = File(botDir, "plugins")
        val commandsDir = File(botDir, "commands")

        val featuresByCategory = LinkedHashMap<String, MutableMap<String, FeatureToggleItem>>()

        if (pluginsDir.exists() && pluginsDir.isDirectory) {
            val catDirs = pluginsDir.listFiles()?.filter { it.isDirectory }?.sortedBy { it.name.lowercase() } ?: emptyList()
            for (catDir in catDirs) {
                val catKey = catDir.name.lowercase()
                val bucket = featuresByCategory.getOrPut(catKey) { LinkedHashMap() }
                val entries = catDir.listFiles()?.sortedBy { it.name.lowercase() } ?: emptyList()
                for (entry in entries) {
                    if (entry.isDirectory) {
                        val indexJs = File(entry, "index.js")
                        val hasJs = indexJs.exists() || (entry.listFiles()?.any { it.extension == "js" } == true)
                        if (hasJs) {
                            val key = entry.name.lowercase()
                            bucket[key] = FeatureToggleItem(
                                key = key,
                                label = key,
                                description = "plugins/$catKey/${entry.name}/index.js",
                                enabled = true
                            )
                        }
                    } else if (entry.isFile && entry.extension == "js") {
                        val base = entry.nameWithoutExtension.lowercase()
                        val key = if (base == "index") catKey else base
                        bucket[key] = FeatureToggleItem(
                            key = key,
                            label = key,
                            description = "plugins/$catKey/${entry.name}",
                            enabled = true
                        )
                    }
                }
            }
        }

        // Also include modular commands installed inside commands/vault/ or Store-installed modules
        if (commandsDir.exists() && commandsDir.isDirectory) {
            val cmdCats = commandsDir.listFiles()?.filter { it.isDirectory }?.sortedBy { it.name.lowercase() } ?: emptyList()
            for (catDir in cmdCats) {
                val files = catDir.listFiles()?.filter { it.isFile && it.extension == "js" } ?: emptyList()
                if (files.isEmpty()) continue
                val catKey = catDir.name
                val bucket = featuresByCategory.getOrPut(catKey) { LinkedHashMap() }
                for (f in files) {
                    val key = f.nameWithoutExtension.lowercase()
                    if (!bucket.containsKey(key)) {
                        bucket[key] = FeatureToggleItem(
                            key = key,
                            label = key,
                            description = "commands/$catKey/${f.name}",
                            enabled = true
                        )
                    }
                }
            }
        }

        return featuresByCategory.entries
            .filter { it.value.isNotEmpty() }
            .sortedBy { it.key.lowercase() }
            .map { (catKey, map) ->
                val items = map.values.sortedBy { it.key }
                FeatureCategory(
                    key = catKey,
                    title = catKey.replaceFirstChar { it.uppercase() },
                    subtitle = "${items.size} module${if (items.size == 1) "" else "s"}",
                    enabled = true,
                    features = items
                )
            }
    }

    fun readProfileDefaultsFromConfigJs(botDir: File): BotProfile {
        val configJs = File(botDir, "config.js")
        if (!configJs.exists()) return BotProfile()
        val text = runCatching { configJs.readText() }.getOrDefault("")
        val botName = Regex("""BOT_NAME.*?\|\|\s*['"]([^'"]+)['"]""").find(text)?.groupValues?.get(1) ?: "Nancy-Bot"
        val owner = Regex("""OWNER_NUMBER.*?\|\|\s*['"]([^'"]+)['"]""").find(text)?.groupValues?.get(1) ?: "923121492602"
        val prefix = Regex("""PREFIX.*?\|\|\s*['"]([^'"]+)['"]""").find(text)?.groupValues?.get(1) ?: "."
        return BotProfile(
            botName = botName,
            prefix = prefix,
            ownerNumber = owner,
            autoRead = false,
            antiDelete = false
        )
    }

    private fun countJsFiles(dir: File): Int {
        if (!dir.exists() || !dir.isDirectory) return 0
        return dir.walkTopDown().count { it.isFile && it.extension == "js" }
    }
}
