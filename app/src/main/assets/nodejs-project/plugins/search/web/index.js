// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Search Plugins
//  wikipedia, sodeom/web search, image search
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const wiki = require("wikijs").default;

// ── Wikipedia ─────────────────────────────────────────────────────────────
const wikiPlugin = {
  name: "wikipedia",
  aliases: ["wiki"],
  category: "search",
  description: "Search for information on Wikipedia.",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    let query = args.join(" ");
    const ephem = raw.message?.ephemeralMessage ? raw.message.ephemeralMessage.message : raw.message;
    const quotedText = ephem?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
      ephem?.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text;
    if (!query && quotedText) query = quotedText;

    if (!query) {
      return sock.sendMessage(from, {
        text: "📚 *Wikipedia Search*\n\n*Usage:* `.wiki <query>` or reply to a message with `.wiki`\n*Example:* `.wiki Javascript`"
      }, { quoted: raw });
    }

    try {
      await sock.sendMessage(from, { react: { text: "🔍", key: raw.key } });
      await sock.sendMessage(from, { text: `🔎 Searching Wikipedia for: *${query}*...` }, { quoted: raw });

      const page = await wiki().page(query);
      const summary = await page.summary();
      const url = page.url();

      let response = `*📚 Wikipedia: ${query.toUpperCase()}*\n\n`;
      response += `${summary.substring(0, 2000)}`;
      if (summary.length > 2000) response += "...";
      response += `\n\n🔗 *Full Article:* ${url}`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text: response }, { quoted: raw });
    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ *Page not found:* Couldn't find a Wikipedia entry for that topic." }, { quoted: raw });
    }
  }
};

// ── Sodeom Web Search ─────────────────────────────────────────────────────
const sodeomPlugin = {
  name: "search",
  aliases: ["google", "find", "sodeom", "websearch"],
  category: "search",
  description: "Search the web using Sodeom.",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const query = args.join(" ");
    if (!query) {
      return sock.sendMessage(from, {
        text: "🔍 *Web Search*\n\n*Usage:* `.search <query>`\n*Example:* `.search latest AI news`"
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "🔍 *Searching the web...*" }, { quoted: raw });
    const frames = ["📡 [■□□□□□□□□□]", "📡 [■■■□□□□□□□]", "📡 [■■■■■■□□□□]", "📡 [■■■■■■■■■□]", "✅ *Done!*"];

    const animate = async () => {
      for (let i = 0; i < frames.length - 1; i++) {
        await new Promise(r => setTimeout(r, 400));
        await sock.sendMessage(from, { text: frames[i], edit: loadingMsg.key });
      }
    };
    animate();

    try {
      await sock.sendMessage(from, { react: { text: "🔍", key: raw.key } });

      const { data } = await axios.get("https://sodeom.com/api/search", {
        params: { q: query, page: 1 },
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
        timeout: 15000
      });

      await sock.sendMessage(from, { text: frames[frames.length - 1], edit: loadingMsg.key });

      let results = [];
      if (Array.isArray(data)) results = data;
      else if (data.results && Array.isArray(data.results)) results = data.results;
      else if (data.data && Array.isArray(data.data)) results = data.data;

      if (!results || results.length === 0) {
        await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
        return sock.sendMessage(from, { text: `❌ No results found for "${query}".` }, { quoted: raw });
      }

      const topResults = results.slice(0, 5);
      let text = `*乂 SEARCH RESULTS 乂*\n\n🔍 *Query:* ${query}\n\n`;
      topResults.forEach((res, index) => {
        const title = res.title || res.header || "No Title";
        const link = res.url || res.link || "#";
        const desc = res.description || res.snippet || res.body || "";
        text += `*${index + 1}. ${title.toUpperCase()}*\n`;
        if (desc) text += `_${desc.slice(0, 150)}${desc.length > 150 ? "..." : ""}_\n`;
        text += `🔗 ${link}\n\n`;
      });

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text }, { quoted: raw });

    } catch (error) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to fetch results. The service might be temporarily unavailable.", edit: loadingMsg.key });
    }
  }
};

module.exports = [wikiPlugin, sodeomPlugin];
