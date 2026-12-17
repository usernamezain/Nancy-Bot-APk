// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Group Anti-Link Toggle (.antilink)
//  Toggles automatic deletion and warnings for promotional links
//  (WhatsApp Groups/Channels & Telegram Links) in group chats.
//  Group Admin or Owner only.
//  Commands: .antilink, .antilinktoggle
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");

const antilinkPath = path.join(process.cwd(), "data", "antilink.json");

module.exports = {
  name: "antilink",
  aliases: ["antilinktoggle"],
  category: "group",
  description: "Toggle automatic deletion and warnings for WhatsApp & Telegram promotional links in this group. Admin only.",
  usage: ".antilink [on|off]",
  example: ".antilink on",
  groupOnly: true,

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const sender = m.sender || m.raw?.key?.participant || from;

    const ownerJid = config.OWNER_NUMBER.includes("@")
      ? config.OWNER_NUMBER
      : `${config.OWNER_NUMBER}@s.whatsapp.net`;
    const isOwner = sender === ownerJid || raw.key.fromMe;

    // 1. Fetch group metadata and check admin permissions
    let perms;
    try {
      const { checkGroupPerms } = require("../../lib/groupHelper");
      perms = await checkGroupPerms(sock, m, config);
    } catch {
      return sock.sendMessage(from, { text: "❌ Failed to fetch group metadata. Make sure the bot is in the group." }, { quoted: raw });
    }

    if (!perms.isAdmin) {
      return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can toggle the Anti-Link system." }, { quoted: raw });
    }

    await fs.ensureDir(path.dirname(antilinkPath));
    let enabledGroups = [];
    if (fs.existsSync(antilinkPath)) {
      try {
        enabledGroups = await fs.readJson(antilinkPath);
      } catch {
        enabledGroups = [];
      }
    }

    if (args.length === 0) {
      const isEnabled = enabledGroups.includes(from);
      return sock.sendMessage(from, {
        text: `🛡️ *Group Anti-Link System*\n\n` +
              `• *Status:* ${isEnabled ? "🟢 Enabled" : "🔴 Disabled"}\n` +
              `• *Protected:* WhatsApp Groups/Channels & Telegram Links\n` +
              `• *Allowed:* YouTube, GitHub, & general links\n\n` +
              `*Usage:* \`${config.PREFIX}antilink [on|off]\` to toggle.`
      }, { quoted: raw });
    }

    const mode = args[0].toLowerCase();
    if (mode === "on" || mode === "enable") {
      if (enabledGroups.includes(from)) {
        return sock.sendMessage(from, { text: "🛡️ Anti-Link is already *enabled* in this group." }, { quoted: raw });
      }
      enabledGroups.push(from);
      await fs.writeJson(antilinkPath, enabledGroups);
      return sock.sendMessage(from, { 
        text: `🛡️ *Anti-Link Enabled!* Promotional links (WhatsApp & Telegram groups/channels) sent by non-admins will be deleted, admins alerted, and users warned (max 3 warnings before auto-kick).\n\n_Note: Non-promotional links like YouTube and GitHub are allowed._` 
      }, { quoted: raw });
    } else if (mode === "off" || mode === "disable") {
      if (!enabledGroups.includes(from)) {
        return sock.sendMessage(from, { text: "🛡️ Anti-Link is already *disabled* in this group." }, { quoted: raw });
      }
      enabledGroups = enabledGroups.filter(id => id !== from);
      await fs.writeJson(antilinkPath, enabledGroups);
      return sock.sendMessage(from, { text: "🛡️ *Anti-Link Disabled!* All links are now allowed in this group." }, { quoted: raw });
    } else {
      return sock.sendMessage(from, { text: `⚠️ Invalid option. Use: \`.antilink on\` or \`.antilink off\`.` }, { quoted: raw });
    }
  }
};
