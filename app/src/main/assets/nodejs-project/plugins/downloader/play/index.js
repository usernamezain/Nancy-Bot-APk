// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Play Command (.play / .song / .music)
//  Searches YouTube for a song/query, resolves the highest quality audio stream
//  via Gifted API with multiple cascading fallbacks, and sends it directly to WhatsApp.
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

/**
 * Convert audio buffer to standard MP3 using fluent-ffmpeg if needed
 * @param {Buffer} buffer 
 * @returns {Promise<Buffer>}
 */
const toMp3 = async (buffer) => {
  // If buffer already starts with ID3 tag or MPEG sync word (0xFF 0xFB/0xF3/0xF2), it's already MP3
  if (buffer.length > 3 && (
    (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) || // 'ID3'
    (buffer[0] === 0xFF && (buffer[1] & 0xE0) === 0xE0) // MPEG Sync
  )) {
    return buffer;
  }

  try {
    const ffmpeg = require("fluent-ffmpeg");
    const ffmpegPath = require("ffmpeg-static");
    ffmpeg.setFfmpegPath(ffmpegPath);

    const fs = require("fs-extra");
    const path = require("path");
    const crypto = require("crypto");

    const tempDir = path.resolve(__dirname, "../../../temp");
    await fs.ensureDir(tempDir);

    const uuid = crypto.randomUUID();
    const inputPath = path.join(tempDir, `input_${uuid}`);
    const outputPath = path.join(tempDir, `output_${uuid}.mp3`);

    await fs.writeFile(inputPath, buffer);

    return await new Promise((resolve, reject) => {
      ffmpeg(inputPath)
        .toFormat("mp3")
        .audioCodec("libmp3lame")
        .audioBitrate("128k")
        .save(outputPath)
        .on("end", async () => {
          try {
            const mp3Buffer = await fs.readFile(outputPath);
            await fs.remove(inputPath).catch(() => {});
            await fs.remove(outputPath).catch(() => {});
            resolve(mp3Buffer);
          } catch (err) {
            reject(err);
          }
        })
        .on("error", async (err) => {
          await fs.remove(inputPath).catch(() => {});
          await fs.remove(outputPath).catch(() => {});
          reject(err);
        });
    });
  } catch (convErr) {
    console.warn("[play] Audio conversion warning, using raw audio buffer:", convErr.message);
    return buffer;
  }
};

