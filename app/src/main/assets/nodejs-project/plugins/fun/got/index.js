// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Game of Thrones Lookup (.got)
//  Query books, characters, and houses from the universe of Ice and Fire.
//  Powered by An API of Ice And Fire.
//  Commands: .got, .asoiaf, .iceandfire
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

const BASE_URL = "https://anapioficeandfire.com/api";

// Helper to extract resource type and ID from API URLs
const parseApiUrl = (url) => {
  if (!url) return "";
  const match = url.match(/\/api\/(books|characters|houses)\/(\d+)/);
  if (match) {
    const type = match[1] === "characters" ? "char" : match[1] === "houses" ? "house" : "book";
    return `${type} #${match[2]}`;
  }
  return url;
};

module.exports = {
  name: "got",
  aliases: ["asoiaf", "iceandfire"],
  category: "fun",
  description: "Search books, characters, and houses from the Game of Thrones universe.",
  usage: ".got [book <id|name> | character <id|name> | house <id|name>]",
  example: ".got character Jon Snow",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // ── Main Menu: .got (no args) ──
    if (args.length === 0) {
      const menuText =
        `❄️🔥 *ICE & FIRE ENCYCLOPEDIA (Game of Thrones)*\n\n` +
        `Search and query the world of A Song of Ice and Fire and Game of Thrones!\n\n` +
        `*Commands:*\n` +
        `• \`.got book <id|name>\` — Lookup books (e.g. \`.got book 1\`)\n` +
        `• \`.got character <id|name>\` — Lookup characters (e.g. \`.got character 583\` or \`.got character Jon Snow\`)\n` +
        `• \`.got house <id|name>\` — Lookup Great/Minor Houses (e.g. \`.got house Stark\` or \`.got house 362\`)\n\n` +
        `— _Nancy Bot Platform | Powered by Joakim Skoog_`;
      return sock.sendMessage(from, { text: menuText }, { quoted: raw });
    }

    const type = args[0].toLowerCase();
    const query = args.slice(1).join(" ").trim();

    if (!["book", "character", "char", "house"].includes(type)) {
      return sock.sendMessage(from, { text: "⚠️ Invalid option. Use: \`.got book\`, \`.got character\`, or \`.got house\`." }, { quoted: raw });
    }

    if (!query) {
      return sock.sendMessage(from, { text: `⚠️ Please specify an ID or name search keyword.\nExample: \`.got ${type} Stark\`` }, { quoted: raw });
    }

    await react("⏳");
    const endpointType = type === "book" ? "books" : type === "house" ? "houses" : "characters";
    const displayType = type === "char" ? "Character" : type.charAt(0).toUpperCase() + type.slice(1);
    
    const loading = await sock.sendMessage(from, { text: `❄️🔥 *Searching GoT ${displayType} database for: "${query}"...*` }, { quoted: raw });

    try {
      let data = null;
      const isId = /^\d+$/.test(query);

      if (isId) {
        // Direct ID lookup
        const res = await axios.get(`${BASE_URL}/${endpointType}/${query}`, { timeout: 15000 });
        data = res.data;
      } else {
        // Name search query
        const res = await axios.get(`${BASE_URL}/${endpointType}?name=${encodeURIComponent(query)}`, { timeout: 15000 });
        if (res.data && res.data.length > 0) {
          data = res.data[0]; // Take first match
        }
      }

      if (!data || (Array.isArray(data) && data.length === 0)) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ No matching GoT ${displayType} found for "${query}".`, edit: loading.key });
      }

      let responseText = "";

      // ── Book Details Formatting ──
      if (endpointType === "books") {
        const released = data.released ? new Date(data.released).toLocaleDateString() : "Unknown";
        responseText =
          `📖 *GOT BOOK DETAILS*\n\n` +
          `• *Title:* ${data.name || "Unknown"}\n` +
          `• *ISBN:* ${data.isbn || "Unknown"}\n` +
          `• *Authors:* ${data.authors?.join(", ") || "Unknown"}\n` +
          `• *Pages:* ${data.numberOfPages || "Unknown"}\n` +
          `• *Publisher:* ${data.publisher || "Unknown"}\n` +
          `• *Country:* ${data.country || "Unknown"}\n` +
          `• *Release Date:* ${released}\n\n` +
          `— _Nancy GoT Encyclopedia_`;
      }
      // ── Character Details Formatting ──
      else if (endpointType === "characters") {
        const aliases = data.aliases?.filter(a => a !== "") || [];
        const titles = data.titles?.filter(t => t !== "") || [];
        const tvSeries = data.tvSeries?.filter(s => s !== "") || [];
        const playedBy = data.playedBy?.filter(p => p !== "") || [];
        const allegiances = data.allegiances?.map(url => parseApiUrl(url)) || [];

        responseText =
          `👤 *GOT CHARACTER DETAILS*\n\n` +
          `• *Name:* ${data.name || "Unknown"}\n` +
          `• *Gender:* ${data.gender || "Unknown"}\n` +
          `• *Culture:* ${data.culture || "Unknown"}\n` +
          `• *Born:* ${data.born || "Unknown"}\n` +
          `• *Died:* ${data.died || "Alive"}\n` +
          `• *Titles:* ${titles.join(", ") || "None"}\n` +
          `• *Aliases:* ${aliases.join(", ") || "None"}\n` +
          `• *Actor:* ${playedBy.join(", ") || "None"}\n` +
          `• *Allegiances:* ${allegiances.join(", ") || "None"}\n` +
          `• *TV Seasons:* ${tvSeries.join(", ") || "None"}\n\n` +
          `— _Nancy GoT Encyclopedia_`;
      }
      // ── House Details Formatting ──
      else if (endpointType === "houses") {
        const titles = data.titles?.filter(t => t !== "") || [];
        const seats = data.seats?.filter(s => s !== "") || [];
        const weapons = data.ancestralWeapons?.filter(w => w !== "") || [];
        const cadetBranches = data.cadetBranches?.map(url => parseApiUrl(url)) || [];

        responseText =
          `🏰 *GOT HOUSE DETAILS*\n\n` +
          `• *Name:* ${data.name || "Unknown"}\n` +
          `• *Region:* ${data.region || "Unknown"}\n` +
          `• *Words:* "${data.words || "None"}"\n` +
          `• *Coat of Arms:* ${data.coatOfArms || "Unknown"}\n` +
          `• *Titles:* ${titles.join(", ") || "None"}\n` +
          `• *Seats:* ${seats.join(", ") || "None"}\n` +
          `• *Overlord:* ${parseApiUrl(data.overlord) || "None"}\n` +
          `• *Ancestral Weapons:* ${weapons.join(", ") || "None"}\n` +
          `• *Founded:* ${data.founded || "Unknown"}\n` +
          `• *Cadet Branches:* ${cadetBranches.join(", ") || "None"}\n\n` +
          `— _Nancy GoT Encyclopedia_`;
      }

      await react("✅");
      await sock.sendMessage(from, { text: responseText, edit: loading.key });

    } catch (err) {
      console.error("[got lookup] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Search request failed: ${err.message}`, edit: loading.key });
    }
  }
};
