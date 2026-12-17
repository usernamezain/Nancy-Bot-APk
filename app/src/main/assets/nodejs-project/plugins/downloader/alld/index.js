// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Universal Downloader (.alld)
//  Combines local domain-based routing with local buffer downloads to bypass 403 blocks.
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const { Downloader: tiktokDownloader } = require("@tobyg74/tiktok-api-dl");
const { instagramGetUrl } = require("instagram-url-direct");
const getFBInfo = require("@renpwn/fb-downloader");
const ytdl = require("@distube/ytdl-core");
const btch = require("btch-downloader");
const { fetchBuffer } = require("../../../lib/utils");

module.exports = {
  name: "alld",
  aliases: ["alldl", "universal", "download"],
  category: "downloader",
  description: "Universal Downloader using local scraping routes to bypass CDN 403 firewalls.",
  usage: ".alld <url>",
  example: ".alld https://www.instagram.com/p/C2Uo9r9BLnF/",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url) {
      return sock.sendMessage(from, { 
        text: "❌ Please provide a supported video/media URL.\n\n*Usage:* `.alld <url>`\n*Supported:* YouTube, TikTok, Instagram, Facebook, Spotify, Snapchat, SoundCloud, CapCut, Pinterest." 
      }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "📥 *Analyzing link and selecting downloader route...*" }, { quoted: raw });

    try {
      // Route 1: TikTok (using local @tobyg74/tiktok-api-dl scraper + buffer fetch)
      if (url.includes("tiktok.com")) {
        await sock.sendMessage(from, { text: "📥 *Routing to local TikTok scraper...*", edit: loadingMsg.key });
        let response = await tiktokDownloader(url, { version: "v1" }).catch(() => ({ status: "error" }));
        if (!response || response.status === "error") response = await tiktokDownloader(url, { version: "v2" }).catch(() => ({ status: "error" }));
        if (!response || response.status === "error") response = await tiktokDownloader(url, { version: "v3" }).catch(() => ({ status: "error" }));
        
        if (response && response.status !== "error" && response.result) {
          const result = response.result;
          const author = result.author?.nickname || "Unknown Creator";
          if (result.type === "image" && result.images && result.images.length > 0) {
            await sock.sendMessage(from, { text: `📸 *TikTok Slideshow Found* (${result.images.length} images). Sending slides...` }, { quoted: raw });
            for (let i = 0; i < result.images.length; i++) {
              const imgBuffer = await fetchBuffer(result.images[i]);
              await sock.sendMessage(from, { 
                image: imgBuffer, 
                caption: `📸 *Slide ${i + 1}/${result.images.length}*\n👤 *Creator:* ${author}` 
              }, { quoted: raw });
            }
          } else {
            const videoUrl = result.video?.playAddr?.[0] || result.video?.downloadAddr?.[0] || result.direct || result.videoHD || result.videoSD;
            const videoBuffer = await fetchBuffer(videoUrl);
            await sock.sendMessage(from, { 
              video: videoBuffer, 
              caption: `👤 *Creator:* ${author}\n📝 *Description:* ${result.desc || ""}\n\n_Nancy Bot_` 
            }, { quoted: raw });
          }
          await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
          await react("✅");
          return;
        }
      }

      // Route 2: Instagram (using btch-downloader igdl + buffer fetch)
      if (url.includes("instagram.com")) {
        await sock.sendMessage(from, { text: "📥 *Routing to local Instagram scraper...*", edit: loadingMsg.key });
        
        // Try btch-downloader igdl first (highly robust, returns proxies)
        let instagramData = await btch.igdl(url).catch(() => null);
        if (instagramData && instagramData.status && instagramData.result && instagramData.result.length > 0) {
          await sock.sendMessage(from, { text: "✅ *Media Found!* Downloading & sending files...", edit: loadingMsg.key });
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
            
            if (isVideo) {
              await sock.sendMessage(from, { video: mediaBuffer, caption: i === 0 ? `✅ *Instagram Reels Downloaded*\n\n_Nancy Bot_` : "" }, { quoted: raw });
            } else {
              await sock.sendMessage(from, { image: mediaBuffer, caption: i === 0 ? `✅ *Instagram Image Downloaded*\n\n_Nancy Bot_` : "" }, { quoted: raw });
            }
          }
          await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
          await react("✅");
          return;
        }
        
        // Fallback: instagram-url-direct
        const data = await instagramGetUrl(url).catch(() => null);
        if (data && data.url_list && data.url_list.length > 0) {
          const caption = `👤 *User:* @${data.post_info?.owner_username || "Unknown"}\n📝 *Caption:* ${data.post_info?.caption || ""}\n\n_Nancy Bot_`;
          for (let i = 0; i < data.url_list.length; i++) {
            const mediaUrl = data.url_list[i];
            const details = data.media_details?.[i] || {};
            const isVideo = details.type === "video" || mediaUrl.includes(".mp4");
            const mediaBuffer = await fetchBuffer(mediaUrl);
            
            if (isVideo) {
              await sock.sendMessage(from, { video: mediaBuffer, caption: i === 0 ? caption : "" }, { quoted: raw });
            } else {
              await sock.sendMessage(from, { image: mediaBuffer, caption: i === 0 ? caption : "" }, { quoted: raw });
            }
          }
          await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
          await react("✅");
          return;
        }
      }

      // Route 3: YouTube (Gifted savetubemp4 -> btch -> ytdl-core)
      if (url.includes("youtube.com") || url.includes("youtu.be")) {
        await sock.sendMessage(from, { text: "📥 *Routing to YouTube downloader...*", edit: loadingMsg.key });
        const apikey = config.GIFTED_API_KEY || "gifted";
        const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";

        let videoBuffer = null;
        let title = "YouTube Video";

        // 3a. Gifted savetubemp4
        try {
          const res = await axios.get(`${apiBase}/api/download/savetubemp4?apikey=${apikey}&url=${encodeURIComponent(url)}`, { timeout: 15000 });
          if (res.data?.success && res.data?.result?.download_url) {
            title = res.data.result.title || title;
            const { data } = await axios.get(res.data.result.download_url, {
              responseType: "arraybuffer",
              timeout: 60000,
              headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
            });
            videoBuffer = Buffer.from(data);
          }
        } catch (err) {
          console.warn("[alld] Gifted savetubemp4 failed:", err.message);
        }

        // 3b. btch-downloader fallback
        if (!videoBuffer) {
          try {
            const btch = require("btch-downloader");
            const dlRes = await btch.youtube(url);
            if (dlRes && dlRes.status && dlRes.mp4) {
              videoBuffer = await fetchBuffer(dlRes.mp4);
              title = dlRes.title || title;
            }
          } catch (btchErr) {
            console.warn("[alld] btch.youtube fallback failed:", btchErr.message);
          }
        }

        // 3c. ytdl-core fallback
        if (!videoBuffer) {
          try {
            const info = await ytdl.getInfo(url);
            const formats = ytdl.filterFormats(info.formats, "audioandvideo");
            const bestFormat = formats.find(f => f.container === "mp4") || formats[0];
            if (bestFormat?.url) {
              videoBuffer = await fetchBuffer(bestFormat.url);
              title = info.videoDetails?.title || title;
            }
          } catch (ytdlErr) {
            console.warn("[alld] ytdl-core fallback failed:", ytdlErr.message);
          }
        }

        if (videoBuffer) {
          await sock.sendMessage(from, {
            video: videoBuffer,
            caption: `🎥 *YouTube Video:* ${title}\n\n_Nancy Bot_`
          }, { quoted: raw });
          await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
          await react("✅");
          return;
        }
      }

      // Route 4: Facebook (using local @renpwn/fb-downloader + buffer fetch)
      if (url.includes("facebook.com") || url.includes("fb.com") || url.includes("fb.watch")) {
        await sock.sendMessage(from, { text: "📥 *Routing to local Facebook scraper...*", edit: loadingMsg.key });
        const result = await getFBInfo(url);
        const downloadUrl = result.hd || result.sd;
        if (downloadUrl) {
          const videoBuffer = await fetchBuffer(downloadUrl);
          await sock.sendMessage(from, {
            video: videoBuffer,
            caption: `🎥 *Facebook Video:* ${result.title || "No Title"}\n\n_Nancy Bot_`
          }, { quoted: raw });
          await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
          await react("✅");
          return;
        }
      }

      // Route 5: Spotify (using Spotify oEmbed + YouTube scraper + buffer fetch)
      if (url.includes("spotify.com")) {
        await sock.sendMessage(from, { text: "📥 *Routing to Spotify oEmbed + YouTube engine...*", edit: loadingMsg.key });
        const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
        const { data: oembedData } = await axios.get(oembedUrl);
        const searchQuery = `${oembedData.title} - ${oembedData.author_name} audio`;
        
        const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;
        const { data: ytSearchHtml } = await axios.get(youtubeSearchUrl);
        const videoIdMatch = ytSearchHtml.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
        if (videoIdMatch) {
          const ytUrl = `https://www.youtube.com/watch?v=${videoIdMatch[1]}`;
          const info = await ytdl.getInfo(ytUrl);
          const bestAudio = ytdl.chooseFormat(info.formats, { filter: "audioonly", quality: "highestaudio" });
          if (bestAudio) {
            const audioBuffer = await fetchBuffer(bestAudio.url);
            await sock.sendMessage(from, {
              audio: audioBuffer,
              mimetype: "audio/mpeg",
              fileName: `${oembedData.title} - ${oembedData.author_name}.mp3`
            }, { quoted: raw });
            await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
            await react("✅");
            return;
          }
        }
      }

      // Route 6: Snapchat (Custom SSR JSON Scraper + buffer fetch)
      if (url.includes("snapchat.com")) {
        await sock.sendMessage(from, { text: "📥 *Routing to local Snapchat Spotlight scraper...*", edit: loadingMsg.key });
        
        const snapPage = await axios.get(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          }
        });
        const html = snapPage.data;
        const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([^<]+)<\/script>/);
        let mediaUrl = null;
        let snapTitle = "Snapchat Spotlight Video";
        
        if (match) {
          const json = JSON.parse(match[1]);
          const feed = json.props?.pageProps?.spotlightFeed?.spotlightStories || [];
          if (feed.length > 0) {
            const snap = feed[0]?.story?.snapList?.[0];
            mediaUrl = snap?.snapUrls?.mediaUrl || feed[0]?.metadata?.videoMetadata?.contentUrl;
            snapTitle = feed[0]?.metadata?.videoMetadata?.description || feed[0]?.metadata?.videoMetadata?.name || snapTitle;
          }
        }
        
        if (!mediaUrl) {
          const fallbackMatch = html.match(/"mediaUrl":"(https:\/\/[^"]+)"/);
          if (fallbackMatch) mediaUrl = fallbackMatch[1];
        }
        
        if (mediaUrl) {
          const videoBuffer = await fetchBuffer(mediaUrl, {
            headers: {
              "Referer": "https://www.snapchat.com/"
            }
          });
          await sock.sendMessage(from, {
            video: videoBuffer,
            caption: `👻 *Snapchat Video:* ${snapTitle}\n\n_Nancy Bot_`
          }, { quoted: raw });
          await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
          await react("✅");
          return;
        }
      }

      // Route 7: SoundCloud (using btch-downloader + buffer fetch)
      if (url.includes("soundcloud.com")) {
        await sock.sendMessage(from, { text: "📥 *Routing to local SoundCloud scraper...*", edit: loadingMsg.key });
        const scResult = await btch.soundcloud(url);
        if (scResult && scResult.status && scResult.result) {
          const track = scResult.result;
          const downloadUrl = track.downloadMp3 || track.audio || track.url;
          if (downloadUrl) {
            const audioBuffer = await fetchBuffer(downloadUrl);
            await sock.sendMessage(from, {
              audio: audioBuffer,
              mimetype: "audio/mpeg",
              fileName: `${track.title || "SoundCloud Track"}.mp3`,
              contextInfo: {
                externalAdReply: {
                  title: track.title || "SoundCloud Track",
                  body: "SoundCloud Audio",
                  thumbnailUrl: track.thumbnail || "",
                  sourceUrl: url,
                  mediaType: 1,
                  showAdAttribution: true
                }
              }
            }, { quoted: raw });
            await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
            await react("✅");
            return;
          }
        }
      }

      // Route 8: Pinterest (using btch-downloader + buffer fetch)
      if (url.includes("pinterest.com") || url.includes("pin.it")) {
        await sock.sendMessage(from, { text: "📥 *Routing to Pinterest scraper...*", edit: loadingMsg.key });
        const pinResult = await btch.pinterest(url);
        if (pinResult && pinResult.status && pinResult.result?.result) {
          const pin = pinResult.result.result;
          const videoUrl = pin.videos?.orig?.url || pin.video_url;
          const imageUrl = pin.images?.orig?.url || pin.image;
          const downloadUrl = videoUrl || imageUrl;
          
          if (downloadUrl) {
            const mediaBuffer = await fetchBuffer(downloadUrl);
            const isVideo = !!videoUrl;
            
            if (isVideo) {
              await sock.sendMessage(from, {
                video: mediaBuffer,
                caption: `📌 *Pinterest Video:* ${pin.description || "No Description"}\n\n_Nancy Bot_`
              }, { quoted: raw });
            } else {
              await sock.sendMessage(from, {
                image: mediaBuffer,
                caption: `📌 *Pinterest Image:* ${pin.description || "No Description"}\n\n_Nancy Bot_`
              }, { quoted: raw });
            }
            await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
            await react("✅");
            return;
          }
        }
      }

      // Route 9: CapCut (using btch-downloader + buffer fetch)
      if (url.includes("capcut.com")) {
        await sock.sendMessage(from, { text: "📥 *Routing to CapCut scraper...*", edit: loadingMsg.key });
        const ccResult = await btch.capcut(url);
        if (ccResult && ccResult.status && ccResult.originalVideoUrl) {
          const videoBuffer = await fetchBuffer(ccResult.originalVideoUrl);
          await sock.sendMessage(from, {
            video: videoBuffer,
            caption: `🎥 *CapCut Template:* ${ccResult.title || "No Title"}\n👤 *Author:* ${ccResult.authorName || "Unknown"}\n\n_Nancy Bot_`
          }, { quoted: raw });
          await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
          await react("✅");
          return;
        }
      }

      throw new Error("UNSUPPORTED_OR_API_DOWN");

    } catch (error) {
      console.error("Universal Downloader Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { 
        text: `❌ *Universal Downloader Failed:* We couldn't download this media.\n\n*Error:* ${error.message}\n*Tip:* Make sure the link is public and valid, or run direct commands like \`.instagram\`, \`.tiktok\`, \`.pinterest\`, or \`.facebook\`.`,
        edit: loadingMsg.key
      }, { quoted: raw });
    }
  }
};
