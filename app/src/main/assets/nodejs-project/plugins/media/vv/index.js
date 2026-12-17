// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — ViewOnce Revealer (.vv)
//  Replies to a viewOnce message and re-sends the media as a normal message.
// ─────────────────────────────────────────────────────────────────────────────

const { downloadContentFromMessage } = require("@whiskeysockets/baileys");

module.exports = {
  name: "vv",
  aliases: ["viewonce", "reveal"],
  category: "media",
  description: "Reveal a view-once image or video sent by someone.",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    // Get the quoted message from raw
    const ephem = raw.message?.ephemeralMessage
      ? raw.message.ephemeralMessage.message
      : raw.message;

    const contextInfo =
      ephem?.extendedTextMessage?.contextInfo ||
      ephem?.imageMessage?.contextInfo ||
      ephem?.videoMessage?.contextInfo;

    const quotedMsg = contextInfo?.quotedMessage;

    if (!quotedMsg) {
      return sock.sendMessage(from, {
        text: "❌ *Reply to a view-once image or video* to reveal it.\n\n*Usage:* Reply to a 👁 view-once message with `.vv`"
      }, { quoted: raw });
    }

    // Detect the viewOnce wrapper
    const voMsg =
      quotedMsg.viewOnceMessageV2?.message ||
      quotedMsg.viewOnceMessage?.message ||
      quotedMsg;

    const mediaType = voMsg.imageMessage
      ? "image"
      : voMsg.videoMessage
      ? "video"
      : null;

    if (!mediaType) {
      return sock.sendMessage(from, {
        text: "❌ The replied message does not contain a view-once image or video."
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, {
      text: "👁 *Revealing view-once media...*"
    }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "👁", key: raw.key } });

      const mediaContent = voMsg.imageMessage || voMsg.videoMessage;
      const stream = await downloadContentFromMessage(mediaContent, mediaType);
      let buffer = Buffer.from([]);
      for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
      }

      const caption = `👁 *View-Once Revealed*\n\n_Revealed via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, {
        text: "✅ *Media revealed!*", edit: loadingMsg.key
      });

      await sock.sendMessage(from, {
        [mediaType]: buffer,
        caption
      }, { quoted: raw });

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });

    } catch (err) {
      console.error("[vv] Error:", err.message);
      await sock.sendMessage(from, {
        text: "❌ Failed to reveal media. It may have expired.", edit: loadingMsg.key
      });
    }
  }
};
