module.exports = {
  name: "group-digest",
  category: "groups",
  commands: ["gdigest", "gstats"],
  description: "Summarizes active group participants, admin count, and security state in one card.",
  version: "1.0.2",
  groupOnly: true,
  async run({ sock, msg }) {
    const meta = await sock.groupMetadata(msg.chatId);
    const admins = (meta.participants || []).filter((p) => p.admin).length;
    const summary = [
      `*Group Digest: ${meta.subject}*`,
      `Members: ${meta.participants?.length || 0}`,
      `Admins: ${admins}`,
      `Locked Info: ${meta.restrict ? "Yes" : "No"}`,
      `Announce Only: ${meta.announce ? "Yes" : "No"}`
    ].join("\n");
    return sock.sendMessage(msg.chatId, { text: summary }, { quoted: msg.raw });
  }
};
