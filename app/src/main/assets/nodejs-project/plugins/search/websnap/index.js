// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — WebSnap (Website Screenshot Capture)
//  Uses the AHM7xMakki websnap API with a robust full-page Microlink fallback.
// ─────────────────────────────────────────────────────────────────────────────

const { fetchBuffer } = require("../../../lib/utils");

module.exports = {
  name: "websnap",
  aliases: ["ss", "screenshot", "wsnap", "webshot"],
  category: "search",
  description: "Capture a full-page screenshot of any website URL.",
  usage: ".websnap <url>",
  example: ".websnap https://github.com",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    let url = args[0];

    if (!url) {
      return sock.sendMessage(from, { 
        text: "❌ Please provide a website URL.\n\n*Usage:* `.websnap <url>`\n*Example:* `.websnap https://github.com`" 
      }, { quoted: raw });
    }

    // Add protocol if missing
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      url = "https://" + url;
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { 
      text: `📸 *Initializing snapshot capture for:* ${url}\n_Please wait, rendering the full webpage..._` 
    }, { quoted: raw });

    try {
      const baseApi = process.env.AHM7XMAKKI_API_BASE || "https://ahm7xmakki.com/api";
      const ahmUrl = `${baseApi}/websnap?url=${encodeURIComponent(url)}&full=true`;
      let imageBuffer = null;
      let usedFallback = false;

      // Try primary AHM7xMakki API
      try {
        imageBuffer = await fetchBuffer(ahmUrl);
      } catch (err) {
        console.warn("AHM7xMakki websnap failed, trying fallback:", err.message);
        // Fallback to Microlink with fullPage option enabled
        const fallbackUrl = `https://api.microlink.io?url=${encodeURIComponent(url)}&screenshot=true&fullPage=true&embed=screenshot.url`;
        imageBuffer = await fetchBuffer(fallbackUrl);
        usedFallback = true;
      }

      if (!imageBuffer || imageBuffer.length < 1000) {
        throw new Error("Invalid image buffer returned.");
      }

      await sock.sendMessage(from, { text: "✅ *Capture successful!* Rendering output image...", edit: loadingMsg.key });
      await react("📸");

      const caption = `📸 *Webpage Screenshot*\n🔗 *URL:* ${url}\n🛠️ *Engine:* ${usedFallback ? "Microlink (Full Page)" : "AHM7xMakki websnap"}\n\n_Nancy Bot_`;

      await sock.sendMessage(from, {
        image: imageBuffer,
        caption
      }, { quoted: raw });

      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
      await react("✅");

    } catch (error) {
      console.error("Websnap Downloader Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { 
        text: `❌ *Snapshot Failed:* We couldn't capture this webpage. Ensure the URL is valid and accessible.\n\n*Error:* ${error.message}`,
        edit: loadingMsg.key
      }, { quoted: raw });
    }
  }
};
