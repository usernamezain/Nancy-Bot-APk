module.exports = {
  name: "purge-links",
  category: "moderation",
  commands: ["purgelink", "strictmode"],
  description: "Modular link deletion & moderation helper syncing group invite protection.",
  version: "1.0.4",
  groupOnly: true,
  async run({ sock, msg }) {
    if (!msg.quoted?.stanzaId) {
      return sock.sendMessage(msg.chatId, { text: "Reply to a message containing unwanted links with `.purgelink`." }, { quoted: msg.raw });
    }
    await sock.sendMessage(msg.chatId, {
      delete: {
        remoteJid: msg.chatId,
        fromMe: false,
        id: msg.quoted.stanzaId,
        participant: msg.quoted.participant
      }
    });
  }
};
