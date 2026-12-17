// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Delete Message (.delete / .del / .unsend)
//  Deletes the bot's replied-to message or someone else's message in a group
//  (requires admin rights to delete others' messages in groups).
// ─────────────────────────────────────────────────────────────────────────────

const { isBotAdmin } = require("../../../lib/groupHelper");

module.exports = {
  name: "delete",
  aliases: ["del", "unsend"],
  category: "media",
  description: "Delete a specific message (reply to it). If in a group, requires admin to delete others' messages.",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const ephem = raw.message?.ephemeralMessage
      ? raw.message.ephemeralMessage.message
      : raw.message;

    const contextInfo =
      ephem?.extendedTextMessage?.contextInfo ||
      ephem?.imageMessage?.contextInfo ||
      ephem?.videoMessage?.contextInfo ||
      ephem?.audioMessage?.contextInfo ||
      ephem?.documentMessage?.contextInfo ||
      ephem?.stickerMessage?.contextInfo;

    if (!contextInfo?.stanzaId) {
      return sock.sendMessage(from, {
        text: "❌ *Reply to a message* to delete it.\n\n*Usage:* Reply to any message with `.delete`"
      }, { quoted: raw });
    }

    const isGroup = from && from.endsWith("@g.us");
    const isQuotedFromSomeoneElse = !!contextInfo.participant;

    if (isGroup && isQuotedFromSomeoneElse) {
      try {
        const groupMetadata = await sock.groupMetadata(from);
        if (!isBotAdmin(sock, groupMetadata)) {
          return sock.sendMessage(from, {
            text: "❌ *Admin Required:* I need to be a group admin to delete other members' messages."
          }, { quoted: raw });
        }
      } catch (err) {
        console.warn("[delete] Group metadata check warning:", err.message);
      }
    }

    try {
      await sock.sendMessage(from, { react: { text: "🗑️", key: raw.key } }).catch(() => {});

      // Build the key to delete
      const msgKey = {
        remoteJid: from,
        id: contextInfo.stanzaId,
        fromMe: !contextInfo.participant,
        participant: contextInfo.participant || undefined
      };

      await sock.sendMessage(from, {
        delete: msgKey
      });

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } }).catch(() => {});

    } catch (err) {
      console.error("[delete] Error:", err.message);
      await sock.sendMessage(from, {
        text: "❌ Failed to delete the message. I may not have permission, or the message is too old."
      }, { quoted: raw });
    }
  }
};
