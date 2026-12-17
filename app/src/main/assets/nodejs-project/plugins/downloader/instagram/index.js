// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Instagram Downloader
//  Uses local scrapers + buffer downloads to bypass 403 blocks.
// ─────────────────────────────────────────────────────────────────────────────

const { instagramGetUrl } = require("instagram-url-direct");
const btch = require("btch-downloader");
const { fetchBuffer } = require("../../../lib/utils");

module.exports = {
  name: "instagram",
  aliases: ["ig", "igdl", "reels", "insta"],
  category: "downloader",
  description: "Download videos, reels, and photos from Instagram.",
  usage: ".instagram <url>",
  example: ".instagram https://www.instagram.com/p/C2Uo9r9BLnF/",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url) {
      return sock.sendMessage(from, { text: "❌ Please provide an Instagram URL.\n\n*Usage:* `.instagram <url>`" }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "📥 *Querying Instagram URL parser...*" }, { quoted: raw });

    try {
      // 1. Try btch-downloader igdl (most reliable, returns proxied links)
      let instagramData = await btch.igdl(url).catch(() => null);
      if (instagramData && instagramData.status && instagramData.result && instagramData.result.length > 0) {
        await sock.sendMessage(from, { text: "✅ *Media Found!* Downloading & sending...", edit: loadingMsg.key });
        await react("📥");
        
        for (let i = 0; i < instagramData.result.length; i++) {
          const mediaUrl = instagramData.result[i].url;
          const mediaBuffer = await fetchBuffer(mediaUrl);
          let isVideo = mediaUrl.includes(".mp4") || mediaUrl.includes("video") || instagramData.result[i].thumbnail.includes("video");
          if (!isVideo) {
            try {
              const token = new URL(mediaUrl).searchParams.get("token");
              if (token) {
                const payload = token.split(".")[1];
                if (payload) {
                  const decoded = Buffer.from(payload, "base64").toString("utf-8").toLowerCase();
                  if (decoded.includes(".mp4") || decoded.includes("video")) {
                    isVideo = true;
                  }
                }
              }
            } catch (e) {}
          }
          const caption = `*乂 INSTAGRAM DOWNLOADER 乂*\n\n_Downloaded via ${config.BOT_NAME}_`;

          if (isVideo) {
            await sock.sendMessage(from, { 
              video: mediaBuffer, 
              caption: i === 0 ? caption : "" 
            }, { quoted: raw });
          } else {
            await sock.sendMessage(from, { 
              image: mediaBuffer, 
              caption: i === 0 ? caption : "" 
            }, { quoted: raw });
          }
        }
        await react("✅");
        return;
      }

      // 2. Fallback: instagram-url-direct
      const data = await instagramGetUrl(url);

      if (!data || !data.url_list || data.url_list.length === 0) {
        throw new Error("No downloadable links found in response.");
      }

      await sock.sendMessage(from, { text: "✅ *Media Found!* Downloading & sending...", edit: loadingMsg.key });
      await react("📥");

      const postInfo = data.post_info || {};
      const username = postInfo.owner_username || "Unknown";
      const likes = postInfo.likes || 0;
      const captionText = postInfo.caption || "";
      
      const caption = `*乂 INSTAGRAM DOWNLOADER 乂*\n\n` +
        `👤 *User:* @${username}\n` +
        `❤️ *Likes:* ${likes.toLocaleString()}\n` +
        `📝 *Caption:* ${captionText.slice(0, 150)}${captionText.length > 150 ? "..." : ""}\n\n` +
        `_Downloaded via ${config.BOT_NAME}_`;

      // Loop through all URLs to support multi-item posts (carousels)
      for (let i = 0; i < data.url_list.length; i++) {
        const mediaUrl = data.url_list[i];
        const details = data.media_details?.[i] || {};
        const isVideo = details.type === "video" || mediaUrl.includes(".mp4") || mediaUrl.includes("video");
        const mediaBuffer = await fetchBuffer(mediaUrl);

        if (isVideo) {
          await sock.sendMessage(from, { 
            video: mediaBuffer, 
            caption: i === 0 ? caption : "" 
          }, { quoted: raw });
        } else {
          await sock.sendMessage(from, { 
            image: mediaBuffer, 
            caption: i === 0 ? caption : "" 
          }, { quoted: raw });
        }
      }

      await react("✅");

    } catch (error) {
      console.error("Instagram Downloader Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { 
        text: `❌ *Instagram Download Failed:* We couldn't download this post. Ensure the link is public and valid.` 
      }, { quoted: raw });
    }
  }
};
