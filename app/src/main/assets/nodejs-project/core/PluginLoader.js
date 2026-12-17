// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Plugin Loader
//  Recursively scans plugins/ and modular commands/<category>/ modules.
//  Supports both Nancy-Bot execute(...) and future-proof run({ sock, msg, config, vault }).
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const vaultBridge = require("../lib/vaultBridge");

const plugins = new Map();
const pluginsDir = path.join(__dirname, "../plugins");
const commandsDir = path.join(__dirname, "../commands");

function normalizeLoadedModule(pluginExport) {
  if (!pluginExport || !pluginExport.name) return null;

  // Already compatible with Nancy-Bot execute(...)
  if (typeof pluginExport.execute === "function") {
    return pluginExport;
  }

  // Future-proof modular contract:
  // { name, category, commands, description, version, run: async ({ sock, msg, config, vault }) => {} }
  if (typeof pluginExport.run === "function") {
    return {
      ...pluginExport,
      aliases: Array.isArray(pluginExport.aliases)
        ? pluginExport.aliases
        : Array.isArray(pluginExport.commands)
        ? pluginExport.commands
        : [],
      async execute(sock, msg, args, config, db, settings) {
        return pluginExport.run({
          sock,
          msg,
          args,
          config,
          db,
          settings,
          vault: vaultBridge
        });
      }
    };
  }

  return null;
}

function registerPluginInstance(rawExport, sourcePath) {
  const pluginsArray = Array.isArray(rawExport) ? rawExport : [rawExport];
  let loadedCount = 0;

  for (const item of pluginsArray) {
    const plugin = normalizeLoadedModule(item);
    if (!plugin) continue;

    plugin.__sourcePath = sourcePath;
    const primaryKey = String(plugin.name).toLowerCase();
    plugins.set(primaryKey, plugin);
    loadedCount++;

    const aliasList = []
      .concat(Array.isArray(plugin.aliases) ? plugin.aliases : [])
      .concat(Array.isArray(plugin.commands) ? plugin.commands : []);

    for (const alias of aliasList) {
      if (typeof alias === "string" && alias.trim()) {
        plugins.set(alias.trim().toLowerCase(), plugin);
      }
    }
    console.log(`[PLUGINS] Loaded plugin: ${plugin.name} (${plugin.category || "utility"})`);
  }
  return loadedCount;
}

/**
 * Recursively load all plugin files under the target directory
 * @param {string} dir
 */
async function loadPluginsFromDir(dir) {
  if (!fs.existsSync(dir)) return;
  const files = await fs.readdir(dir);

  for (const file of files) {
    const fullPath = path.join(dir, file);
    const stat = await fs.stat(fullPath);

    if (stat.isDirectory()) {
      await loadPluginsFromDir(fullPath);
    } else if (file.endsWith(".js") && !file.startsWith("_")) {
      try {
        delete require.cache[require.resolve(fullPath)];
        const pluginExport = require(fullPath);
        registerPluginInstance(pluginExport, fullPath);
      } catch (err) {
        console.error(`[PLUGINS] Failed to load plugin at ${fullPath}:`, err.message);
      }
    }
  }
}

async function reloadPluginFile(fullPath) {
  if (!fs.existsSync(fullPath)) return 0;
  delete require.cache[require.resolve(fullPath)];
  const pluginExport = require(fullPath);
  return registerPluginInstance(pluginExport, fullPath);
}

function unloadPlugin(pluginName) {
  const target = String(pluginName || "").toLowerCase();
  for (const [k, v] of plugins.entries()) {
    if (String(v.name || "").toLowerCase() === target || k === target) {
      plugins.delete(k);
    }
  }
}

function listLoadedPlugins() {
  const seen = new Set();
  const out = [];
  for (const p of plugins.values()) {
    const key = `${p.category || "utility"}:${p.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: p.name,
      category: p.category || "utility",
      version: p.version || "1.0.0",
      description: p.description || "",
      commands: Array.isArray(p.commands) ? p.commands : p.aliases || []
    });
  }
  return out;
}

/**
 * Initialize and load all plugins (legacy plugins/ + modular commands/)
 */
async function loadAllPlugins() {
  plugins.clear();
  await fs.ensureDir(pluginsDir);
  await fs.ensureDir(commandsDir);
  await loadPluginsFromDir(pluginsDir);
  await loadPluginsFromDir(commandsDir);
  console.log(`[PLUGINS] Plugin loading complete. Total active commands/aliases: ${plugins.size}`);
}

module.exports = {
  plugins,
  loadAllPlugins,
  reloadPluginFile,
  unloadPlugin,
  listLoadedPlugins
};
