// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Facebook Downloader
//  Uses local @renpwn/fb-downloader package to extract SD/HD MP4 video links and downloads to buffer.
// ─────────────────────────────────────────────────────────────────────────────

const getFBInfo = require("@renpwn/fb-downloader");
const { fetchBuffer } = require("../../../lib/utils");

module.exports = {
  name: "facebook",
  aliases: ["fb", "fbdl", "fbvideo"],
  category: "downloader",
  description: "Download public Facebook videos and reels.",
  usage: ".facebook <url>",
  example: ".facebook https://www.facebook.com/watch?v=272591278381388",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url) {
      return sock.sendMessage(from, { text: "❌ Please provide a Facebook video or reel URL.\n\n*Usage:* `.facebook <url>`" }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "📥 *Scraping Facebook video info...*" }, { quoted: raw });

    try {
      const result = await getFBInfo(url);

      if (!result || (!result.hd && !result.sd)) {
        throw new Error("No download link found for this video.");
      }

      // Prioritize HD stream, fallback to SD stream
      const downloadUrl = result.hd || result.sd;
      const title = result.title || "Facebook Video";

      await sock.sendMessage(from, { text: "✅ *Video Found!* Downloading...", edit: loadingMsg.key });
      await react("🎬");

      const videoBuffer = await fetchBuffer(downloadUrl);

      const caption = `*乂 FACEBOOK DOWNLOADER 乂*\n\n` +
        `📌 *Title:* ${title}\n` +
        `📊 *Quality:* ${result.hd ? "HD" : "SD"}\n\n` +
        `_Downloaded via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, {
        video: videoBuffer,
        caption
      }, { quoted: raw });

      await react("✅");

    } catch (error) {
      console.error("Facebook Downloader Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { 
        text: `❌ *Facebook Download Failed:* We couldn't download this video. Ensure the video is public and the link is correct.` 
      }, { quoted: raw });
    }
  }
};
