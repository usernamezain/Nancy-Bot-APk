// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Menu (Updated with all new plugins)
//  Dynamically reads all loaded plugins from PluginLoader and categorizes them.
// ─────────────────────────────────────────────────────────────────────────────

const { plugins } = require("../../../core/PluginLoader");

module.exports = {
  name: "menu",
  aliases: ["commands", "cmds"],
  category: "utility",
  description: "Show categorized list of all active plugin commands.",

  async execute(sock, msg, args, config) {
    const { chatId } = msg;
    const prefix = msg.prefix || config.PREFIX || ".";
    const isBotAdmin = !!msg.isBotAdmin;

    await sock.sendMessage(chatId, { react: { text: "⏳", key: msg.raw.key } });

    // Collect unique plugins by name (skip aliases)
    const seen = new Set();
    const categories = {};

    for (const [key, plugin] of plugins.entries()) {
      if (plugin.name !== key) continue; // skip alias entries
      if (seen.has(plugin.name)) continue;

      // Filter out owner-only commands from the menu if caller is not bot super-admin
      if (plugin.ownerOnly && !isBotAdmin) continue;
      if (plugin.category === "owner" && !isBotAdmin) continue;

      seen.add(plugin.name);

      const cat = plugin.category || "misc";
      if (!categories[cat]) categories[cat] = [];
      categories[cat].push(plugin.name);
    }

    const catEmojis = {
      utility: "🔧",
      downloader: "📥",
      media: "🎞️",
      developer: "💻",
      search: "🔍",
      group: "👥",
      fun: "🎉",
      owner: "👑",
      ai: "🤖",
      misc: "📦"
    };

    let text = `*乂 NANCY BOT MENU 乂*\n`;
    text += `_Powered by ${config.POWERED_BY || "Mughal Dev"}_\n\n`;
    text += `📌 *Prefix:* \`${prefix}\`\n\n`;

    const sortedCats = Object.keys(categories).sort();

    for (const cat of sortedCats) {
      const emoji = catEmojis[cat] || "📦";
      const cmds = categories[cat].sort();
      text += `${emoji} *${cat.toUpperCase()}*\n`;
      text += cmds.map(c => `  › \`${prefix}${c}\``).join("\n");
      text += "\n\n";
    }

    const total = seen.size;
    text += `📊 *Total Commands:* ${total}\n`;
    text += `\n_Use \`${prefix}help\` for general info._`;

    await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
    await sock.sendMessage(chatId, { react: { text: "✅", key: msg.raw.key } });
  }
};
