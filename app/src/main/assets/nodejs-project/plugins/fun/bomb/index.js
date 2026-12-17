// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Fun Plugins
//  bomb (message spammer with safety limits)
// ─────────────────────────────────────────────────────────────────────────────

const activeBombs = new Map();

module.exports = {
  name: "bomb",
  aliases: ["spam", "msgbomb"],
  category: "fun",
  description: "Send a message multiple times (max 20, 1.5s delay).",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    if (args[0]?.toLowerCase() === "stop") {
      if (activeBombs.has(from)) {
        activeBombs.delete(from);
        return sock.sendMessage(from, { text: "💣 *Bomb stopped!*" }, { quoted: raw });
      }
      return sock.sendMessage(from, { text: "❌ No active bomb in this chat." }, { quoted: raw });
    }

    const count = parseInt(args[0]);
    const text = args.slice(1).join(" ");

    if (!count || isNaN(count) || !text) {
      return sock.sendMessage(from, {
        text: [
          "💣 *Message Bomb*",
          "",
          "*Usage:* `.bomb <count> <message>`",
          "*Stop:*  `.bomb stop`",
          "",
          "*Examples:*",
          "  `.bomb 5 Hello!`",
          "  `.bomb 10 🔥`",
          "",
          "⚠️ *Limits:* Max 20 messages, 1.5s delay"
        ].join("\n")
      }, { quoted: raw });
    }

    const MAX = 20;
    const DELAY_MS = 1500;

    if (count > MAX) {
      return sock.sendMessage(from, { text: `⚠️ Max allowed is *${MAX} messages*.` }, { quoted: raw });
    }

    if (activeBombs.has(from)) {
      return sock.sendMessage(from, { text: "⚠️ A bomb is already running. Send `.bomb stop` first." }, { quoted: raw });
    }

    activeBombs.set(from, true);
    await sock.sendMessage(from, { text: `💣 *Bombing ${count}x* — Send \`.bomb stop\` to cancel` }, { quoted: raw });

    for (let i = 1; i <= count; i++) {
      if (!activeBombs.has(from)) break;
      await sock.sendMessage(from, { text: `[${i}/${count}] ${text}` });
      if (i < count) await new Promise(r => setTimeout(r, DELAY_MS));
    }

    if (activeBombs.has(from)) {
      activeBombs.delete(from);
      await sock.sendMessage(from, { text: `✅ *Bomb complete!* Sent ${count} messages.` });
    }
  }
};
