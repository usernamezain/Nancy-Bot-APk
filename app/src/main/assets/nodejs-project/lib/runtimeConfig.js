'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_JSON_PATH = path.join(__dirname, '..', 'config.json');

const CATEGORY_ALIASES = {
  group: ['group', 'groups'],
  groups: ['groups', 'group'],
  utility: ['utility', 'utilities', 'search', 'stalk', 'developer', 'downloader', 'fun'],
  utilities: ['utilities', 'utility'],
  admin: ['admin', 'moderation', 'owner'],
  owner: ['owner', 'moderation', 'admin'],
  moderation: ['moderation', 'admin', 'owner'],
  autoreplies: ['autoReplies', 'autoreplies'],
  vault: ['vault']
};

function getDynamicConfig() {
  try {
    if (fs.existsSync(CONFIG_JSON_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_JSON_PATH, 'utf8'));
      return {
        botName: parsed.botName || 'Nancy-Bot',
        prefix: parsed.prefix || '.',
        ownerNumber: parsed.ownerNumber || '923121492602',
        autoRead: Boolean(parsed.autoRead),
        antiDelete: Boolean(parsed.antiDelete),
        vault: {
          saveViewOnce: parsed.vault?.saveViewOnce !== false,
          saveDeleted: parsed.vault?.saveDeleted !== false,
          saveMedia: parsed.vault?.saveMedia !== false
        },
        categories: parsed.categories || {}
      };
    }
  } catch (_) {}
  return {
    botName: 'Nancy-Bot',
    prefix: '.',
    ownerNumber: '923121492602',
    autoRead: false,
    antiDelete: false,
    vault: {
      saveViewOnce: true,
      saveDeleted: true,
      saveMedia: true
    },
    categories: {}
  };
}

function getVaultSettings() {
  return getDynamicConfig().vault;
}

function resolveCategoryEntries(categories, categoryKey) {
  const normalized = String(categoryKey || '').toLowerCase();
  const candidates = CATEGORY_ALIASES[normalized] || [categoryKey, normalized];
  const matched = [];
  for (const [k, v] of Object.entries(categories || {})) {
    if (k.toLowerCase() === normalized || candidates.some((c) => c.toLowerCase() === k.toLowerCase())) {
      matched.push(v);
    }
  }
  return matched;
}

function isFeatureEnabled(categoryKey, featureKey) {
  const cfg = getDynamicConfig();
  const categories = cfg.categories || {};
  const cats = resolveCategoryEntries(categories, categoryKey);
  if (cats.length === 0) return true;

  for (const cat of cats) {
    if (!cat) continue;
    if (cat.enabled === false) return false;
    const features = cat.features || {};
    if (Object.prototype.hasOwnProperty.call(features, featureKey)) {
      return Boolean(features[featureKey]);
    }
  }
  return true;
}

function isCategoryEnabled(categoryKey) {
  const cfg = getDynamicConfig();
  const cats = resolveCategoryEntries(cfg.categories || {}, categoryKey);
  if (cats.length === 0) return true;
  return cats.every((c) => c.enabled !== false);
}

function isPluginAllowed(plugin) {
  if (!plugin) return true;
  const cfg = getDynamicConfig();
  const categories = cfg.categories || {};
  const catKey = String(plugin.category || '').toLowerCase();
  const pluginKey = String(plugin.name || '').toLowerCase();

  const matchingCats = resolveCategoryEntries(categories, catKey);
  for (const cat of matchingCats) {
    if (!cat) continue;
    if (cat.enabled === false) return false;
    const features = cat.features || {};
    if (Object.prototype.hasOwnProperty.call(features, pluginKey)) {
      return Boolean(features[pluginKey]);
    }
  }

  for (const [, cat] of Object.entries(categories)) {
    const features = cat && cat.features ? cat.features : {};
    if (Object.prototype.hasOwnProperty.call(features, pluginKey)) {
      if (cat.enabled === false) return false;
      return Boolean(features[pluginKey]);
    }
  }
  return true;
}

module.exports = {
  getDynamicConfig,
  getVaultSettings,
  isFeatureEnabled,
  isCategoryEnabled,
  isPluginAllowed
};
