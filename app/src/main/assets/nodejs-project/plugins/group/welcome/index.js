// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Group Welcome & Goodbye Plugin
//  .welcome [on|off|set|test|reset]
//  .goodbye [on|off|set|test|reset]
// ─────────────────────────────────────────────────────────────────────────────

const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const { loadGreetings, saveGreetings, DEFAULT_WELCOME, DEFAULT_GOODBYE } = require("../../../lib/welcomeHelper");

// Helper to check admin permissions
async function checkAdmin(sock, m, config) {
  const { checkGroupPerms } = require("../../../lib/groupHelper");
  return await checkGroupPerms(sock, m, config);
}

module.exports = [
  // 1. Welcome Command
  {
    name: "welcome",
    aliases: ["greet"],
    category: "group",
    groupOnly: true,
    description: "Configure automatic welcome messages for new members joining the group.",
    usage: ".welcome on | .welcome off | .welcome set <message> | .welcome test",
    example: ".welcome set Welcome @user to {group}! Enjoy your stay.",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const perms = await checkAdmin(sock, m, config);
      if (!perms.isAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can configure welcome messages." }, { quoted: raw });
      }

      const allGreetings = await loadGreetings();
      if (!allGreetings[from]) allGreetings[from] = {};
      if (!allGreetings[from].welcome) allGreetings[from].welcome = { enabled: false, message: DEFAULT_WELCOME };

      const subCommand = (args[0] || "").toLowerCase();

      if (!subCommand) {
        const isEnabled = allGreetings[from].welcome.enabled;
        const currentMsg = allGreetings[from].welcome.message || DEFAULT_WELCOME;
        return sock.sendMessage(from, {
          text: `👋 *Group Welcome Settings*\n\n` +
                `• *Status:* ${isEnabled ? "🟢 Enabled" : "🔴 Disabled"}\n` +
                `• *Current Message:*\n${currentMsg}\n\n` +
                `*Commands:*\n` +
                `• \`.welcome on\` — Enable welcome messages\n` +
                `• \`.welcome off\` — Disable welcome messages\n` +
                `• \`.welcome set <text>\` — Customize welcome message\n` +
                `• \`.welcome test\` — Preview the message\n` +
                `• \`.welcome reset\` — Reset to default\n\n` +
                `*Placeholders available:*\n` +
                `\`@user\` = Mentions the new user\n` +
                `\`{group}\` = Group name\n` +
                `\`{desc}\` = Group description\n` +
                `\`{count}\` = Total member count\n` +
                `\`{date}\` = Current date`
        }, { quoted: raw });
      }

      if (subCommand === "on" || subCommand === "enable") {
        allGreetings[from].welcome.enabled = true;
        await saveGreetings(allGreetings);
        return sock.sendMessage(from, { text: "✅ *Welcome messages enabled for this group!*" }, { quoted: raw });
      }

      if (subCommand === "off" || subCommand === "disable") {
        allGreetings[from].welcome.enabled = false;
        await saveGreetings(allGreetings);
        return sock.sendMessage(from, { text: "🔴 *Welcome messages disabled for this group.*" }, { quoted: raw });
      }

      if (subCommand === "reset") {
        allGreetings[from].welcome.message = DEFAULT_WELCOME;
        await saveGreetings(allGreetings);
        return sock.sendMessage(from, { text: "🔄 *Welcome message reset to default.*" }, { quoted: raw });
      }

      if (subCommand === "test") {
        const groupName = perms.groupMetadata.subject || "Group";
        const groupDesc = perms.groupMetadata.desc?.toString() || "No description.";
        const memberCount = perms.groupMetadata.participants.length;
        const preview = allGreetings[from].welcome.message
          .replace(/@user/g, `@${perms.senderJid.split("@")[0]}`)
          .replace(/\{user\}/g, `@${perms.senderJid.split("@")[0]}`)
          .replace(/\{group\}/g, groupName)
          .replace(/\{desc\}/g, groupDesc)
          .replace(/\{count\}/g, memberCount.toString())
          .replace(/\{date\}/g, new Date().toLocaleDateString());

        return sock.sendMessage(from, {
          text: `[Preview Test]\n\n${preview}`,
          mentions: [perms.senderJid]
        }, { quoted: raw });
      }

      if (subCommand === "set") {
        const newMsg = args.slice(1).join(" ").trim();
        if (!newMsg) {
          return sock.sendMessage(from, { text: "❌ Please provide the welcome message text.\n*Example:* `.welcome set Welcome @user to {group}!`" }, { quoted: raw });
        }
        allGreetings[from].welcome.message = newMsg;
        allGreetings[from].welcome.enabled = true;
        await saveGreetings(allGreetings);
        return sock.sendMessage(from, {
          text: `✅ *Welcome message updated and enabled!*\n\n• *New Message:*\n${newMsg}`
        }, { quoted: raw });
      }

      return sock.sendMessage(from, { text: "❌ Invalid option. Use `.welcome on`, `.welcome off`, `.welcome set <message>`, or `.welcome test`." }, { quoted: raw });
    }
  },

  // 2. Goodbye Command
  {
    name: "goodbye",
    aliases: ["farewell", "bye"],
    category: "group",
    groupOnly: true,
    description: "Configure automatic farewell messages when members leave or are removed from the group.",
    usage: ".goodbye on | .goodbye off | .goodbye set <message> | .goodbye test",
    example: ".goodbye set Goodbye @user, we will miss you!",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const perms = await checkAdmin(sock, m, config);
      if (!perms.isAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can configure goodbye messages." }, { quoted: raw });
      }

      const allGreetings = await loadGreetings();
      if (!allGreetings[from]) allGreetings[from] = {};
      if (!allGreetings[from].goodbye) allGreetings[from].goodbye = { enabled: false, message: DEFAULT_GOODBYE };

      const subCommand = (args[0] || "").toLowerCase();

      if (!subCommand) {
        const isEnabled = allGreetings[from].goodbye.enabled;
        const currentMsg = allGreetings[from].goodbye.message || DEFAULT_GOODBYE;
        return sock.sendMessage(from, {
          text: `👋 *Group Goodbye Settings*\n\n` +
                `• *Status:* ${isEnabled ? "🟢 Enabled" : "🔴 Disabled"}\n` +
                `• *Current Message:*\n${currentMsg}\n\n` +
                `*Commands:*\n` +
                `• \`.goodbye on\` — Enable goodbye messages\n` +
                `• \`.goodbye off\` — Disable goodbye messages\n` +
                `• \`.goodbye set <text>\` — Customize goodbye message\n` +
                `• \`.goodbye test\` — Preview the message\n` +
                `• \`.goodbye reset\` — Reset to default`
        }, { quoted: raw });
      }

      if (subCommand === "on" || subCommand === "enable") {
        allGreetings[from].goodbye.enabled = true;
        await saveGreetings(allGreetings);
        return sock.sendMessage(from, { text: "✅ *Goodbye messages enabled for this group!*" }, { quoted: raw });
      }

      if (subCommand === "off" || subCommand === "disable") {
        allGreetings[from].goodbye.enabled = false;
        await saveGreetings(allGreetings);
        return sock.sendMessage(from, { text: "🔴 *Goodbye messages disabled for this group.*" }, { quoted: raw });
      }

      if (subCommand === "reset") {
        allGreetings[from].goodbye.message = DEFAULT_GOODBYE;
        await saveGreetings(allGreetings);
        return sock.sendMessage(from, { text: "🔄 *Goodbye message reset to default.*" }, { quoted: raw });
      }

      if (subCommand === "test") {
        const groupName = perms.groupMetadata.subject || "Group";
        const groupDesc = perms.groupMetadata.desc?.toString() || "No description.";
        const memberCount = perms.groupMetadata.participants.length;
        const preview = allGreetings[from].goodbye.message
          .replace(/@user/g, `@${perms.senderJid.split("@")[0]}`)
          .replace(/\{user\}/g, `@${perms.senderJid.split("@")[0]}`)
          .replace(/\{group\}/g, groupName)
          .replace(/\{desc\}/g, groupDesc)
          .replace(/\{count\}/g, memberCount.toString())
          .replace(/\{date\}/g, new Date().toLocaleDateString());

        return sock.sendMessage(from, {
          text: `[Preview Test]\n\n${preview}`,
          mentions: [perms.senderJid]
        }, { quoted: raw });
      }

      if (subCommand === "set") {
        const newMsg = args.slice(1).join(" ").trim();
        if (!newMsg) {
          return sock.sendMessage(from, { text: "❌ Please provide the goodbye message text.\n*Example:* `.goodbye set Goodbye @user from {group}!`" }, { quoted: raw });
        }
        allGreetings[from].goodbye.message = newMsg;
        allGreetings[from].goodbye.enabled = true;
        await saveGreetings(allGreetings);
        return sock.sendMessage(from, {
          text: `✅ *Goodbye message updated and enabled!*\n\n• *New Message:*\n${newMsg}`
        }, { quoted: raw });
      }

      return sock.sendMessage(from, { text: "❌ Invalid option. Use `.goodbye on`, `.goodbye off`, `.goodbye set <message>`, or `.goodbye test`." }, { quoted: raw });
    }
  }
];
