// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Pinterest Downloader (API-Free Fallback)
//  Uses the local btch-downloader package and fetchBuffer to extract Pinterest media.
// ─────────────────────────────────────────────────────────────────────────────

const btch = require("btch-downloader");
const { fetchBuffer } = require("../../../lib/utils");

module.exports = {
  name: "pinterest",
  aliases: ["pin", "pindl"],
  category: "downloader",
  description: "Download Pinterest images and videos.",
  usage: ".pinterest <url>",
  example: ".pinterest https://www.pinterest.com/pin/124552745935749321/",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url) {
      return sock.sendMessage(from, { text: "❌ Please provide a Pinterest URL.\n\n*Usage:* `.pinterest <url>`" }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "📌 *Fetching Pinterest media details...*" }, { quoted: raw });

    try {
      const pinResult = await btch.pinterest(url);
      if (!pinResult || !pinResult.status || !pinResult.result?.result) {
        throw new Error("No media results found for this Pin.");
      }

      const pin = pinResult.result.result;
      const videoUrl = pin.videos?.orig?.url || pin.video_url;
      const imageUrl = pin.images?.orig?.url || pin.image;
      const downloadUrl = videoUrl || imageUrl;
      
      if (!downloadUrl) {
        throw new Error("No download link returned.");
      }

      await sock.sendMessage(from, { text: "✅ *Media Found!* Downloading...", edit: loadingMsg.key });
      await react("📌");

      const mediaBuffer = await fetchBuffer(downloadUrl);
      const isVideo = !!videoUrl;
      const type = isVideo ? "video" : "image";
      const caption = `✅ *Pinterest Download*\n📌 *Desc:* ${pin.description || "No Description"}\n\n_Downloaded via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, {
        [type]: mediaBuffer,
        caption
      }, { quoted: raw });

      await react("✅");

    } catch (e) {
      console.error("Pinterest Downloader Error:", e.message);
      await react("❌");
      await sock.sendMessage(from, { text: "❌ Failed to download Pinterest media. Ensure the link is valid and public." }, { quoted: raw });
    }
  }
};
