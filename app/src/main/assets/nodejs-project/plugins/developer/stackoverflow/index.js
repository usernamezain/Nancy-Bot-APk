const axios = require("axios");

module.exports = {
  name: "stackoverflow",
  aliases: ["sof", "stack"],
  category: "developer",
  description: "Search for coding solutions on StackOverflow.",
  usage: ".sof <query>",

  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
    const raw = m.raw || m;
    const query = args.join(" ");

    if (!query) {
      return sock.sendMessage(from, { 
        text: "👨‍💻 *StackOverflow Search*\n\n*Usage:*\n• `.sof <query>`\n\n*Example:* `.sof javascript array filter`" 
      }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    try {
      await react("⏳");

      const { data } = await axios.get(`https://api.stackexchange.com/2.3/search/advanced`, {
        params: {
          order: "desc",
          sort: "relevance",
          q: query,
          site: "stackoverflow",
          pagesize: 3
        }
      });

      if (!data.items || data.items.length === 0) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ No results found for "${query}".` }, { quoted: raw });
      }

      let text = `👨‍💻 *StackOverflow Results: "${query}"*\n\n`;

      data.items.forEach((item, index) => {
        const title = item.title
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">");
        text += `*${index + 1}. ${title}*\n`;
        text += `👀 Views: ${item.view_count} | ✅ Answered: ${item.is_answered ? "Yes" : "No"}\n`;
        text += `🔗 ${item.link}\n\n`;
      });

      await react("✅");
      await sock.sendMessage(from, { text: text.trim() }, { quoted: raw });

    } catch (error) {
      console.error("StackOverflow Command Error:", error.message);
      await react("❌");
      await sock.sendMessage(from, { text: "❌ Failed to search StackOverflow." }, { quoted: raw });
    }
  }
};
