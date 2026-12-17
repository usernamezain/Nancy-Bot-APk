// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Cross Universe TCG Encyclopedia (.cu)
//  Query cards, details, and artwork from the Cross Universe card game universe.
//  Powered by Cross Universe API.
//  Commands: .cu, .cuniverse, .crossuniverse
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const { fetchBuffer } = require("../../lib/utils");

const BASE_URL = "https://crossuniverse.net";

// Helper to format string values cleanly
const cleanVal = (val) => val || "None";

module.exports = {
  name: "cuniverse",
  aliases: ["cu", "crossuniverse"],
  category: "fun",
  description: "Search and lookup cards, details, and artwork from Cross Universe TCG.",
  usage: ".cu [card <id|name> | image <id|name> | search <query>] [--ja]",
  example: ".cu card Pandemic Rat",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Parse language flag
    let lang = "en";
    const jaIdx = args.findIndex(arg => arg === "--ja" || arg === "-ja" || arg === "--japanese");
    if (jaIdx !== -1) {
      lang = "ja";
      args.splice(jaIdx, 1);
    }

    // ── Main Menu: .cu (no args) ──
    if (args.length === 0) {
      const menuText =
        `🃏 *CROSS UNIVERSE CARD DATABASE* 🃏\n\n` +
        `Search and query cards from the Cross Universe Trading Card Game!\n\n` +
        `*Commands:*\n` +
        `• \`.cu card <id|name>\` — Lookup card details (e.g. \`.cu card U00107\` or \`.cu card Pandemic Rat\`)\n` +
        `• \`.cu image <id|name>\` — Retrieve card illustration (e.g. \`.cu image S00028\`)\n` +
        `• \`.cu search <query>\` — Search cards by name or keyword\n\n` +
        `💡 *Japanese Support:* Add \`--ja\` to any command to retrieve Japanese data/images (e.g. \`.cu card U00107 --ja\`)\n\n` +
        `— _Nancy Bot Platform | Powered by Psychpsyo_`;
      return sock.sendMessage(from, { text: menuText }, { quoted: raw });
    }

    const subCommand = args[0].toLowerCase();
    const query = args.slice(1).join(" ").trim();

    if (!["card", "image", "art", "search"].includes(subCommand)) {
      return sock.sendMessage(from, { text: "⚠️ Invalid option. Use: \`.cu card\`, \`.cu image\`, or \`.cu search\`." }, { quoted: raw });
    }

    if (!query) {
      return sock.sendMessage(from, { text: `⚠️ Please specify a card ID, name, or search query.\nExample: \`.cu ${subCommand} Pandemic Rat\`` }, { quoted: raw });
    }

    await react("⏳");
    const displayType = subCommand === "card" ? "Details" : subCommand === "image" ? "Image" : "Search";
    const loading = await sock.sendMessage(from, { text: `🃏 *Searching Cross Universe ${displayType} for: "${query}"...*` }, { quoted: raw });

    try {
      let cardData = null;
      let extraMatches = [];

      // Determine if query is direct ID lookup (letter followed by numbers, e.g. U00107, I00001, S00028)
      // Strips leading "CU" if user provided it
      const cleanQuery = query.replace(/^cu/i, "");
      const isId = /^[a-zA-Z]\d+$/.test(cleanQuery);

      if (isId) {
        // Direct ID lookup
        const res = await axios.get(`${BASE_URL}/cardInfo/?lang=${lang}&cardID=${cleanQuery}`, { timeout: 15000 });
        cardData = res.data;
      } else {
        // Search by name
        const res = await axios.post(`${BASE_URL}/cardInfo`, {
          name: query,
          language: lang
        }, {
          headers: { "Content-Type": "application/json" },
          timeout: 15000
        });

        if (res.data && res.data.length > 0) {
          cardData = res.data[0];
          if (res.data.length > 1) {
            extraMatches = res.data.slice(1, 11); // Limit extra results to 10
          }
        }
      }

      if (!cardData) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ No matching card found for "${query}" in language "${lang === "en" ? "English" : "Japanese"}".`, edit: loading.key });
      }

      const cardId = cardData.cardID;

      // ── Handle SEARCH list subcommand explicitly ──
      if (subCommand === "search") {
        let listText = `🔎 *Cross Universe Search Results for: "${query}"* (Found ${extraMatches.length + 1})\n\n`;
        listText += `1. *${cardData.name}* (${cardData.cardID}) — ${cardData.cardType || "Unknown"}\n`;
        
        extraMatches.forEach((m, idx) => {
          listText += `${idx + 2}. *${m.name}* (${m.cardID}) — ${m.cardType || "Unknown"}\n`;
        });

        listText += `\n💡 *Reply with:* \`.cu card <ID>\` to view full details.`;
        await react("✅");
        await sock.sendMessage(from, { text: listText, edit: loading.key });
        return;
      }

      // ── Handle IMAGE subcommand ──
      const imageUrl = `${BASE_URL}/images/cards/${lang}/${cardId}.jpg`;
      if (subCommand === "image" || subCommand === "art") {
        try {
          const buffer = await fetchBuffer(imageUrl, { timeout: 25000 });
          await react("🖼️");
          await sock.sendMessage(from, {
            image: buffer,
            caption: `🖼️ *Cross Universe Card Art*\n• *Name:* ${cardData.name}\n• *ID:* ${cardId}\n\n— _Nancy Bot Database_`
          }, { quoted: raw });
          await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
          await react("✅");
        } catch (imgErr) {
          console.error("[cu image] Image download failed:", imgErr.message);
          await react("❌");
          await sock.sendMessage(from, { text: `❌ Failed to retrieve image for card "${cardData.name}" (${cardId}).\nUrl: ${imageUrl}`, edit: loading.key });
        }
        return;
      }

      // ── Handle CARD details subcommand ──
      const typeDisplay = cardData.cardType ? cardData.cardType.charAt(0).toUpperCase() + cardData.cardType.slice(1) : "Unknown";
      const typesList = cardData.types?.join(", ") || "None";
      const levelVal = cardData.level !== undefined && cardData.level !== -1 ? cardData.level : "?";
      
      let statsText = "";
      if (cardData.cardType === "unit") {
        statsText = `• *ATK / DEF:* ${cardData.attack !== undefined ? cardData.attack : "N/A"} / ${cardData.defense !== undefined ? cardData.defense : "N/A"}\n`;
      }

      const deckLim = cardData.deckLimit === 50 ? "Infinite (50)" : cardData.deckLimit || "3";
      const release = cardData.releaseDate ? cardData.releaseDate : "Unknown";
      
      let detailsText =
        `🃏 *CROSS UNIVERSE CARD DETAILS* 🃏\n\n` +
        `• *Name:* ${cardData.name}\n` +
        `• *ID:* ${cardId}\n` +
        `• *Type:* ${typeDisplay} | ${typesList}\n` +
        `• *Level:* ${levelVal}\n` +
        statsText +
        `• *Deck Limit:* ${deckLim}\n` +
        `• *Release Date:* ${release}\n`;

      if (cardData.illustrator) {
        detailsText += `• *Illustrator:* ${cardData.illustrator}\n`;
      }
      if (cardData.characters && cardData.characters.length > 0) {
        detailsText += `• *Characters:* ${cardData.characters.join(", ")}\n`;
      }

      detailsText += `\n📜 *Card Text:*\n${cardData.effectsPlain || "No rule text."}\n`;

      if (cardData.webLore) {
        detailsText += `\n📖 *Lore:*\n_${cardData.webLore.trim()}_\n`;
      }

      // Append matches hint if search found multiple
      if (extraMatches.length > 0) {
        detailsText += `\n💡 *Other Matches:* ` + extraMatches.map(m => `\`${m.cardID}\` (${m.name})`).join(", ");
      }

      detailsText += `\n\n— _Nancy Bot Encyclopedia_`;

      // Try sending image with text caption, fallback to text details only
      try {
        const buffer = await fetchBuffer(imageUrl, { timeout: 25000 });
        await react("🃏");
        await sock.sendMessage(from, {
          image: buffer,
          caption: detailsText
        }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
        await react("✅");
      } catch (imgErr) {
        console.warn("[cu card] Image fetch failed, falling back to text only:", imgErr.message);
        await sock.sendMessage(from, { text: detailsText, edit: loading.key });
        await react("✅");
      }

    } catch (err) {
      console.error("[crossuniverse] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Request failed: ${err.message}`, edit: loading.key });
    }
  }
};