module.exports = {
  name: "play",
  aliases: ["song", "music"],
  category: "downloader",
  description: "Search and download any music/audio track from YouTube.",
  usage: ".play <song_name_or_query>",
  example: ".play alan walker faded",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const query = args.join(" ").trim();

    if (!query) {
      return sock.sendMessage(from, { text: "❌ Please provide a song name or search query.\n\n*Usage:* `.play <song name>`" }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: `🔍 Searching YouTube for *"${query}"*...` }, { quoted: raw });

    try {
      const apikey = config.GIFTED_API_KEY || "gifted";
      const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";

      let videoUrl = "";
      let title = "";
      let channel = "YouTube";
      let duration = "0:00";
      let thumbnail = "";

      // ── Step 1: Detect Direct URL or Search YouTube ─────────────────────────
      const YT_URL_REGEX = /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i;
      const isUrlMatch = query.match(YT_URL_REGEX);
      if (isUrlMatch) {
        const videoId = isUrlMatch[1];
        videoUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : query;
        title = "YouTube Audio";
      }

      // Try Gifted API search first if not a direct URL
      if (!videoUrl) {
        try {
          const searchUrl = `${apiBase}/api/search/yts?apikey=${apikey}&query=${encodeURIComponent(query)}`;
          const { data: searchData } = await axios.get(searchUrl, { timeout: 10000 });
          const list = searchData?.results || searchData?.result || [];
          const video = list.find(x => x.type === "video") || list[0];
          if (video) {
            videoUrl = video.url;
            title = video.title || query;
            channel = video.author?.name || channel;
            duration = video.timestamp || video.duration?.timestamp || duration;
            thumbnail = video.image || video.thumbnail || "";
          }
        } catch (searchErr) {
          console.warn("[play] Gifted yts search failed, falling back:", searchErr.message);
        }
      }

      // Fallback search via btch-downloader if needed
      if (!videoUrl) {
        try {
          const btch = require("btch-downloader");
          const searchRes = await Promise.race([
            btch.yts(query),
            new Promise((_, reject) => setTimeout(() => reject(new Error("Search timeout")), 6000))
          ]);
          const videos = searchRes?.result?.all?.filter(item => item.type === "video") || [];
          if (videos.length > 0) {
            videoUrl = videos[0].url;
            title = videos[0].title || query;
            channel = videos[0].author?.name || channel;
            duration = videos[0].timestamp || duration;
            thumbnail = videos[0].image || videos[0].thumbnail || "";
          }
        } catch (btchSearchErr) {
          console.warn("[play] btch yts fallback search failed:", btchSearchErr.message);
        }
      }

      if (!videoUrl) {
        throw new Error("Could not find any matching video on YouTube. Try a different search term.");
      }

      await sock.sendMessage(from, { text: `🎵 *Song found:* _${title}_\n📥 Resolving direct download links...`, edit: loadingMsg.key });
      await react("📥");

      // ── Step 2: Resolve Audio Download URL ─────────────────────────────────
      let directDownloadUrl = null;

      // 2a. Gifted savetubemp3
      try {
        const dlRes = await axios.get(`${apiBase}/api/download/savetubemp3?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}`, { timeout: 15000 });
        if (dlRes.data?.success && dlRes.data?.result?.download_url) {
          directDownloadUrl = dlRes.data.result.download_url;
          title = dlRes.data.result.title || title;
          thumbnail = dlRes.data.result.thumbnail || thumbnail;
        }
      } catch (err) {
        console.warn("[play] savetubemp3 failed, trying fallback downloaders:", err.message);
      }

      // 2b. Gifted ytmp3 fallback
      if (!directDownloadUrl) {
        try {
          const dlRes = await axios.get(`${apiBase}/api/download/ytmp3?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}&quality=128kbps`, { timeout: 15000 });
          if (dlRes.data?.success && dlRes.data?.result?.download_url) {
            directDownloadUrl = dlRes.data.result.download_url;
            title = dlRes.data.result.title || title;
          }
        } catch (err) {
          console.warn("[play] ytmp3 failed:", err.message);
        }
      }

      // 2c. Gifted yta fallback
      if (!directDownloadUrl) {
        try {
          const dlRes = await axios.get(`${apiBase}/api/download/yta?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}`, { timeout: 15000 });
          if (dlRes.data?.success && dlRes.data?.result?.download_url) {
            directDownloadUrl = dlRes.data.result.download_url;
          }
        } catch (err) {
          console.warn("[play] yta failed:", err.message);
        }
      }

      // 2d. btch-downloader youtube fallback
      if (!directDownloadUrl) {
        try {
          const btch = require("btch-downloader");
          const dlRes = await btch.youtube(videoUrl);
          if (dlRes && dlRes.status && dlRes.mp3) {
            directDownloadUrl = dlRes.mp3;
          }
        } catch (err) {
          console.warn("[play] btch.youtube fallback failed:", err.message);
        }
      }

      let audioBuffer = null;

      // ── Step 3: Fetch Audio Stream Buffer ──────────────────────────────────
      if (directDownloadUrl) {
        try {
          const { data } = await axios.get(directDownloadUrl, {
            responseType: "arraybuffer",
            timeout: 45000,
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
            }
          });
          audioBuffer = Buffer.from(data);
        } catch (streamErr) {
          console.warn("[play] Direct stream fetch failed:", streamErr.message);
        }
      }

      // 2e. ytdl-core fallback if no stream yet
      if (!audioBuffer) {
        try {
          const ytdl = require("@distube/ytdl-core");
          if (ytdl.validateURL(videoUrl)) {
            const info = await ytdl.getInfo(videoUrl);
            const bestAudio = ytdl.chooseFormat(info.formats, { filter: "audioonly", quality: "highestaudio" });
            if (bestAudio?.url) {
              const { data } = await axios.get(bestAudio.url, { responseType: "arraybuffer", timeout: 30000 });
              audioBuffer = Buffer.from(data);
            }
          }
        } catch (ytdlErr) {
          console.warn("[play] ytdl-core fallback failed:", ytdlErr.message);
        }
      }

      if (!audioBuffer || audioBuffer.length === 0) {
        throw new Error("Unable to download the audio track. YouTube servers rejected the request.");
      }

      await sock.sendMessage(from, { text: "⚙️ Finalizing MP3 file...", edit: loadingMsg.key });
      await react("🎵");

      const finalBuffer = await toMp3(audioBuffer);

      // Clean file name
      const safeTitle = (title || "music").replace(/[/\\?%*:|"<>]/g, "").slice(0, 80);

      // ── Step 4: Send Audio Document to WhatsApp ────────────────────────────
      await sock.sendMessage(from, {
        audio: finalBuffer,
        mimetype: "audio/mpeg",
        fileName: `${safeTitle}.mp3`,
        contextInfo: {
          externalAdReply: {
            title: title || safeTitle,
            body: `Channel: ${channel} | Duration: ${duration}`,
            thumbnailUrl: thumbnail,
            sourceUrl: videoUrl,
            mediaType: 1,
            showAdAttribution: true
          }
        }
      }, { quoted: raw });

      await react("✅");
      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});

    } catch (err) {
      console.error("[play] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, {
        text: `❌ *Music Download Failed:* ${err.message || "An unexpected error occurred."}`,
        edit: loadingMsg.key
      });
    }
  }
};
