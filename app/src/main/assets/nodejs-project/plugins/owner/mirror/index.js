// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Mirror
//  Mirror/forward messages from one chat to another in real-time.
// ─────────────────────────────────────────────────────────────────────────────

const { setMirror, removeMirror, listMirrors, getMirrorTarget } = require("../../../lib/mirror");

module.exports = {
  name: "mirror",
  aliases: ["forwardchat"],
  category: "owner",
  description: "Mirror all messages from this chat to another chat or JID.",
  ownerOnly: true,
  groupOnly: false,
  privateOnly: false,
  usage: ".mirror on <targetJid> | .mirror off | .mirror list",
  example: ".mirror on 1203631234567890@g.us",

  async execute(sock, msg, args, config) {
    const from = msg.chatId || msg.raw?.key?.remoteJid || msg.key?.remoteJid;
    const raw = msg.raw || msg;
    const action = args[0]?.toLowerCase();

    // ── .mirror on <targetJid> ───────────────────────────────────────────────
    if (action === "on" || action === "start") {
      const targetJid = args[1];
      if (!targetJid) {
        return sock.sendMessage(from, {
          text: [
            "📡 *Mirror Setup*",
            "",
            "Usage: `.mirror on <targetJid>`",
            "",
            "Example:",
            "  `.mirror on 923001234567@s.whatsapp.net`",
            "  `.mirror on 120363123456@g.us` (to a group)",
            "",
            "_Tip: Use `.jid` to find the target chat JID._"
          ].join("\n")
        }, { quoted: raw });
      }

      setMirror(from, targetJid);
      return sock.sendMessage(from, {
        text: [
          "📡 *Mirror Activated!*",
          "",
          `📥 *Source:* \`${from}\``,
          `📤 *Target:* \`${targetJid}\``,
          "",
          "_Every message in this chat will be forwarded to the target._",
          "_Use `.mirror off` to stop._"
        ].join("\n")
      }, { quoted: raw });
    }

    // ── .mirror off ──────────────────────────────────────────────────────────
    if (action === "off" || action === "stop") {
      removeMirror(from);
      return sock.sendMessage(from, {
        text: "✅ *Mirror deactivated.* Messages from this chat will no longer be forwarded."
      }, { quoted: raw });
    }

    // ── .mirror list ─────────────────────────────────────────────────────────
    if (action === "list") {
      const mirrors = listMirrors();
      const entries = Object.entries(mirrors);
      if (!entries.length) {
        return sock.sendMessage(from, {
          text: "📡 *No active mirrors configured.*"
        }, { quoted: raw });
      }
      const lines = ["📡 *Active Mirror Channels:*", ""];
      entries.forEach(([src, tgt], i) => {
        lines.push(`${i + 1}. 📥 \`${src}\`\n   ➡️ 📤 \`${tgt}\``);
      });
      return sock.sendMessage(from, { text: lines.join("\n") }, { quoted: raw });
    }

    // ── Default usage ─────────────────────────────────────────────────────────
    return sock.sendMessage(from, {
      text: [
        "📡 *Mirror Command (Owner Only)*",
        "",
        "• `.mirror on <jid>` — start mirroring this chat",
        "• `.mirror off`       — stop mirroring this chat",
        "• `.mirror list`      — view all active mirrors",
        "",
        "_Use `.jid` in any chat to copy its JID._"
      ].join("\n")
    }, { quoted: raw });
  },

  // ── Background monitor hook for mirroring messages ─────────────────────────
  async monitor(sock, m) {
    if (!m || !m.key) return;
    if (m.key.fromMe) return; // Don't mirror bot's own responses to prevent infinite loops

    const from = m.key.remoteJid;
    if (!from) return;

    const targetJid = getMirrorTarget(from);
    if (!targetJid || targetJid === from) return;

    const isGroup = from.endsWith("@g.us");
    const sender = isGroup ? (m.key.participant || from) : from;
    const senderTag = sender ? `@${sender.split("@")[0]}` : "Unknown";
    const sourceTag = isGroup ? `Group: ${from.split("@")[0]}` : `DM: ${from.split("@")[0]}`;

    const textBody =
      m.message?.conversation ||
      m.message?.extendedTextMessage?.text ||
      m.message?.imageMessage?.caption ||
      m.message?.videoMessage?.caption ||
      (m.message?.imageMessage ? "[📷 Image]" : "") ||
      (m.message?.videoMessage ? "[🎥 Video]" : "") ||
      (m.message?.audioMessage ? "[🎵 Audio / Voice Note]" : "") ||
      (m.message?.documentMessage ? "[📄 Document]" : "") ||
      (m.message?.stickerMessage ? "[🏷️ Sticker]" : "") ||
      "[Media / Content]";

    try {
      await sock.sendMessage(targetJid, {
        text: `📡 *[MIRROR]* _${sourceTag}_\n👤 ${senderTag}:\n\n${textBody}`,
        mentions: [sender]
      });
    } catch (err) {
      // Non-fatal if target chat is unreachable
    }
  }
};
