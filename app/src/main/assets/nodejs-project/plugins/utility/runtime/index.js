// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Runtime
//  Displays the active running uptime duration of the bot.
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  name: "runtime",
  aliases: ["uptime", "run"],
  category: "utility",
  description: "Displays the active running uptime of the bot.",
  usage: ".runtime",
  example: ".runtime",

  ownerOnly: false,
  groupOnly: false,
  privateOnly: false,

  async execute(sock, msg, args, config, db, settings) {
    const { chatId } = msg;

    await sock.sendMessage(chatId, { react: { text: "⏳", key: msg.raw.key } });

    const uptime = process.uptime();
    const h = Math.floor(uptime / 3600);
    const m = Math.floor((uptime % 3600) / 60);
    const s = Math.floor(uptime % 60);

    const uptimeStr = `${h}h ${m}m ${s}s`;

    await sock.sendMessage(chatId, {
      text: `🕒 *Nancy Active Uptime:* \`${uptimeStr}\``
    }, { quoted: msg.raw });

    await sock.sendMessage(chatId, { react: { text: "✅", key: msg.raw.key } });
  }
};
