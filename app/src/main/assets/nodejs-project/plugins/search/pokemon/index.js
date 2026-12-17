// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Pokémon TCG Search Plugin (.pokemon)
//  Retrieves cards, sets, stats, and prices from TCGdex API (v2.0.0).
//  Commands: .pokemon, .pokecard, .tcg, .tcgdex
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const axios = require("axios");
const { fetchBuffer } = require("../../../lib/utils");

const CACHE_FILE = path.join(__dirname, "../../../data/pokemon_cards.json");
const CACHE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

let cardsCache = null;
let lastCacheLoad = 0;

/**
 * Loads Pokémon cards index with file caching
 */
async function loadCardsIndex(sock, from, raw) {
  if (cardsCache && (Date.now() - lastCacheLoad < CACHE_EXPIRY_MS)) {
    return cardsCache;
  }

  let cacheFileExists = await fs.pathExists(CACHE_FILE);
  if (cacheFileExists) {
    try {
      const stats = await fs.stat(CACHE_FILE);
      if (Date.now() - stats.mtimeMs < CACHE_EXPIRY_MS) {
        cardsCache = await fs.readJson(CACHE_FILE);
        lastCacheLoad = stats.mtimeMs;
        return cardsCache;
      }
    } catch (e) {
      console.error("[pokemon] Failed to read cache file from disk:", e.message);
    }
  }

  let loadingMsg = null;
  if (sock && from) {
    loadingMsg = await sock.sendMessage(from, { 
      text: "⚡ *Indexing Pokémon TCG cards database... Please wait, this takes a few seconds.*" 
    }, { quoted: raw });
  }

  try {
    const res = await axios.get("https://api.tcgdex.net/v2/en/cards", { timeout: 30000 });
    cardsCache = res.data;
    lastCacheLoad = Date.now();
    await fs.ensureDir(path.dirname(CACHE_FILE));
    await fs.writeJson(CACHE_FILE, cardsCache);
    
    if (sock && from && loadingMsg) {
      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
    }
    return cardsCache;
  } catch (err) {
    console.error("[pokemon] Failed to fetch cards list from TCGdex:", err.message);
    if (cacheFileExists) {
      cardsCache = await fs.readJson(CACHE_FILE).catch(() => null);
      if (cardsCache) {
        if (sock && from && loadingMsg) {
          await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
        }
        return cardsCache;
      }
    }
    throw new Error("Unable to fetch Pokémon cards database. Please try again later.");
  }
}

/**
 * Fetch and send full card specs with low-res card PNG illustration
 */
