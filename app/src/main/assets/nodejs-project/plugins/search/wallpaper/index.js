const axios = require("axios");
const sharp = require("sharp");

module.exports = {
  name: "wallpaper",
  aliases: ["wall", "wp"],
  category: "search",
  description: "Search HD Wallpapers. Rotate images using '--rotate' or 'rotate 90/180/270'. Select result index with a trailing number.",
  usage: ".wallpaper <query> [index] [--rotate | rotate 90/180/270]",
  example: ".wallpaper Goku 2 rotate 90",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
    const raw = m.raw || m;

    let fullInput = args.join(" ").trim();
    if (!fullInput) {
      return sock.sendMessage(from, {
        text: [
          "🖼️ *HD Wallpaper Search*",
          "",
          "*Usage:*",
          "  `.wallpaper <query>` — Get first result",
          "  `.wallpaper <query> <number>` — Get specific result",
          "  `.wallpaper <query> --rotate` — Rotate 90° clockwise for mobile",
          "  `.wallpaper <query> rotate 180` — Rotate 180°",
          "",
          "*Examples:*",
          "  `.wallpaper Goku` (Get first Goku wallpaper)",
          "  `.wallpaper Naruto 3` (Get 3rd Naruto wallpaper)",
          "  `.wallpaper Anime rotate 90` (Get 1st Anime wallpaper, rotated 90°)"
        ].join("\n")
      }, { quoted: raw });
    }

    // ── 1. Parse Rotation Flag & Angle ──────────────────────────────────────
    let rotateAngle = 0;
    const rotateRegex = /(?:--rotate|rotate\s*(\d+)|-r\s*(\d+)|-r)/i;
    const rotateMatch = fullInput.match(rotateRegex);
    if (rotateMatch) {
      rotateAngle = parseInt(rotateMatch[1] || rotateMatch[2]) || 90;
      fullInput = fullInput.replace(rotateRegex, "").trim();
    }

    // ── 2. Parse Result Index Suffix ─────────────────────────────────────────
    let resultIdx = 0;
    const indexRegex = /\s+(\d+)$/;
    const indexMatch = fullInput.match(indexRegex);
    if (indexMatch) {
      resultIdx = parseInt(indexMatch[1]) - 1;
      if (resultIdx < 0) resultIdx = 0;
      fullInput = fullInput.replace(indexRegex, "").trim();
    }

    const query = fullInput;
    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Immediate reaction feedback animation
    await react("⏳");

    try {
      const apikey = config.GIFTED_API_KEY || "gifted";
      const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";
      const apiUrl = `${apiBase}/api/search/wallpaper?apikey=${apikey}&query=${encodeURIComponent(query)}`;

      const { data } = await axios.get(apiUrl, { timeout: 15000 });

      if (data.status !== 200 || !data.results || data.results.length === 0) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ *No wallpapers found* for "${query}".` }, { quoted: raw });
      }

      const results = data.results;
      if (resultIdx >= results.length) {
        await react("❌");
        return sock.sendMessage(from, { 
          text: `❌ *Index out of range:* Only ${results.length} wallpapers available for "${query}". Try \`1\` to \`${results.length}\`.`
        }, { quoted: raw });
      }

      const wallpaperObj = results[resultIdx];
      const imageUrl = wallpaperObj.image?.[0] || wallpaperObj.image?.[1] || wallpaperObj.image?.[2];
      
      if (!imageUrl) {
        throw new Error("No image URLs found inside selected result.");
      }

      let imagePayload;
      let captionSuffix = "";

      if (rotateAngle > 0) {
        const normalizedAngle = Math.round(rotateAngle / 90) * 90;
        
        // Fetch raw image buffer
        const response = await axios.get(imageUrl, { responseType: "arraybuffer", timeout: 20000 });
        const buffer = Buffer.from(response.data);

        // Rotate with sharp (webp safe)
        imagePayload = await sharp(buffer)
          .rotate(normalizedAngle)
          .toBuffer();
          
        captionSuffix = `\n🔄 *Rotation:* ${normalizedAngle}°`;
      } else {
        imagePayload = { url: imageUrl };
      }

      const caption = [
        "🖼️ *乂 NANCY HD WALLPAPER 乂*",
        "",
        `🔍 *Query:* ${query}`,
        `🏷️ *Type:* ${wallpaperObj.type || "Artistic"}`,
        `📍 *Index:* ${resultIdx + 1}/${results.length}`,
        captionSuffix,
        "",
        `_Searched via ${config.BOT_NAME}_`
      ].join("\n").trim();

      await react("🖼️");

      await sock.sendMessage(from, {
        image: imagePayload,
        caption: caption
      }, { quoted: raw });

      await react("✅");

    } catch (error) {
      console.error("Wallpaper Search Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ *Wallpaper search failed:* ${error.message}` }, { quoted: raw });
    }
  }
};
