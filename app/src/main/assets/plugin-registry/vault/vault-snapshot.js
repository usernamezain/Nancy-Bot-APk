const { downloadMedia } = require("../../lib/utils");

module.exports = {
  name: "vault-snapshot",
  category: "vault",
  commands: ["vsave", "vsaved"],
  description: "Bookmark any quoted image, video, audio, or text straight into the AES-256-GCM Encrypted Vault.",
  version: "1.1.0",
  async run({ sock, msg, args, vault }) {
    const from = msg.chatId;
    const raw = msg.raw;
    const title = args[0] || `Snap_${Date.now()}`;
    const q = msg.quoted?.message;
    if (!q) {
      return sock.sendMessage(from, { text: "Reply to any text or media with `.vsave <title>`." }, { quoted: raw });
    }
    const inner = q.viewOnceMessageV2?.message || q.viewOnceMessage?.message || q;
    const mediaType = inner.imageMessage
      ? "image"
      : inner.videoMessage
      ? "video"
      : inner.audioMessage
      ? "audio"
      : inner.stickerMessage
      ? "sticker"
      : null;

    if (mediaType) {
      const mObj = inner[`${mediaType}Message`];
      const buf = await downloadMedia(mObj, mediaType);
      await vault.ingestVaultItem({
        bucket: "saved_media",
        mediaType,
        sender: msg.quoted.participant || msg.sender,
        chatId: from,
        title,
        caption: mObj.caption || "",
        dataBase64: buf.toString("base64")
      });
      return sock.sendMessage(from, { text: `Encrypted ${mediaType} snapshot saved as \`${title}\`.` }, { quoted: raw });
    }

    await vault.syncNoteFromChat({
      title,
      content: msg.quoted.text || args.join(" "),
      sender: msg.quoted.participant || msg.sender,
      chatId: from,
      tags: ["snapshot"]
    });
    return sock.sendMessage(from, { text: `Saved note snapshot \`${title}\` to Vault.` }, { quoted: raw });
  }
};
