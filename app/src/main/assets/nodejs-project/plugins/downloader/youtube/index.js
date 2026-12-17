// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — YouTube Downloader (ytmp4 + ytmp3)
//  Supports both direct URLs and song/video title queries.
//  Multi-tiered resolver: Gifted savetube -> btch-downloader -> Gifted fallback -> ytdl-core.
//  Aliases:
//    ytmp4: ytv, ytvideo, yt, mp4
//    ytmp3: yta, ytaudio, ytsong, mp3
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

const YT_URL_REGEX = /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i;

/**
 * Convert audio buffer to standard MP3 using fluent-ffmpeg if needed.
 * Returns immediately if buffer already has ID3 tag or MPEG sync header.
 * @param {Buffer} buffer 
 * @returns {Promise<Buffer>}
 */
const toMp3 = async (buffer) => {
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
    console.warn("[youtube] Audio conversion warning, using raw buffer:", convErr.message);
    return buffer;
  }
};

/**
 * Resolves YouTube video metadata by URL or search query
 * @param {string} input YouTube URL or search query
 * @param {string} apikey 
 * @param {string} apiBase 
 * @returns {Promise<{ videoUrl: string, title: string, channel: string, duration: string, thumbnail: string }>}
 */
async function resolveYoutubeInfo(input, apikey, apiBase) {
  const match = input.match(YT_URL_REGEX);
  let videoUrl = "";
  let title = "YouTube Video";
  let channel = "YouTube";
  let duration = "";
  let thumbnail = "";

  if (match) {
    const videoId = match[1];
    videoUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : input;
  } else {
    // 1. Search via Gifted yts API
    try {
      const searchUrl = `${apiBase}/api/search/yts?apikey=${apikey}&query=${encodeURIComponent(input)}`;
      const { data: searchData } = await axios.get(searchUrl, { timeout: 10000 });
      const list = searchData?.results || searchData?.result || [];
      const video = list.find(x => x.type === "video") || list[0];
      if (video) {
        videoUrl = video.url;
        title = video.title || input;
        channel = video.author?.name || channel;
        duration = video.timestamp || video.duration?.timestamp || duration;
        thumbnail = video.image || video.thumbnail || "";
      }
    } catch (searchErr) {
      console.warn("[youtube] Gifted yts search failed, trying btch fallback:", searchErr.message);
    }

    // 2. Fallback search via btch-downloader
    if (!videoUrl) {
      try {
        const btch = require("btch-downloader");
        const searchRes = await Promise.race([
          btch.yts(input),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Search timeout")), 6000))
        ]);
        const videos = searchRes?.result?.all?.filter(item => item.type === "video") || [];
        if (videos.length > 0) {
          videoUrl = videos[0].url;
          title = videos[0].title || input;
          channel = videos[0].author?.name || channel;
          duration = videos[0].timestamp || duration;
          thumbnail = videos[0].image || videos[0].thumbnail || "";
        }
      } catch (btchErr) {
        console.warn("[youtube] btch yts search failed:", btchErr.message);
      }
    }
  }

  return {
    videoUrl,
    title,
    channel,
    duration,
    thumbnail
  };
}

