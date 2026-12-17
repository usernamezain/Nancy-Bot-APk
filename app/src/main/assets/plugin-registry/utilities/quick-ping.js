module.exports = {
  name: "quick-ping",
  category: "utilities",
  commands: ["qping", "uptime"],
  description: "Reports event-loop latency, RSS memory, and Nancy-Bot uptime in tabular text.",
  version: "1.1.0",
  async run({ sock, msg, config }) {
    const start = Date.now();
    const sent = await sock.sendMessage(msg.chatId, { text: "Probing runtime..." }, { quoted: msg.raw });
    const ms = Date.now() - start;
    const rssMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
    const up = Math.floor(process.uptime());
    return sock.sendMessage(msg.chatId, {
      text: `${config.BOT_NAME} • ${ms}ms • RSS ${rssMb} MB • Uptime ${up}s`,
      edit: sent?.key
    });
  }
};
