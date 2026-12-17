// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Anime Scene Search (.whatanime)
//  Traces back screenshots to the exact anime title, episode, and scene.
//  Powered by trace.moe API.
//  Commands: .whatanime, .trace, .whatscene, .findanime
// ─────────────────────────────────────────────────────────────────────────────

const { fetchBuffer } = require("../../../lib/utils");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const axios = require("axios");

module.exports = {
  name: "whatanime",
  aliases: ["trace", "whatscene", "findanime"],
  category: "search",
  description: "Traces an anime screenshot back to its title, episode, and video preview.",
  usage: "Reply to an anime screenshot with .whatanime",
  example: "Reply to image with .whatanime",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Extract target message content (either quoted or current message)
    const ephem = raw.message?.ephemeralMessage
      ? raw.message.ephemeralMessage.message
      : raw.message;

    const contextInfo =
      ephem?.extendedTextMessage?.contextInfo ||
      ephem?.imageMessage?.contextInfo ||
      ephem?.videoMessage?.contextInfo;

    const quotedMsg = contextInfo?.quotedMessage;

    // Check current message or quoted message
    const activeMsg = quotedMsg || ephem;

    // De-encapsulate view-once wrappers
    const targetMsg =
      activeMsg?.viewOnceMessageV2?.message ||
      activeMsg?.viewOnceMessage?.message ||
      activeMsg;

    const hasImage = targetMsg?.imageMessage;
    if (!hasImage) {
      return sock.sendMessage(from, {
        text: `🌸 *Anime Scene Search (trace.moe)*\n\n` +
              `Please send or reply to an anime screenshot/image with \`.whatanime\` (or \`.trace\`) to find the scene details.\n\n` +
              `— _Nancy Bot Platform | Powered by Mughal Dev_`
      }, { quoted: raw });
    }

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: "🔎 *Uploading screenshot to trace.moe database...*" }, { quoted: raw });

    try {
      // Download the image content from the message
      const mediaContent = targetMsg.imageMessage;
      const stream = await downloadContentFromMessage(mediaContent, "image");
      let buffer = Buffer.from([]);
      for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
      }

      if (!buffer || buffer.length === 0) {
        throw new Error("Failed to download replied image screenshot.");
      }

      // Query trace.moe API
      const response = await axios.post("https://api.trace.moe/search?anilistInfo", buffer, {
        headers: {
          "Content-Type": "image/jpeg",
          "User-Agent": "NancyBot/1.0.0 (https://github.com/usernamezain/Nancy-Bot)"
        },
        timeout: 25000
      });

      const data = response.data;
      if (!data || !data.result || data.result.length === 0) {
        throw new Error("No matches found in trace.moe database.");
      }

      const bestMatch = data.result[0];
      const similarity = (bestMatch.similarity * 100).toFixed(2);
      const isLowSim = bestMatch.similarity < 0.90;

      // Extract Anilist info with fallbacks
      const aniInfo = bestMatch.anilist || {};
      const titleRomaji = aniInfo.title?.romaji || "Unknown";
      const titleEnglish = aniInfo.title?.english || "Unknown";
      const titleNative = aniInfo.title?.native || "Unknown";
      const isAdult = aniInfo.isAdult ? "Yes 🔞" : "No";

      // Formatted timestamp helper (seconds -> mm:ss)
      const formatTime = (secs) => {
        const mMin = Math.floor(secs / 60);
        const s = Math.floor(secs % 60);
        return `${String(mMin).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      };

      const fromTime = formatTime(bestMatch.from);
      const toTime = formatTime(bestMatch.to);
      const atTime = formatTime(bestMatch.at);

      let caption =
        `🌸 *ANIME SCENE TRACE RESULTS*\n\n` +
        `• *Anime (Romaji):* ${titleRomaji}\n` +
        `• *Anime (English):* ${titleEnglish}\n` +
        `• *Anime (Native):* ${titleNative}\n` +
        `• *Episode:* ${bestMatch.episode || "Movie/Special"}\n` +
        `• *Match Timestamp:* ${atTime} (from ${fromTime} to ${toTime})\n` +
        `• *Similarity:* ${similarity}%\n` +
        `• *NSFW (18+):* ${isAdult}\n\n`;

      if (isLowSim) {
        caption += `⚠️ *Note:* Similarity is lower than 90%. The result might not be accurate.\n\n`;
      }

      caption += `— _Nancy Bot Platform | Powered by Mughal Dev_`;

      if (bestMatch.video) {
        await sock.sendMessage(from, { text: "🎬 *Scene traced! Downloading preview clip...*", edit: loading.key });
        try {
          // Download preview video clip (usually very small, under 200KB)
          const videoBuffer = await fetchBuffer(bestMatch.video, { timeout: 30000 });
          if (videoBuffer && videoBuffer.length > 1000) {
            await react("🎬");
            await sock.sendMessage(from, {
              video: videoBuffer,
              gifPlayback: true,
              caption: caption
            }, { quoted: raw });
            await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
            return;
          }
        } catch (vidErr) {
          console.error("[whatanime] Failed to fetch preview video:", vidErr.message);
        }
      }

      // Fallback if video fetch failed
      await react("✅");
      await sock.sendMessage(from, { text: caption, edit: loading.key });

    } catch (err) {
      console.error("[whatanime] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Anime scene search failed: ${err.message}`, edit: loading.key });
    }
  }
};
