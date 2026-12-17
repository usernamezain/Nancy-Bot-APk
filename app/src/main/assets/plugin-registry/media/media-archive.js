const { downloadMedia } = require("../../lib/utils");

module.exports = {
  name: "media-archive",
  category: "media",
  commands: ["marchive", "savehd"],
  description: "Decrypts quoted WhatsApp media/view-once attachments into vault/saved_media/ with metadata.",
  version: "1.2.0",
  async run({ sock, msg, args, vault }) {
    const q = msg.quoted?.message;
    if (!q) {
      return sock.sendMessage(msg.chatId, { text: "Reply to media with `.marchive [label]`." }, { quoted: msg.raw });
    }
    const inner = q.viewOnceMessageV2?.message || q.viewOnceMessage?.message || q;
    const entry = ["image", "video", "audio", "sticker", "document"].find((t) => Boolean(inner[`${t}Message`]));
    if (!entry) {
      return sock.sendMessage(msg.chatId, { text: "No supported media attached to replied message." }, { quoted: msg.raw });
    }
    const obj = inner[`${entry}Message`];
    const buf = await downloadMedia(obj, entry);
    const label = args[0] || `Archive_${Date.now()}`;
    await vault.ingestVaultItem({
      bucket: "saved_media",
      mediaType: entry,
      sender: msg.quoted.participant || msg.sender,
      chatId: msg.chatId,
      title: label,
      caption: obj.caption || "",
      fileName: obj.fileName || `${label}`,
      mimeType: obj.mimetype || "",
      dataBase64: buf.toString("base64")
    });
    return sock.sendMessage(msg.chatId, { text: `Archived ${entry} (${buf.length} B) to Encrypted Vault.` }, { quoted: msg.raw });
  }
};
