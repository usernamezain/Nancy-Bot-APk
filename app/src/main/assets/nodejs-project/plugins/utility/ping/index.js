// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Ping
//  Measures response latency of the current WhatsApp session.
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  name: "ping",
  aliases: ["p"],
  category: "utility",
  description: "Measures the bot's response latency.",
  usage: ".ping",
  example: ".ping",

  ownerOnly: false,
  groupOnly: false,
  privateOnly: false,

  async execute(sock, msg, args, config, db, settings) {
    const { chatId } = msg;

    // React with timing indicator
    await sock.sendMessage(chatId, { react: { text: "⏳", key: msg.raw.key } });

    const start = Date.now();
    const pingMsg = await sock.sendMessage(chatId, { text: "⚡ Pinging Nancy..." }, { quoted: msg.raw });
    const latency = Date.now() - start;

    await sock.sendMessage(chatId, {
      text: `🚀 *Pong! Latency:* \`${latency}ms\``
    }, { quoted: pingMsg || msg.raw });

    // React with checkmark
    await sock.sendMessage(chatId, { react: { text: "✅", key: msg.raw.key } });
  }
};
