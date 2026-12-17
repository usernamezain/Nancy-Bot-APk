// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Help (Enhanced Version)
//  Provides dynamic command lookups and premium system statistics.
// ─────────────────────────────────────────────────────────────────────────────

const { plugins } = require("../../../core/PluginLoader");

module.exports = {
  name: "help",
  aliases: ["h"],
  category: "utility",
  description: "Displays general help guide or detailed information about a specific command.",
  usage: ".help [command_name]",
  example: ".help tiktok",

  ownerOnly: false,
  groupOnly: false,
  privateOnly: false,

  async execute(sock, msg, args, config, db, settings) {
    const { chatId } = msg;
    const prefix = msg.prefix || config.PREFIX || ".";
    const isBotAdmin = !!msg.isBotAdmin;

    await sock.sendMessage(chatId, { react: { text: "⏳", key: msg.raw.key } });

    // Dynamic single command help lookup
    const query = args[0]?.toLowerCase();
    if (query) {
      const plugin = plugins.get(query);
      if (plugin && (!plugin.ownerOnly || isBotAdmin) && (plugin.category !== "owner" || isBotAdmin)) {
        let helpText = `*乂 COMMAND DETAILS: ${plugin.name.toUpperCase()} 乂*\n\n`;
        helpText += `📝 *Description:* ${plugin.description || "No description provided."}\n`;
        helpText += `📁 *Category:* ${plugin.category || "General"}\n`;
        if (plugin.aliases && plugin.aliases.length > 0) {
          helpText += `📎 *Aliases:* ${plugin.aliases.map(a => `\`${prefix}${a}\``).join(", ")}\n`;
        }
        helpText += `⌨️ *Usage:* \`${plugin.usage || `${prefix}${plugin.name}`}\`\n`;
        if (plugin.example) {
          helpText += `💡 *Example:* \`${plugin.example}\`\n`;
        }
        
        helpText += `\n🔒 *Requirements:*\n`;
        helpText += `• Owner Only: ${plugin.ownerOnly ? "Yes" : "No"}\n`;
        helpText += `• Group Only: ${plugin.groupOnly ? "Yes" : "No"}\n`;
        helpText += `• Private Only: ${plugin.privateOnly ? "Yes" : "No"}\n\n`;
        helpText += `_Powered by ${config.POWERED_BY || "Mughal Dev"}_`;

        await sock.sendMessage(chatId, { text: helpText }, { quoted: msg.raw });
        return await sock.sendMessage(chatId, { react: { text: "✅", key: msg.raw.key } });
      } else {
        await sock.sendMessage(chatId, { text: `❌ *Command not found:* There is no active command or alias named \`${query}\`.` }, { quoted: msg.raw });
        return await sock.sendMessage(chatId, { react: { text: "❌", key: msg.raw.key } });
      }
    }

    // Default general help menu
    const helpMsg = 
      `🤍 *NANCY BOT WHATSAPP PLATFORM*\n\n` +
      `Nancy is a premium multi-user WhatsApp bot. Run your private automation workspace directly from your phone.\n\n` +
      `💡 *General Utility:*\n` +
      `• *${prefix}menu* — Displays the categorized list of all active plugins.\n` +
      `• *${prefix}help* — Show this usage guide.\n` +
      `• *${prefix}help <command>* — View detailed guide for any command.\n` +
      `• *${prefix}ping* — Measure connection latency.\n` +
      `• *${prefix}runtime* — Display bot uptime.\n\n` +
      `🔑 *Session Control (Send to main Bot Number):*\n` +
      `• *${prefix}register* — Submit registration request.\n` +
      `• *${prefix}pair <phone>* — Start phone pairing (e.g. \`${prefix}pair 923124030056\`).\n\n` +
      `— _Nancy Bot Platform | Powered by Mughal Dev_`;

    await sock.sendMessage(chatId, { text: helpMsg }, { quoted: msg.raw });
    await sock.sendMessage(chatId, { react: { text: "✅", key: msg.raw.key } });
  }
};