async function sendCardDetails(sock, from, cardId, raw) {
  const res = await axios.get(`https://api.tcgdex.net/v2/en/cards/${cardId}`, { timeout: 15000 });
  const card = res.data;

  const typeEmojis = {
    Fire: "🔥", Water: "💧", Grass: "🌿", Lightning: "⚡", Psychic: "🔮",
    Fighting: "👊", Darkness: "👁️‍🗨️", Metal: "⚙️", Fairy: "🌸", Dragon: "🐉", Colorless: "⚪"
  };
  const categoryEmojis = { Pokemon: "🧬", Trainer: "🎒", Energy: "⚡" };

  const firstType = card.types?.[0] || "Colorless";
  const typeEmoji = typeEmojis[firstType] || "⚪";
  const catEmoji = categoryEmojis[card.category] || "🃏";

  let caption = `${typeEmoji} *${card.name.toUpperCase()}* (\`${card.id}\`)\n`;
  caption += `_Category: ${card.category} | Rarity: ${card.rarity || "Common"}_\n`;

  if (card.set) {
    caption += `• *Set:* ${card.set.name || "Unknown"} (\`${card.set.id}\`)\n`;
  }
  if (card.illustrator) {
    caption += `• *Illustrator:* ${card.illustrator}\n`;
  }

  caption += `\n`;

  if (card.category === "Pokemon") {
    caption += `• *Stage:* ${card.stage || "Basic"}`;
    if (card.evolveFrom) {
      caption += ` (Evolves from ${card.evolveFrom})`;
    }
    caption += `\n`;
    caption += `• *HP:* ${card.hp || "N/A"} | *Type:* ${card.types?.join(", ") || "Colorless"}\n`;
    if (card.retreat !== undefined) {
      caption += `• *Retreat Cost:* ${card.retreat}\n`;
    }
    caption += `\n`;

    if (card.abilities && card.abilities.length > 0) {
      caption += `✨ *Abilities:*\n`;
      card.abilities.forEach(ab => {
        caption += `- *${ab.name}* (${ab.type || "Ability"})\n  _${ab.effect}_\n`;
      });
      caption += `\n`;
    }

    if (card.attacks && card.attacks.length > 0) {
      caption += `⚔️ *Attacks:*\n`;
      card.attacks.forEach(atk => {
        const costStr = atk.cost ? ` [${atk.cost.map(c => typeEmojis[c] || "⚪").join(" ")}]` : "";
        const damageStr = atk.damage ? ` — *${atk.damage}* Damage` : "";
        caption += `- *${atk.name}*${costStr}${damageStr}\n`;
        if (atk.effect) {
          caption += `  _${atk.effect}_\n`;
        }
      });
      caption += `\n`;
    }

    if (card.weaknesses && card.weaknesses.length > 0) {
      const weakStr = card.weaknesses.map(w => `${w.type} (${w.value})`).join(", ");
      caption += `• *Weakness:* ${weakStr}\n`;
    }
    if (card.resistances && card.resistances.length > 0) {
      const resStr = card.resistances.map(r => `${r.type} (${r.value})`).join(", ");
      caption += `• *Resistance:* ${resStr}\n`;
    }
  } else if (card.category === "Trainer") {
    if (card.trainerType) {
      caption += `• *Trainer Type:* ${card.trainerType}\n`;
    }
    if (card.description || card.effect) {
      caption += `📝 *Effect:*\n${card.description || card.effect}\n\n`;
    }
  } else if (card.category === "Energy") {
    if (card.energyType) {
      caption += `• *Energy Type:* ${card.energyType}\n`;
    }
    if (card.description || card.effect) {
      caption += `📝 *Effect:*\n${card.description || card.effect}\n\n`;
    }
  }

  // Add Pricing Info
  const pricing = card.pricing;
  if (pricing) {
    caption += `💰 *Market Pricing:*\n`;
    let hasPricing = false;
    if (pricing.tcgplayer) {
      const tcg = pricing.tcgplayer;
      const typeKey = Object.keys(tcg).find(k => tcg[k] && tcg[k].marketPrice);
      if (typeKey) {
        caption += `- *TCGPlayer Market:* $${tcg[typeKey].marketPrice} USD (${typeKey})\n`;
        hasPricing = true;
      }
    }
    if (pricing.cardmarket) {
      const cm = pricing.cardmarket;
      if (cm.avg || cm.trend) {
        caption += `- *Cardmarket Average:* €${cm.avg || cm.trend} EUR\n`;
        hasPricing = true;
      }
    }
    if (!hasPricing) {
      caption += `_- No active market listings found._\n`;
    }
    caption += `\n`;
  }

  caption += `— _Nancy Bot Pokémon TCG Database_`;

  const imageUrl = card.image ? `${card.image}/low.png` : null;
  if (imageUrl) {
    try {
      const imgBuffer = await fetchBuffer(imageUrl, { timeout: 15000 });
      if (imgBuffer && imgBuffer.length > 1000) {
        return sock.sendMessage(from, {
          image: imgBuffer,
          caption: caption
        }, { quoted: raw });
      }
    } catch (imgErr) {
      console.warn(`[pokemon] Image fetch failed for ${imageUrl}:`, imgErr.message);
    }
  }

  return sock.sendMessage(from, { text: caption }, { quoted: raw });
}

