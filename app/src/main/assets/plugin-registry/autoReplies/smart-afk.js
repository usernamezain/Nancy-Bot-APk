const afkState = new Map();

module.exports = {
  name: "smart-afk",
  category: "autoReplies",
  commands: ["afk", "back"],
  description: "Lightweight AFK status toggle with instant timestamp tracking.",
  version: "1.0.5",
  async run({ sock, msg, args }) {
    if (msg.body?.toLowerCase().includes("back")) {
      afkState.delete(msg.sender);
      return sock.sendMessage(msg.chatId, { text: "AFK status cleared." }, { quoted: msg.raw });
    }
    const reason = args.join(" ").trim() || "Away";
    afkState.set(msg.sender, { reason, since: Date.now() });
    return sock.sendMessage(msg.chatId, { text: `AFK active: ${reason}` }, { quoted: msg.raw });
  }
};