module.exports = [
  {
    name: "ytmp4",
    aliases: ["ytv", "ytvideo", "yt", "mp4"],
    category: "downloader",
    description: "Download YouTube videos directly as MP4 (supports URL or search term).",
    usage: ".ytmp4 <url or query>",
    example: ".ytmp4 https://youtu.be/dQw4w9WgXcQ",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;
      const input = args.join(" ").trim();

      if (!input) {
        return sock.sendMessage(from, { 
          text: `❌ Please provide a YouTube URL or video title.\n\n*Usage:* \`${config.PREFIX}ytmp4 <url or query>\`\n*Example:* \`${config.PREFIX}ytmp4 https://youtu.be/dQw4w9WgXcQ\`` 
        }, { quoted: raw });
      }

      const react = async (emoji) => {
        await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
      };

      await react("⏳");
      const loadingMsg = await sock.sendMessage(from, { text: "🎬 *Fetching YouTube video details...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";

        const info = await resolveYoutubeInfo(input, apikey, apiBase);
        if (!info.videoUrl) {
          throw new Error("Could not find any matching video on YouTube. Please check the URL or search term.");
        }

        const videoUrl = info.videoUrl;
        let title = info.title;
        let channel = info.channel;
        let durationStr = info.duration ? ` | Duration: ${info.duration}` : "";
        let thumbnail = info.thumbnail;

        await sock.sendMessage(from, { text: `🎬 *Video Found:* _${title}_\n📥 Resolving MP4 download stream...`, edit: loadingMsg.key });
        await react("📥");

        let directDownloadUrl = null;

        // 1. Gifted savetubemp4 (Primary)
        try {
          const res = await axios.get(`${apiBase}/api/download/savetubemp4?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}`, { timeout: 15000 });
          if (res.data?.success && res.data?.result?.download_url) {
            directDownloadUrl = res.data.result.download_url;
            title = res.data.result.title || title;
            thumbnail = res.data.result.thumbnail || thumbnail;
          }
        } catch (err) {
          console.warn("[ytmp4] savetubemp4 failed, trying fallbacks:", err.message);
        }

        // 2. btch-downloader (Secondary)
        if (!directDownloadUrl) {
          try {
            const btch = require("btch-downloader");
            const downloadRes = await btch.youtube(videoUrl);
            if (downloadRes && downloadRes.status && downloadRes.mp4) {
              directDownloadUrl = downloadRes.mp4;
              title = downloadRes.title || title;
              channel = downloadRes.author || channel;
            }
          } catch (btchErr) {
            console.warn("[ytmp4] btch.youtube fallback failed:", btchErr.message);
          }
        }

        // 3. Gifted ytv / ytmp4 fallback
        if (!directDownloadUrl) {
          try {
            const res = await axios.get(`${apiBase}/api/download/ytv?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}`, { timeout: 15000 });
            if (res.data?.success && res.data?.result?.download_url) {
              directDownloadUrl = res.data.result.download_url;
              title = res.data.result.title || title;
            }
          } catch (err) {
            console.warn("[ytmp4] ytv fallback failed:", err.message);
          }
        }

        let videoBuffer = null;

        // 4. Fetch stream buffer
        if (directDownloadUrl) {
          try {
            const { data } = await axios.get(directDownloadUrl, {
              responseType: "arraybuffer",
              timeout: 60000,
              headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
              }
            });
            videoBuffer = Buffer.from(data);
          } catch (streamErr) {
            console.warn("[ytmp4] Stream fetch failed:", streamErr.message);
          }
        }

        // 5. ytdl-core fallback if stream failed
        if (!videoBuffer) {
          try {
            const ytdl = require("@distube/ytdl-core");
            if (ytdl.validateURL(videoUrl)) {
              const ytdlInfo = await ytdl.getInfo(videoUrl);
              const formats = ytdl.filterFormats(ytdlInfo.formats, "audioandvideo");
              const bestFormat = formats.find(f => f.container === "mp4") || formats[0];
              if (bestFormat?.url) {
                const { data } = await axios.get(bestFormat.url, { responseType: "arraybuffer", timeout: 45000 });
                videoBuffer = Buffer.from(data);
                title = ytdlInfo.videoDetails?.title || title;
                channel = ytdlInfo.videoDetails?.author?.name || channel;
              }
            }
          } catch (ytdlErr) {
            console.warn("[ytmp4] ytdl-core fallback failed:", ytdlErr.message);
          }
        }

        if (!videoBuffer || videoBuffer.length === 0) {
          throw new Error("Unable to download video stream. YouTube or external servers rejected the request.");
        }

        // WhatsApp media limit check (100MB)
        if (videoBuffer.length > 100 * 1024 * 1024) {
          throw new Error(`Video file size (${(videoBuffer.length / (1024 * 1024)).toFixed(1)} MB) exceeds WhatsApp 100MB limit.`);
        }

        await sock.sendMessage(from, { text: "🎬 *Details Retrieved!* Sending MP4...", edit: loadingMsg.key });
        await react("🎬");

        await sock.sendMessage(from, {
          video: videoBuffer,
          caption: `✅ *YouTube MP4 Download*\n\n📌 *Title:* ${title}\n👤 *Channel:* ${channel}${durationStr}\n\n_Downloaded via ${config.BOT_NAME}_`
        }, { quoted: raw });

        await react("✅");
        await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});

      } catch (e) {
        console.error("YouTube MP4 Error:", e.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to download YouTube video. Error: ${e.message}`, edit: loadingMsg.key });
      }
    }
  },
  {
    name: "ytmp3",
    aliases: ["yta", "ytaudio", "ytsong", "mp3"],
    category: "downloader",
    description: "Download YouTube audio as MP3 (supports URL or search term).",
    usage: ".ytmp3 <url or query>",
    example: ".ytmp3 https://youtu.be/dQw4w9WgXcQ",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;
      const input = args.join(" ").trim();

      if (!input) {
        return sock.sendMessage(from, { 
          text: `❌ Please provide a YouTube URL or song name.\n\n*Usage:* \`${config.PREFIX}ytmp3 <url or query>\`\n*Example:* \`${config.PREFIX}ytmp3 https://youtu.be/dQw4w9WgXcQ\`` 
        }, { quoted: raw });
      }

      const react = async (emoji) => {
        await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
      };

      await react("⏳");
      const loadingMsg = await sock.sendMessage(from, { text: "🎵 *Extracting YouTube audio details...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";

        const info = await resolveYoutubeInfo(input, apikey, apiBase);
        if (!info.videoUrl) {
          throw new Error("Could not find any matching video on YouTube. Please check the URL or search term.");
        }

        const videoUrl = info.videoUrl;
        let title = info.title;
        let channel = info.channel;
        let durationStr = info.duration ? ` | Duration: ${info.duration}` : "";
        let thumbnail = info.thumbnail;

        await sock.sendMessage(from, { text: `🎵 *Audio Found:* _${title}_\n📥 Resolving MP3 download stream...`, edit: loadingMsg.key });
        await react("📥");

        let directDownloadUrl = null;

        // 1. Gifted savetubemp3 (Primary)
        try {
          const res = await axios.get(`${apiBase}/api/download/savetubemp3?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}`, { timeout: 15000 });
          if (res.data?.success && res.data?.result?.download_url) {
            directDownloadUrl = res.data.result.download_url;
            title = res.data.result.title || title;
            thumbnail = res.data.result.thumbnail || thumbnail;
          }
        } catch (err) {
          console.warn("[ytmp3] savetubemp3 failed, trying fallbacks:", err.message);
        }

        // 2. Gifted ytmp3 fallback
        if (!directDownloadUrl) {
          try {
            const res = await axios.get(`${apiBase}/api/download/ytmp3?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}&quality=128kbps`, { timeout: 15000 });
            if (res.data?.success && res.data?.result?.download_url) {
              directDownloadUrl = res.data.result.download_url;
              title = res.data.result.title || title;
            }
          } catch (err) {
            console.warn("[ytmp3] ytmp3 fallback failed:", err.message);
          }
        }

        // 3. Gifted yta fallback
        if (!directDownloadUrl) {
          try {
            const res = await axios.get(`${apiBase}/api/download/yta?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}`, { timeout: 15000 });
            if (res.data?.success && res.data?.result?.download_url) {
              directDownloadUrl = res.data.result.download_url;
            }
          } catch (err) {
            console.warn("[ytmp3] yta fallback failed:", err.message);
          }
        }

        // 4. btch-downloader (Secondary)
        if (!directDownloadUrl) {
          try {
            const btch = require("btch-downloader");
            const downloadRes = await btch.youtube(videoUrl);
            if (downloadRes && downloadRes.status && downloadRes.mp3) {
              directDownloadUrl = downloadRes.mp3;
              title = downloadRes.title || title;
              channel = downloadRes.author || channel;
              thumbnail = downloadRes.thumbnail || thumbnail;
            }
          } catch (btchErr) {
            console.warn("[ytmp3] btch.youtube fallback failed:", btchErr.message);
          }
        }

        let audioBuffer = null;

        // 5. Fetch audio stream buffer
        if (directDownloadUrl) {
          try {
            const { data } = await axios.get(directDownloadUrl, {
              responseType: "arraybuffer",
              timeout: 60000,
              headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
              }
            });
            audioBuffer = Buffer.from(data);
          } catch (streamErr) {
            console.warn("[ytmp3] Audio stream fetch failed:", streamErr.message);
          }
        }

        // 6. ytdl-core fallback if stream failed
        if (!audioBuffer) {
          try {
            const ytdl = require("@distube/ytdl-core");
            if (ytdl.validateURL(videoUrl)) {
              const ytdlInfo = await ytdl.getInfo(videoUrl);
              const bestAudio = ytdl.chooseFormat(ytdlInfo.formats, { filter: "audioonly", quality: "highestaudio" });
              if (bestAudio?.url) {
                const { data } = await axios.get(bestAudio.url, { responseType: "arraybuffer", timeout: 45000 });
                audioBuffer = Buffer.from(data);
                title = ytdlInfo.videoDetails?.title || title;
                channel = ytdlInfo.videoDetails?.author?.name || channel;
                thumbnail = ytdlInfo.videoDetails?.thumbnails?.[0]?.url || thumbnail;
              }
            }
          } catch (ytdlErr) {
            console.warn("[ytmp3] ytdl-core fallback failed:", ytdlErr.message);
          }
        }

        if (!audioBuffer || audioBuffer.length === 0) {
          throw new Error("Unable to download audio stream. YouTube or external servers rejected the request.");
        }

        await sock.sendMessage(from, { text: "⚙️ Finalizing MP3 file...", edit: loadingMsg.key });
        await react("🎵");

        const finalBuffer = await toMp3(audioBuffer);
        const safeTitle = (title || "music").replace(/[/\\?%*:|"<>]/g, "").slice(0, 80);

        await sock.sendMessage(from, {
          audio: finalBuffer,
          mimetype: "audio/mpeg",
          fileName: `${safeTitle}.mp3`,
          contextInfo: {
            externalAdReply: {
              title: title || safeTitle,
              body: `Channel: ${channel}${durationStr}`,
              thumbnailUrl: thumbnail,
              sourceUrl: videoUrl,
              mediaType: 1,
              showAdAttribution: true
            }
          }
        }, { quoted: raw });

        await react("✅");
        await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});

      } catch (e) {
        console.error("YouTube MP3 Error:", e.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to download YouTube audio. Error: ${e.message}`, edit: loadingMsg.key });
      }
    }
  }
];
