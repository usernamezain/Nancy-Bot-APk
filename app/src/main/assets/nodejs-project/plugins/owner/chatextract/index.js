// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Chat Extract
//  Extract and export chat conversation history as structured JSON document with analytics.
// ─────────────────────────────────────────────────────────────────────────────

const { getMessages, clearLog, getStats, appendMessage } = require("../../../lib/chatlog");

module.exports = {
  name: "chatextract",
  aliases: ["chatdump", "chatlog", "dumplog"],
  category: "owner",
  description: "Extract chat history as a JSON document file with message statistics.",
  ownerOnly: true,
  groupOnly: false,
  privateOnly: false,
  usage: ".chatextract [limit] | .chatextract stats | .chatextract clear",
  example: ".chatextract 100",

  async execute(sock, msg, args, config) {
    const from = msg.chatId || msg.raw?.key?.remoteJid || msg.key?.remoteJid;
    const raw = msg.raw || msg;
    const action = args[0]?.toLowerCase();

    // ── .chatextract stats ────────────────────────────────────────────────────
    if (action === "stats") {
      const stats = getStats(from);
      if (!stats) {
        return sock.sendMessage(from, {
          text: "📊 *No chat data captured yet.*\n\n_Messages are logged while Nancy is active. Send some messages and try again._"
        }, { quoted: raw });
      }

      const lines = [
        "📊 *Nancy Chat Activity Statistics*",
        "",
        `💬 *Total Messages Logged:* ${stats.total}`,
        `📅 *First Recorded:* ${new Date(stats.oldest).toLocaleString()}`,
        `🕐 *Latest Activity:* ${new Date(stats.newest).toLocaleString()}`,
        "",
        "🏆 *Top Active Participants:*"
      ];

      stats.topSenders.forEach((s, i) => {
        lines.push(`  ${i + 1}. \`@${s.name}\` — ${s.count} messages`);
      });

      return sock.sendMessage(from, {
        text: lines.join("\n"),
        mentions: stats.topSenders.map(s => `${s.name}@s.whatsapp.net`).filter(j => j.match(/^\d+@/))
      }, { quoted: raw });
    }

    // ── .chatextract clear ────────────────────────────────────────────────────
    if (action === "clear") {
      clearLog(from);
      return sock.sendMessage(from, {
        text: "🗑️ *Chat history buffer cleared successfully!* Starting fresh recording."
      }, { quoted: raw });
    }

    // ── .chatextract [limit] ──────────────────────────────────────────────────
    const limit = action && !isNaN(parseInt(action, 10)) ? parseInt(action, 10) : null;

    await sock.sendMessage(from, { react: { text: "⏳", key: raw.key } });

    const messages = getMessages(from, limit);
    if (!messages.length) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      return sock.sendMessage(from, {
        text: [
          "❌ *No messages captured in this chat yet.*",
          "",
          "_Nancy records messages in the background while online._",
          "_Send a few messages, then try again!_",
          "",
          "• `.chatextract 50` — export latest 50 messages",
          "• `.chatextract stats` — view chat analytics",
          "• `.chatextract clear` — reset chat buffer"
        ].join("\n")
      }, { quoted: raw });
    }

    const isGroup = from.endsWith("@g.us");
    const exportData = {
      exportMetadata: {
        chatId: from,
        chatType: isGroup ? "group" : "private",
        exportedAt: new Date().toISOString(),
        exportedBy: "NANCY BOT",
        totalExported: messages.length,
        limitApplied: limit || "all"
      },
      messages: messages.map((m, idx) => ({
        index: idx + 1,
        id: m.id,
        timestamp: m.timestamp,
        date: m.date,
        time: m.time,
        sender: m.sender,
        senderNumber: m.senderNumber,
        text: m.text,
        type: m.type,
        isFromMe: m.isFromMe
      }))
    };

    const jsonStr = JSON.stringify(exportData, null, 2);
    const jsonBuffer = Buffer.from(jsonStr, "utf8");

    const chatLabel = isGroup
      ? `group_${from.split("@")[0]}`
      : `chat_${from.split("@")[0]}`;
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `Nancy_${chatLabel}_${timestamp}.json`;

    await sock.sendMessage(from, {
      document: jsonBuffer,
      fileName,
      mimetype: "application/json",
      caption: [
        "📤 *Chat History Export Complete!*",
        "",
        `📋 *Chat:* \`${from}\``,
        `💬 *Messages Dumped:* ${messages.length}`,
        `📦 *File Size:* ${(jsonBuffer.length / 1024).toFixed(1)} KB`,
        "",
        `— _Powered by ${config.POWERED_BY || "Mughal Dev"}_`
      ].join("\n")
    }, { quoted: raw });

    await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
  },

  // ── Background logger monitor hook ─────────────────────────────────────────
  async monitor(sock, m) {
    if (!m || !m.key) return;
    const from = m.key.remoteJid;
    if (!from) return;

    const isGroup = from.endsWith("@g.us");
    const sender = isGroup ? (m.key.participant || from) : from;
    const senderNumber = sender.split("@")[0];

    const body =
      m.message?.conversation ||
      m.message?.extendedTextMessage?.text ||
      m.message?.imageMessage?.caption ||
      m.message?.videoMessage?.caption ||
      "";

    let type = "text";
    if (m.message?.imageMessage) type = "image";
    else if (m.message?.videoMessage) type = "video";
    else if (m.message?.audioMessage) type = "audio";
    else if (m.message?.documentMessage) type = "document";
    else if (m.message?.stickerMessage) type = "sticker";

    const entry = {
      id: m.key.id,
      timestamp: Date.now(),
      date: new Date().toLocaleDateString(),
      time: new Date().toLocaleTimeString(),
      sender,
      senderNumber,
      text: body || `[${type}]`,
      type,
      isFromMe: !!m.key.fromMe
    };

    appendMessage(from, entry);
  }
};
