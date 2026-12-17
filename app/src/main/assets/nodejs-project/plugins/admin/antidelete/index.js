const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const masterDb = require("../../../lib/db/master");

module.exports = {
  name: "antidelete",
  aliases: ["ad"],
  category: "admin",
  description: "Configure Anti-Delete log settings.",
  async execute(sock, m, args, config, db, settings) {
    const from = m.chatId;
    const raw = m.raw;

    const ownerJid = config.OWNER_NUMBER.includes("@")
      ? config.OWNER_NUMBER
      : `${config.OWNER_NUMBER}@s.whatsapp.net`;
    const sender = m.sender || raw.key?.participant || from;
    const isBotAdmin = jidNormalizedUser(sender) === jidNormalizedUser(ownerJid);
    const isSessionOwner = raw.key?.fromMe || (sock.user?.id && jidNormalizedUser(sender) === jidNormalizedUser(sock.user.id));

    if (!db && !isBotAdmin) {
      return sock.sendMessage(from, { text: "❌ *Access Denied:* Only the bot owner can configure master anti-delete settings." }, { quoted: raw });
    }
    if (db && !isSessionOwner && !isBotAdmin) {
      return sock.sendMessage(from, { text: "❌ *Access Denied:* Only the session owner can configure anti-delete settings." }, { quoted: raw });
    }

    // Determine settings table
    let SettingModel;
    if (db) {
      SettingModel = db.UserSetting;
    } else {
      SettingModel = masterDb.MasterSetting;
    }

    const match = args[0]?.toLowerCase();

    // Load current values
    let antidelete = "off";
    let antideleteTarget = "";

    try {
      const adSetting = await SettingModel.findByPk("antidelete");
      if (adSetting) antidelete = adSetting.value;

      const targetSetting = await SettingModel.findByPk("antidelete_target");
      if (targetSetting) antideleteTarget = targetSetting.value;
    } catch (e) {
      console.error("Failed to load settings:", e.message);
    }

    if (!match) {
      const statusText = antidelete.toUpperCase();
      const targetText = antideleteTarget || "Default (Sender)";
      return sock.sendMessage(
        from,
        {
          text:
            `🛡️ *乂 ANTIDELETE CONFIGURATION 乂*\n\n` +
            `• *Status:* *${statusText}*\n` +
            `• *Log Target JID:* \`${targetText}\`\n\n` +
            `*Usage:*\n` +
            `• \`.antidelete p\` - Log Private chats only\n` +
            `• \`.antidelete g\` - Log Groups only\n` +
            `• \`.antidelete all\` / \`.antidelete on\` - Log all chats\n` +
            `• \`.antidelete off\` - Disable anti-delete logging\n` +
            `• \`.antidelete target <jid>\` - Send logs to specific JID\n` +
            `• \`.antidelete target reset\` - Reset to default (self JID)`,
        },
        { quoted: raw }
      );
    }

    if (match === "target") {
      const targetJid = args[1]?.trim().toLowerCase();
      if (!targetJid) {
        return sock.sendMessage(from, { text: "❌ Please specify a valid JID (e.g. `923124030056@s.whatsapp.net` or `reset`)." }, { quoted: raw });
      }

      if (targetJid === "reset") {
        await SettingModel.upsert({ key: "antidelete_target", value: "" });
        return sock.sendMessage(from, { text: "✅ *Antidelete target reset to default.*" }, { quoted: raw });
      }

      if (!targetJid.endsWith("@s.whatsapp.net") && !targetJid.endsWith("@g.us")) {
        return sock.sendMessage(from, { text: "❌ Invalid JID format. Must end with `@s.whatsapp.net` or `@g.us`." }, { quoted: raw });
      }

      await SettingModel.upsert({ key: "antidelete_target", value: targetJid });
      return sock.sendMessage(from, { text: `✅ *Antidelete target set to:* \`${targetJid}\`` }, { quoted: raw });
    }

    if (["p", "g", "off", "all", "on"].includes(match)) {
      const dbVal = match === "on" ? "all" : match;
      await SettingModel.upsert({ key: "antidelete", value: dbVal });

      const statusMap = {
        p: "✅ Enabled for *Private* chats only.",
        g: "✅ Enabled for *Groups* only.",
        all: "✅ Enabled for *All* chats.",
        on: "✅ Enabled for *All* chats.",
        off: "❌ Antidelete *Disabled*.",
      };

      return sock.sendMessage(
        from,
        { text: statusMap[match] || `✅ Antidelete updated to: *${dbVal.toUpperCase()}*` },
        { quoted: raw }
      );
    }

    return sock.sendMessage(
      from,
      { text: "❌ Invalid options. Use `p`, `g`, `all`/`on`, `off`, or `target <jid>`." },
      { quoted: raw }
    );
  }
};
