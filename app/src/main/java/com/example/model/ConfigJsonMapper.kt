package com.example.model

import org.json.JSONObject

object ConfigJsonMapper {

    fun fromJson(
        json: JSONObject,
        scannedCategories: List<FeatureCategory> = emptyList()
    ): BotConfig {
        val profile = BotProfile(
            botName = json.optString("botName", "Nancy-Bot"),
            prefix = json.optString("prefix", "."),
            ownerNumber = json.optString("ownerNumber", "923121492602"),
            autoRead = json.optBoolean("autoRead", false),
            antiDelete = json.optBoolean("antiDelete", false)
        )

        val vaultObj = json.optJSONObject("vault")
        val vault = if (vaultObj != null) {
            VaultSettings(
                saveViewOnce = vaultObj.optBoolean("saveViewOnce", true),
                saveDeleted = vaultObj.optBoolean("saveDeleted", true),
                saveMedia = vaultObj.optBoolean("saveMedia", true)
            )
        } else {
            VaultSettings()
        }

        val categoriesObj = json.optJSONObject("categories") ?: JSONObject()

        if (scannedCategories.isNotEmpty()) {
            val merged = scannedCategories.map { scanned ->
                val catObj = categoriesObj.optJSONObject(scanned.key)
                if (catObj == null) {
                    scanned
                } else {
                    val catEnabled = catObj.optBoolean("enabled", scanned.enabled)
                    val featuresObj = catObj.optJSONObject("features") ?: JSONObject()
                    val mergedFeatures = scanned.features.map { item ->
                        item.copy(enabled = featuresObj.optBoolean(item.key, item.enabled))
                    }
                    scanned.copy(enabled = catEnabled, features = mergedFeatures)
                }
            }
            return BotConfig(profile = profile, vault = vault, categories = merged)
        }

        val dynamicCats = mutableListOf<FeatureCategory>()
        val catKeys = categoriesObj.keys()
        while (catKeys.hasNext()) {
            val catKey = catKeys.next()
            val catObj = categoriesObj.optJSONObject(catKey) ?: continue
            val enabled = catObj.optBoolean("enabled", true)
            val featuresObj = catObj.optJSONObject("features") ?: JSONObject()
            val items = mutableListOf<FeatureToggleItem>()
            val fKeys = featuresObj.keys()
            while (fKeys.hasNext()) {
                val fKey = fKeys.next()
                items.add(
                    FeatureToggleItem(
                        key = fKey,
                        label = fKey,
                        description = "plugins/$catKey/$fKey",
                        enabled = featuresObj.optBoolean(fKey, true)
                    )
                )
            }
            dynamicCats.add(
                FeatureCategory(
                    key = catKey,
                    title = catKey.replaceFirstChar { it.uppercase() },
                    subtitle = "${items.size} plugin modules",
                    enabled = enabled,
                    features = items.sortedBy { it.key }
                )
            )
        }
        return BotConfig(profile = profile, vault = vault, categories = dynamicCats.sortedBy { it.key })
    }

    fun toJson(config: BotConfig): JSONObject {
        val root = JSONObject().apply {
            put("botName", config.profile.botName)
            put("prefix", config.profile.prefix)
            put("ownerNumber", config.profile.ownerNumber)
            put("autoRead", config.profile.autoRead)
            put("antiDelete", config.profile.antiDelete)
            put(
                "vault",
                JSONObject().apply {
                    put("saveViewOnce", config.vault.saveViewOnce)
                    put("saveDeleted", config.vault.saveDeleted)
                    put("saveMedia", config.vault.saveMedia)
                }
            )
        }

        val categoriesObj = JSONObject()
        for (cat in config.categories) {
            val featuresObj = JSONObject()
            for (feature in cat.features) {
                featuresObj.put(feature.key, feature.enabled)
            }
            val catObj = JSONObject().apply {
                put("enabled", cat.enabled)
                put("features", featuresObj)
            }
            categoriesObj.put(cat.key, catObj)
        }
        root.put("categories", categoriesObj)
        return root
    }
}
