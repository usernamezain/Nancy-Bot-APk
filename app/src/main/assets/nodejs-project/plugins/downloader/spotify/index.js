// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Spotify Downloader (API-Free & Robust)
//  Retrieves track details from Spotify oEmbed (with HTML Next.js fallback),
//  searches YouTube using btch-downloader (with HTML search fallback),
//  downloads direct MP3 using btch-downloader (with ytdl-core fallback),
//  and sends the track to chat.
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const ytdl = require("@distube/ytdl-core");
const btch = require("btch-downloader");
const { fetchBuffer } = require("../../../lib/utils");

module.exports = {
  name: "spotify",
  aliases: ["spotifydl", "sp", "spot"],
  category: "downloader",
  description: "Download songs from Spotify without API keys.",
  usage: ".spotify <url>",
  example: ".spotify https://open.spotify.com/track/7MXVkk9YMctZqd1Srtv4MB",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url || !url.includes("spotify.com")) {
      return sock.sendMessage(from, { text: "❌ Please provide a valid Spotify track URL.\n\n*Usage:* `.spotify <url>`" }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "🎧 *Fetching Spotify metadata...*" }, { quoted: raw });

    try {
      // 1. Fetch metadata via Spotify oEmbed or Next.js embed page fallback
      let trackTitle = "";
      let artistName = "Unknown Artist";
      let thumbnailUrl = "";

      try {
        const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
        const { data: oembedData } = await axios.get(oembedUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36"
          }
        });
        if (oembedData && oembedData.title) {
          trackTitle = oembedData.title;
          artistName = oembedData.author_name || "Unknown Artist";
          thumbnailUrl = oembedData.thumbnail_url || "";
        }
      } catch (oembedErr) {
        console.warn("[spotify] oEmbed failed, trying embed page scraping fallback:", oembedErr.message);
        
        // Fallback: parse __NEXT_DATA__ from open.spotify.com/embed/track/{id}
        const trackIdMatch = url.match(/track\/([a-zA-Z0-9]{22})/);
        if (trackIdMatch) {
          const trackId = trackIdMatch[1];
          const embedUrl = `https://open.spotify.com/embed/track/${trackId}`;
          const { data: embedHtml } = await axios.get(embedUrl, {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36"
            }
          });
          const nextDataMatch = embedHtml.match(/<script id="__NEXT_DATA__" type="application\/json">([^<]+)<\/script>/);
          if (nextDataMatch) {
            const nextData = JSON.parse(nextDataMatch[1]);
            const entity = nextData.props?.pageProps?.state?.data?.entity;
            if (entity) {
              trackTitle = entity.name || entity.title || "";
              artistName = entity.artists?.[0]?.name || "Unknown Artist";
              thumbnailUrl = entity.visualIdentity?.image?.[0]?.url || "";
            }
          }
        }
      }

      if (!trackTitle) {
        throw new Error("Failed to resolve Spotify track metadata (both oEmbed and scrape fallback failed).");
      }

      const searchQuery = `${trackTitle} - ${artistName} audio`;
      await sock.sendMessage(from, { text: `🔍 *Metadata found:* _${trackTitle}_ by _${artistName}_\n🔎 Searching audio match on YouTube...`, edit: loadingMsg.key });
      await react("🔍");

      // 2. Find YouTube Match (Primary: btch.yts | Fallback: HTML Scraper)
      let videoId = null;
      let videoUrl = null;

      try {
        const searchRes = await btch.yts(searchQuery);
        if (searchRes && searchRes.status && searchRes.result && searchRes.result.all) {
          const videos = searchRes.result.all.filter(item => item.type === "video");
          if (videos.length > 0) {
            videoId = videos[0].videoId;
            videoUrl = videos[0].url;
          }
        }
      } catch (searchErr) {
        console.warn("[spotify] btch.yts failed, falling back to HTML scraper:", searchErr.message);
      }

      if (!videoId) {
        // Fallback: Scrape YouTube search results HTML
        const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;
        const { data: ytSearchHtml } = await axios.get(youtubeSearchUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
          }
        });
        const videoIdMatch = ytSearchHtml.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
        videoId = videoIdMatch ? videoIdMatch[1] : null;
        videoUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : null;
      }

      if (!videoUrl) {
        throw new Error("Could not find a matching video on YouTube.");
      }

      await sock.sendMessage(from, { text: `🎵 *Audio match found!* Downloading track...`, edit: loadingMsg.key });
      await react("📥");

      // 3. Download Audio (Primary: Gifted savetubemp3 | Secondary: btch-downloader | Fallback: ytdl-core)
      let audioBuffer = null;
      let successMethod = "";

      const apikey = config.GIFTED_API_KEY || "gifted";
      const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";

      // 3a. Gifted savetubemp3
      try {
        const dlRes = await axios.get(`${apiBase}/api/download/savetubemp3?apikey=${apikey}&url=${encodeURIComponent(videoUrl)}`, { timeout: 15000 });
        if (dlRes.data?.success && dlRes.data?.result?.download_url) {
          const { data } = await axios.get(dlRes.data.result.download_url, {
            responseType: "arraybuffer",
            timeout: 60000,
            headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
          });
          audioBuffer = Buffer.from(data);
          successMethod = "gifted-savetube";
        }
      } catch (err) {
        console.warn("[spotify] Gifted savetubemp3 failed, trying btch fallback:", err.message);
      }

      // 3b. btch-downloader
      if (!audioBuffer) {
        try {
          const downloadRes = await btch.youtube(videoUrl);
          if (downloadRes && downloadRes.status && downloadRes.mp3) {
            audioBuffer = await fetchBuffer(downloadRes.mp3);
            successMethod = "btch";
          }
        } catch (dlErr) {
          console.warn("[spotify] btch.youtube download failed, falling back to ytdl-core:", dlErr.message);
        }
      }

      // 3c. Fallback: ytdl-core
      if (!audioBuffer) {
        try {
          const info = await ytdl.getInfo(videoUrl);
          const bestAudio = ytdl.chooseFormat(info.formats, { filter: "audioonly", quality: "highestaudio" });
          if (bestAudio?.url) {
            audioBuffer = await fetchBuffer(bestAudio.url);
            successMethod = "ytdl";
          }
        } catch (ytdlErr) {
          console.warn("[spotify] ytdl-core fallback failed:", ytdlErr.message);
        }
      }

      if (!audioBuffer || audioBuffer.length === 0) {
        throw new Error("Downloaded audio file is empty.");
      }

      await sock.sendMessage(from, { text: "✅ *Audio downloaded!* Sending MP3...", edit: loadingMsg.key });
      await react("🎵");

      // 4. Send audio file to WhatsApp
      await sock.sendMessage(from, {
        audio: audioBuffer,
        mimetype: "audio/mpeg",
        fileName: `${trackTitle} - ${artistName}.mp3`,
        contextInfo: {
          externalAdReply: {
            title: trackTitle,
            body: `Artist: ${artistName}`,
            thumbnailUrl: thumbnailUrl,
            sourceUrl: url,
            mediaType: 1,
            showAdAttribution: true
          }
        }
      }, { quoted: raw });

      await react("✅");
      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});

    } catch (error) {
      console.error("Spotify Downloader Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { 
        text: `❌ *Spotify Download Failed:* ${error.message || "We couldn't download this song. Ensure the link is public and refers to a single track."}`,
        edit: loadingMsg.key
      });
    }
  }
};
