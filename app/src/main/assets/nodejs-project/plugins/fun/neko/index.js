// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Anime Images & Reactions (.neko)
//  Random anime images, waifus, and action GIFs. Powered by Nekos.best API.
//  Commands: .neko, .waifu, .hug, .pat, .kiss, etc.
// ─────────────────────────────────────────────────────────────────────────────

const { fetchBuffer, gifToMp4 } = require("../../../lib/utils");
const axios = require("axios");

const BASE_URL = "https://nekos.best/api/v2";
const USER_AGENT = "NancyBot/1.0.0 (https://github.com/usernamezain/Nancy-Bot)";

// List of all supported categories from Nekos.best API
const CATEGORIES = [
  "lurk", "shoot", "sleep", "clap", "shrug", "stare", "wave", "poke",
  "confused", "smile", "peck", "wink", "sip", "blush", "smug", "tickle",
  "yeet", "think", "highfive", "feed", "wag", "bite", "teehee", "shocked",
  "bleh", "bored", "nom", "nya", "yawn", "facepalm", "cuddle", "kick",
  "happy", "carry", "hug", "kabedon", "baka", "bonk", "pat", "angry",
  "spin", "shake", "run", "nod", "nope", "kiss", "dance", "punch",
  "handshake", "slap", "cry", "lappillow", "pout", "blowkiss", "handhold",
  "salute", "thumbsup", "laugh", "tableflip", "neko", "waifu", "husbando",
  "kitsune"
];

