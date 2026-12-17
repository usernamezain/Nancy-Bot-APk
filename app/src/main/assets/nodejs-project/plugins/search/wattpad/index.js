const axios = require("axios");

module.exports = {
  name: "wattpad",
  aliases: ["wpsearch", "watt"],
  category: "search",
  description: "Search for stories on Wattpad.",
  usage: ".wattpad <query>",
  example: ".wattpad Harry Potter",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
    const raw = m.raw || m;
    const query = args.join(" ").trim();

    if (!query) {
      return sock.sendMessage(from, { 
        text: "📚 *Wattpad Search*\n\n*Usage:* `.wattpad <query>`\n*Example:* `.wattpad romance`" 
      }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Immediate reaction feedback animation
    await react("⏳");

    try {
      const apikey = config.GIFTED_API_KEY || "gifted";
      const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";
      const apiUrl = `${apiBase}/api/search/wattpad?apikey=${apikey}&query=${encodeURIComponent(query)}`;

      const { data } = await axios.get(apiUrl, { timeout: 15000 });

      if (data.status !== 200 || !data.results || data.results.length === 0) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ *No stories found* for "${query}".` }, { quoted: raw });
      }

      await react("📚");

      let text = `📚 *乂 WATTPAD STORY SEARCH 乂*\n\n🔍 *Query:* "${query}"\n\n`;

      data.results.slice(0, 10).forEach((item, index) => {
        // Wattpad API returns title spelled as "tittle"
        const title = item.tittle || item.title || "Untitled Story";
        text += `*${index + 1}. ${title}*\n`;
        text += `👀 *Reads:* ${item.reads || "0"} | ❤️ *Likes:* ${item.likes || "0"}\n`;
        text += `🔗 *Link:* ${item.link}\n\n`;
      });

      text += `— _Searched via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { text: text.trim() }, { quoted: raw });
      await react("✅");

    } catch (error) {
      console.error("Wattpad Search Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ *Wattpad search failed:* ${error.message}` }, { quoted: raw });
    }
  }
};