module.exports = {
  name: "pokemon",
  aliases: ["pokecard", "tcg", "tcgdex"],
  category: "search",
  description: "Queries Pokémon cards, sets, and prices from the TCGdex database.",
  usage: ".pokemon <query>",
  example: ".pokemon Charizard",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    if (args.length === 0) {
      return sock.sendMessage(from, {
        text: `🧬 *Nancy Pokémon TCG Search CLI*\n\n` +
              `*Commands:*\n` +
              `• \`.pokemon <name>\` - Search cards by Pokémon name\n` +
              `• \`.pokemon <id>\` - Get detailed info for a card ID (e.g. \`base1-4\`)\n` +
              `• \`.pokemon sets\` - List all Pokémon TCG card sets\n` +
              `• \`.pokemon set <setId>\` - List all cards in a set\n` +
              `• \`.pokemon types\` - List Pokémon types\n` +
              `• \`.pokemon type <type>\` - Search cards by energy type\n` +
              `• \`.pokemon rarities\` - List Pokémon rarities\n` +
              `• \`.pokemon rarity <rarity>\` - Search cards by rarity\n\n` +
              `*Examples:*\n` +
              `👉 \`.pokemon charizard\`\n` +
              `👉 \`.pokemon base1-4\`\n` +
              `👉 \`.pokemon set base1\`\n\n` +
              `— _Nancy Bot Platform | Powered by Mughal Dev_`
      }, { quoted: raw });
    }

    const subCommand = args[0].toLowerCase();

    try {
      // 1. Sets subcommand
      if (subCommand === "sets") {
        await react("⏳");
        const res = await axios.get("https://api.tcgdex.net/v2/en/sets", { timeout: 15000 });
        const sets = res.data;
        let txt = `📋 *POKÉMON TCG SETS (${sets.length})*\n\n`;
        const displayedSets = sets.slice(0, 40);
        displayedSets.forEach(s => {
          txt += `• *${s.name}* (\`${s.id}\`) — ${s.cardCount.total} cards\n`;
        });
        if (sets.length > 40) {
          txt += `\n... and ${sets.length - 40} more sets.\n`;
        }
        txt += `\n💡 *Tip:* View cards in a set using \`.pokemon set <setId>\` (e.g. \`.pokemon set base1\`)`;
        await react("✅");
        return sock.sendMessage(from, { text: txt }, { quoted: raw });
      }

      // 2. Set subcommand
      if (subCommand === "set") {
        const setId = args.slice(1).join(" ").trim();
        if (!setId) {
          return sock.sendMessage(from, { text: "⚠️ Please specify a set ID (e.g. `base1`). Use `.pokemon sets` to view sets." }, { quoted: raw });
        }
        await react("⏳");
        try {
          const res = await axios.get(`https://api.tcgdex.net/v2/en/sets/${setId}`, { timeout: 15000 });
          const setDetail = res.data;
          let txt = `📦 *SET: ${setDetail.name}* (${setDetail.id.toUpperCase()})\n`;
          txt += `• *Release Date:* ${setDetail.releaseDate || "Unknown"}\n`;
          txt += `• *Total Cards:* ${setDetail.cardCount.total}\n`;
          txt += `• *Serie:* ${setDetail.serie?.name || "Unknown"}\n\n`;
          txt += `📋 *Cards in this Set (Showing top 50):*\n`;
          
          const displayedCards = setDetail.cards.slice(0, 50);
          displayedCards.forEach(c => {
            txt += `- \`[${c.localId}]\` *${c.name}* (\`${c.id}\`)\n`;
          });
          if (setDetail.cards.length > 50) {
            txt += `\n... and ${setDetail.cards.length - 50} more cards.`;
          }
          txt += `\n\n💡 *Tip:* View details for a card using \`.pokemon <ID>\` (e.g. \`.pokemon ${displayedCards[0]?.id || "base1-1"}\`)`;
          await react("✅");
          return sock.sendMessage(from, { text: txt }, { quoted: raw });
        } catch (e) {
          // If set detail fetch failed, try to search sets by name
          const setsRes = await axios.get("https://api.tcgdex.net/v2/en/sets", { timeout: 15000 });
          const matchingSets = setsRes.data.filter(s => s.name.toLowerCase().includes(setId.toLowerCase()));
          if (matchingSets.length > 0) {
            let txt = `🔍 *Matching Pokémon Sets for "${setId}":*\n\n`;
            matchingSets.forEach(s => {
              txt += `• *${s.name}* — Set ID: \`${s.id}\` (${s.cardCount.total} cards)\n`;
            });
            txt += `\n💡 *Tip:* View set cards using \`.pokemon set <setId>\``;
            await react("✅");
            return sock.sendMessage(from, { text: txt }, { quoted: raw });
          }
          throw new Error(`Set "${setId}" not found.`);
        }
      }

      // 3. Types subcommand
      if (subCommand === "types") {
        await react("⏳");
        const res = await axios.get("https://api.tcgdex.net/v2/en/types", { timeout: 10000 });
        const types = res.data;
        let txt = `🔥 *POKÉMON TCG TYPES (${types.length})*\n\n`;
        types.forEach(t => {
          txt += `• ${t}\n`;
        });
        txt += `\n💡 *Tip:* Search cards of a type using \`.pokemon type <type>\``;
        await react("✅");
        return sock.sendMessage(from, { text: txt }, { quoted: raw });
      }

      // 4. Type subcommand
      if (subCommand === "type") {
        const typeName = args.slice(1).join(" ").trim();
        if (!typeName) {
          return sock.sendMessage(from, { text: "⚠️ Please specify a Pokémon type (e.g. `Fire`). Use `.pokemon types` to view types." }, { quoted: raw });
        }
        await react("⏳");
        try {
          const res = await axios.get(`https://api.tcgdex.net/v2/en/types/${typeName}`, { timeout: 15000 });
          const cards = Array.isArray(res.data) ? res.data : (res.data.cards || []);
          let txt = `⚡ *CARDS OF TYPE: ${typeName}* (${cards.length} cards)\n\n`;
          const display = cards.slice(0, 40);
          display.forEach(c => {
            txt += `• *${c.name}* (\`${c.id}\`)\n`;
          });
          if (cards.length > 40) {
            txt += `\n... and ${cards.length - 40} more cards.`;
          }
          txt += `\n\n💡 *Tip:* View card details using \`.pokemon <ID>\``;
          await react("✅");
          return sock.sendMessage(from, { text: txt }, { quoted: raw });
        } catch (e) {
          throw new Error(`Type "${typeName}" not found.`);
        }
      }

      // 5. Rarities subcommand
      if (subCommand === "rarities") {
        await react("⏳");
        const res = await axios.get("https://api.tcgdex.net/v2/en/rarities", { timeout: 10000 });
        const rarities = res.data;
        let txt = `💎 *POKÉMON TCG RARITIES (${rarities.length})*\n\n`;
        rarities.forEach(r => {
          txt += `• ${r}\n`;
        });
        txt += `\n💡 *Tip:* Search cards of a rarity using \`.pokemon rarity <rarity>\``;
        await react("✅");
        return sock.sendMessage(from, { text: txt }, { quoted: raw });
      }

      // 6. Rarity subcommand
      if (subCommand === "rarity") {
        const rarityName = args.slice(1).join(" ").trim();
        if (!rarityName) {
          return sock.sendMessage(from, { text: "⚠️ Please specify a rarity (e.g. `Rare`). Use `.pokemon rarities` to view rarities." }, { quoted: raw });
        }
        await react("⏳");
        try {
          const res = await axios.get(`https://api.tcgdex.net/v2/en/rarities/${rarityName}`, { timeout: 15000 });
          const cards = Array.isArray(res.data) ? res.data : (res.data.cards || []);
          let txt = `💎 *CARDS OF RARITY: ${rarityName}* (${cards.length} cards)\n\n`;
          const display = cards.slice(0, 40);
          display.forEach(c => {
            txt += `• *${c.name}* (\`${c.id}\`)\n`;
          });
          if (cards.length > 40) {
            txt += `\n... and ${cards.length - 40} more cards.`;
          }
          txt += `\n\n💡 *Tip:* View card details using \`.pokemon <ID>\``;
          await react("✅");
          return sock.sendMessage(from, { text: txt }, { quoted: raw });
        } catch (e) {
          throw new Error(`Rarity "${rarityName}" not found.`);
        }
      }

      // 7. General search by Card ID or Name
      const query = args.join(" ").trim();
      const isCardId = /^[a-zA-Z0-9!]+-[a-zA-Z0-9!]+$/.test(query);

      if (isCardId) {
        await react("⏳");
        await sendCardDetails(sock, from, query, raw);
        await react("✅");
        return;
      }

      // Search by Pokémon name
      await react("⏳");
      const index = await loadCardsIndex(sock, from, raw);
      const matches = index.filter(c => c.name.toLowerCase().includes(query.toLowerCase()));

      if (matches.length === 0) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ No Pokémon cards found matching "${query}".` }, { quoted: raw });
      }

      if (matches.length === 1) {
        const targetCard = matches[0];
        await sendCardDetails(sock, from, targetCard.id, raw);
        await react("✅");
        return;
      }

      let txt = `🔍 *Pokémon TCG Search Results for "${query}"*\n`;
      txt += `Found ${matches.length} matching cards:\n\n`;
      const displayed = matches.slice(0, 30);
      displayed.forEach((c, i) => {
        const setId = c.id.split("-")[0]?.toUpperCase() || "UNKNOWN";
        txt += `${i + 1}. *${c.name}* (\`${c.id}\`) — Set: \`${setId}\`\n`;
      });
      if (matches.length > 30) {
        txt += `\n... and ${matches.length - 30} more cards.`;
      }
      txt += `\n\n💡 *Tip:* Reply with \`.pokemon <ID>\` (e.g. \`.pokemon ${displayed[0].id}\`) to view full details and image.`;
      await react("✅");
      return sock.sendMessage(from, { text: txt }, { quoted: raw });

    } catch (err) {
      console.error("[pokemon] Error:", err.message);
      await react("❌");
      return sock.sendMessage(from, { text: `❌ Pokemon search failed: ${err.message}` }, { quoted: raw });
    }
  }
};
