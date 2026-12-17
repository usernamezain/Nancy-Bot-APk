const axios = require("axios");

module.exports = {
  name: "image",
  aliases: ["img", "googleimage"],
  category: "search",
  description: "Search for images using GiftedTech Google Image Search API.",
  usage: ".image [count] <query>",
  example: ".image 3 cute cats",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
    const raw = m.raw || m;

    let limit = 5; // Default image count
    let query = "";

    const arg0 = args[0];
    if (arg0 && !isNaN(arg0)) {
      limit = parseInt(arg0);
      query = args.slice(1).join(" ").trim();
    } else {
      query = args.join(" ").trim();
    }

    // Limit count to safe range [1, 10]
    if (limit > 10) limit = 10;
    if (limit < 1) limit = 1;

    if (!query) {
      return sock.sendMessage(from, {
        text: `🖼️ *Google Image Search*\n\n*Usage:* \`${this.usage}\`\n*Example:* \`${this.example}\` (Sends 3 image results, max 10)`
      }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const progressMsg = await sock.sendMessage(from, { text: `🔍 *Searching images for:* "${query}" (Requested: ${limit})...` }, { quoted: raw });

    try {
      const apikey = config.GIFTED_API_KEY || "gifted";
      const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";
      const apiUrl = `${apiBase}/api/search/googleimage?apikey=${apikey}&query=${encodeURIComponent(query)}`;

      const { data } = await axios.get(apiUrl, { timeout: 15000 });

      if (data.status !== 200 || !data.results || data.results.length === 0) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ *No images found* for "${query}". Try a different term.`, edit: progressMsg.key });
      }

      // Filter out empty items
      const urls = data.results.filter(url => url && url.startsWith("http"));
      if (urls.length === 0) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ *No valid image links found* for "${query}".`, edit: progressMsg.key });
      }

      const countToSend = Math.min(urls.length, limit);
      let successCount = 0;

      for (let i = 0; i < countToSend; i++) {
        try {
          const imageUrl = urls[i];
          await sock.sendMessage(from, {
            image: { url: imageUrl },
            caption: `*乂 IMAGE RESULT ${i + 1}/${countToSend} 乂*\n\n🔍 *Query:* ${query}\n\n_Searched via ${config.BOT_NAME}_`
          }, { quoted: raw });
          successCount++;
          // Small delay between sends to prevent trigger block
          await new Promise(r => setTimeout(r, 1000));
        } catch (e) {
          console.error("Failed to send image result:", e.message);
        }
      }

      if (successCount > 0) {
        await react("✅");
        await sock.sendMessage(from, { delete: progressMsg.key }).catch(() => {});
      } else {
        await react("❌");
        await sock.sendMessage(from, { text: "❌ Failed to send any of the retrieved image links to chat.", edit: progressMsg.key });
      }

    } catch (error) {
      console.error("Image Search Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ *Image search failed:* ${error.message}`, edit: progressMsg.key });
    }
  }
};