module.exports = {
  name: "neko",
  aliases: [
    "nekos", "waifu", "husbando", "kitsune",
    "hug", "pat", "kiss", "slap", "cuddle", 
    "wink", "dance", "cry", "blush", "feed", 
    "poke", "shrug", "bored", "smile", "smug", 
    "tickle", "yeet", "think", "highfive", "bite", 
    "shocked", "facepalm", "happy", "angry", "spin", "laugh"
  ],
  category: "fun",
  description: "Get random anime images, waifus, and reaction/action GIFs.",
  usage: ".neko [categories | search <query> | <category>]",
  example: ".neko hug",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Parse what command alias the user typed
    const cleanBody = m.body.trim().toLowerCase();
    const match = cleanBody.match(/^[^a-zA-Z0-9\s]+([a-zA-Z0-9]+)/);
    const enteredCmd = match ? match[1] : "neko";

    // ── Browse Categories: .neko categories ──
    if (args[0]?.toLowerCase() === "categories" || args[0]?.toLowerCase() === "cats") {
      await react("⏳");
      
      const imagesList = ["neko", "waifu", "husbando", "kitsune"];
      const gifsList = CATEGORIES.filter(c => !imagesList.includes(c));

      const listText =
        `🐱 *Nekos.best Supported Categories*\n\n` +
        `🖼️ *Images:*\n${imagesList.map(c => `• \`.neko ${c}\` or \`.${c}\``).join("\n")}\n\n` +
        `🎬 *Reaction GIFs:*\n${gifsList.map(c => `\`${c}\``).join(", ")}\n\n` +
        `💡 *Usage:* Type \`.neko <category>\` or trigger directly with \`.<category>\` (e.g. \`.hug\`)\n\n` +
        `— _Nancy Bot Platform | Powered by Mughal Dev_`;

      await react("✅");
      return sock.sendMessage(from, { text: listText }, { quoted: raw });
    }

    // ── Search metadata: .neko search <query> ──
    if (args[0]?.toLowerCase() === "search") {
      const query = args.slice(1).join(" ").trim();
      if (!query) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a search query.\nExample: \`.neko search John\`" }, { quoted: raw });
      }

      await react("⏳");
      const loading = await sock.sendMessage(from, { text: `🔎 *Searching Nekos database for: "${query}"...*` }, { quoted: raw });

      try {
        // Search GIFs first, if no results, search images
        let type = 2; // GIFs
        let res = await axios.get(`${BASE_URL}/search?query=${encodeURIComponent(query)}&type=${type}`, {
          headers: { "User-Agent": USER_AGENT },
          timeout: 15000
        });

        if (!res.data.results || res.data.results.length === 0) {
          type = 1; // Images
          res = await axios.get(`${BASE_URL}/search?query=${encodeURIComponent(query)}&type=${type}`, {
            headers: { "User-Agent": USER_AGENT },
            timeout: 15000
          });
        }

        if (!res.data.results || res.data.results.length === 0) {
          await react("❌");
          return sock.sendMessage(from, { text: `❌ No results found matching "${query}".`, edit: loading.key });
        }

        // Send a random matching result
        const result = res.data.results[Math.floor(Math.random() * res.data.results.length)];
        const isGif = result.url.toLowerCase().endsWith(".gif");
        const mediaBuffer = await fetchBuffer(result.url, {
          headers: { "User-Agent": USER_AGENT },
          timeout: 30000
        });

        let captionText = "";
        if (result.artist_name) {
          captionText = `🖼️ *Anime Search Image*\n` +
                      `🎨 *Artist:* ${result.artist_name}\n` +
                      `🔗 *Source:* ${result.source_url || "Unknown"}\n\n`;
        } else {
          captionText = `🎬 *Anime:* ${result.anime_name || "Generic Anime"}\n\n`;
        }
        captionText += `— _Nancy Bot Search_`;

        await react("✅");
        if (isGif) {
          const mp4Buffer = await gifToMp4(mediaBuffer);
          await sock.sendMessage(from, {
            video: mp4Buffer,
            gifPlayback: true,
            caption: captionText
          }, { quoted: raw });
        } else {
          await sock.sendMessage(from, {
            image: mediaBuffer,
            caption: captionText
          }, { quoted: raw });
        }
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});

      } catch (err) {
        console.error("[neko search] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Search request failed: ${err.message}`, edit: loading.key });
      }
      return;
    }

    // Determine target category
    let category = "neko"; // default fallback

    // If enteredCmd matches any category (e.g. they typed `.hug` or `.waifu`), use that as category
    if (CATEGORIES.includes(enteredCmd)) {
      category = enteredCmd;
    } 
    // Otherwise check if first argument is a valid category (e.g. `.neko hug`)
    else if (args[0] && CATEGORIES.includes(args[0].toLowerCase())) {
      category = args[0].toLowerCase();
    }

    await react("⏳");

    try {
      const res = await axios.get(`${BASE_URL}/${category}`, {
        headers: { "User-Agent": USER_AGENT },
        timeout: 15000
      });

      if (!res.data.results || res.data.results.length === 0) {
        throw new Error("Empty results returned from API.");
      }

      const result = res.data.results[0];
      const isGif = result.url.toLowerCase().endsWith(".gif");
      const mediaBuffer = await fetchBuffer(result.url, {
        headers: { "User-Agent": USER_AGENT },
        timeout: 30000
      });

      let captionText = "";
      if (result.artist_name) {
        captionText = `🖼️ *Random ${category.toUpperCase()}*\n` +
                    `🎨 *Artist:* ${result.artist_name}\n` +
                    `🔗 *Source:* ${result.source_url || "Unknown"}\n\n`;
      } else {
        const actionText = category.charAt(0).toUpperCase() + category.slice(1);
        captionText = `🎬 *Anime:* ${result.anime_name || "Generic Anime"}\n` +
                    `✨ *Action:* ${actionText}\n\n`;
      }
      captionText += `— _Nancy Bot Platform | Powered by Mughal Dev_`;

      await react(isGif ? "🎬" : "🖼️");

      if (isGif) {
        const mp4Buffer = await gifToMp4(mediaBuffer);
        await sock.sendMessage(from, {
          video: mp4Buffer,
          gifPlayback: true,
          caption: captionText
        }, { quoted: raw });
      } else {
        await sock.sendMessage(from, {
          image: mediaBuffer,
          caption: captionText
        }, { quoted: raw });
      }

    } catch (err) {
      console.error(`[neko] Failed to load ${category}:`, err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Failed to fetch random ${category}: ${err.message}` }, { quoted: raw });
    }
  }
};
