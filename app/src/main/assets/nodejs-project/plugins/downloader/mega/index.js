const { File } = require("megajs");
const path = require("path");

module.exports = {
  name: "mega",
  aliases: ["megadl"],
  category: "downloader",
  description: "Download files from MEGA.nz links.",
  usage: ".mega <mega_url>",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url) {
      return sock.sendMessage(from, { 
        text: "☁️ *MEGA Downloader*\n\n*Usage:* `.mega <mega_url>`\n*Example:* `.mega https://mega.nz/file/...`" 
      }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "📥 *Connecting to MEGA and fetching file attributes...*" }, { quoted: raw });

    try {
      const file = File.fromURL(url);
      await file.loadAttributes();

      // Limit file size to 500MB to prevent memory crash
      if (file.size > 500 * 1024 * 1024) {
        await react("❌");
        return sock.sendMessage(from, { text: "❌ *File too large:* Maximum allowed size is 500MB." }, { quoted: raw });
      }

      await sock.sendMessage(from, { 
        text: `📦 *Downloading:* ${file.name}\n⚖️ *Size:* ${(file.size / 1024 / 1024).toFixed(2)} MB\n\nPlease wait...`,
        edit: loadingMsg.key
      });

      const data = await file.downloadBuffer();
      
      await sock.sendMessage(from, {
        document: data,
        fileName: file.name,
        mimetype: "application/octet-stream",
        caption: `✅ *File:* ${file.name}\n\nDownloaded via ${config.BOT_NAME}`
      }, { quoted: raw });

      await react("✅");
      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});

    } catch (err) {
      console.error("MEGA download error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: "❌ *Download Failed:* Check if the link is valid and public.", edit: loadingMsg.key }, { quoted: raw });
    }
  }
};
