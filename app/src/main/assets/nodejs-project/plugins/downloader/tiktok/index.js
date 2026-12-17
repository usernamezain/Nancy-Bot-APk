// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — TikTok Downloader (No Watermark)
//  Uses local @tobyg74/tiktok-api-dl package with multi-version fallback.
// ─────────────────────────────────────────────────────────────────────────────

const { Downloader } = require("@tobyg74/tiktok-api-dl");

module.exports = {
  name: "tiktok",
  aliases: ["tt", "ttdl", "tiktoknowm"],
  category: "downloader",
  description: "Download TikTok videos without watermark, or image slide posts.",
  usage: ".tiktok <url>",
  example: ".tiktok https://www.tiktok.com/@khaby.lame/video/6981864143343897861",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url) {
      return sock.sendMessage(from, { text: "❌ Please provide a TikTok URL.\n\n*Usage:* `.tiktok <url>`" }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "📥 *Connecting to TikTok Scraper...*" }, { quoted: raw });

    try {
      // Versioned scraper try logic (v1, v2, v3) for resilience
      let response = await Downloader(url, { version: "v1" }).catch(() => ({ status: "error" }));
      
      if (!response || response.status === "error") {
        response = await Downloader(url, { version: "v2" }).catch(() => ({ status: "error" }));
      }
      
      if (!response || response.status === "error") {
        response = await Downloader(url, { version: "v3" }).catch(() => ({ status: "error" }));
      }

      if (!response || response.status === "error" || !response.result) {
        throw new Error(response?.message || "Failed to retrieve content from all TikTok scrapers.");
      }

      const result = response.result;
      const desc = result.desc || "TikTok Post";
      const author = result.author?.nickname || result.author?.uniqueId || "Unknown Creator";
      
      await sock.sendMessage(from, { text: "✅ *Details Retrieved!* Preparing media...", edit: loadingMsg.key });
      await react("📥");

      // Case 1: Image Post (Slideshow)
      if (result.type === "image" && result.images && result.images.length > 0) {
        await sock.sendMessage(from, { text: `📸 *TikTok Slideshow Found* (${result.images.length} images). Sending slides...` }, { quoted: raw });
        
        for (let i = 0; i < result.images.length; i++) {
          await sock.sendMessage(from, { 
            image: { url: result.images[i] },
            caption: `📸 *Slide ${i + 1}/${result.images.length}*\n👤 *Creator:* ${author}\n\n_Nancy Bot_`
          }, { quoted: raw });
        }
      } 
      // Case 2: Video Post
      else {
        const videoUrl = result.video?.playAddr?.[0] || result.video?.downloadAddr?.[0] || result.direct || result.videoHD || result.videoSD;
        
        if (!videoUrl) {
          throw new Error("No download link found in video response.");
        }

        const caption = `*乂 TIKTOK DOWNLOADER 乂*\n\n` +
          `👤 *Creator:* ${author}\n` +
          `📝 *Description:* ${desc}\n\n` +
          `_Downloaded via ${config.BOT_NAME}_`;

        await sock.sendMessage(from, { react: { text: "🎬", key: raw.key } });
        await sock.sendMessage(from, { video: { url: videoUrl }, caption }, { quoted: raw });
      }

      await react("✅");

    } catch (error) {
      console.error("TikTok Downloader Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { 
        text: `❌ *TikTok Download Failed:* We couldn't download this video. Ensure the video is public and the link is correct.` 
      }, { quoted: raw });
    }
  }
};
