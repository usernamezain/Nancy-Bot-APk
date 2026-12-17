// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Magic: The Gathering (Scryfall) Suite
//  Provides deep integration with the Scryfall API for card lookups, pricing,
//  rulings, high-res art, flavor text, legality, set info, and a trivia game.
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

module.exports = {
  name: "scryfall",
  aliases: ["mtg", "scry"],
  category: "fun",
  description: "Comprehensive Magic: The Gathering command suite powered by Scryfall.",
  usage: ".mtg <sub-command> [arguments]",
  example: ".mtg card Black Lotus",

  async execute(sock, msg, args, config, db, settings) {
    const { chatId } = msg;
    const prefix = config.PREFIX || ".";
    const subCommand = args[0]?.toLowerCase();
    const query = args.slice(1).join(" ");

    // Helper: Send a loading reaction
    const react = async (emoji) => {
      await sock.sendMessage(chatId, { react: { text: emoji, key: msg.raw.key } }).catch(() => {});
    };

    // Helper: Format price output
    const formatPrices = (prices) => {
      if (!prices) return "N/A";
      const usd = prices.usd ? `$${prices.usd}` : "N/A";
      const usdFoil = prices.usd_foil ? `$${prices.usd_foil} (Foil)` : "N/A";
      const eur = prices.eur ? `€${prices.eur}` : "N/A";
      const tix = prices.tix ? `${prices.tix} tix` : "N/A";
      return `• USD: ${usd}\n• USD Foil: ${usdFoil}\n• EUR: ${eur}\n• TIX: ${tix}`;
    };

    // Sub-Menu: If no command or help requested
    if (!subCommand || subCommand === "menu" || subCommand === "help") {
      await react("🃏");
      const menuText = 
        `🃏 *MAGIC: THE GATHERING SUB-MENU* 🃏\n` +
        `_Powered by Scryfall API_\n\n` +
        `Use \`${prefix}mtg <sub-command> [arguments]\` or \`${prefix}scryfall <sub-command>\`:\n\n` +
        `› *card <name>* — Card stats & normal image.\n` +
        `  _Example:_ \`${prefix}mtg card Black Lotus\`\n\n` +
        `› *price <name>* — Check market prices & buying links.\n` +
        `  _Example:_ \`${prefix}mtg price Sol Ring\`\n\n` +
        `› *rulings <name>* — Get official rulings for a card.\n` +
        `  _Example:_ \`${prefix}mtg rulings Teferi's Protection\`\n\n` +
        `› *art <name>* — High-resolution card art crop.\n` +
        `  _Example:_ \`${prefix}mtg art Colossal Dreadmaw\`\n\n` +
        `› *lore <name>* — Show card flavor text & artist.\n` +
        `  _Example:_ \`${prefix}mtg lore Lightning Bolt\`\n\n` +
        `› *random* — Get a completely random card.\n` +
        `  _Example:_ \`${prefix}mtg random\`\n\n` +
        `› *commander* — Get a random legendary creature (Commander).\n` +
        `  _Example:_ \`${prefix}mtg commander\`\n\n` +
        `› *search <query>* — Search using Scryfall syntax.\n` +
        `  _Example:_ \`${prefix}mtg search c:red t:dragon r:mythic\`\n\n` +
        `› *legal <name>* — Check format legality.\n` +
        `  _Example:_ \`${prefix}mtg legal Brainstorm\`\n\n` +
        `› *set <code>* — Get details of a specific set by code.\n` +
        `  _Example:_ \`${prefix}mtg set dmu\`\n\n` +
        `› *trivia* — Play a card guessing game from clues.\n` +
        `  _Example:_ \`${prefix}mtg trivia\`\n\n` +
        `— _Nancy Bot Platform | Powered by Mughal Dev_`;

      await sock.sendMessage(chatId, { text: menuText }, { quoted: msg.raw });
      return await react("✅");
    }

    await react("⏳");

    try {
      // 1. CARD LOOKUP SUB-COMMAND
      if (subCommand === "card") {
        if (!query) return sock.sendMessage(chatId, { text: "❌ Please provide a card name.\n*Usage:* `.mtg card <name>`" }, { quoted: msg.raw });
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(query)}`);
        
        const price = card.prices?.usd ? `$${card.prices.usd}` : (card.prices?.eur ? `€${card.prices.eur}` : "N/A");
        const imageUrl = card.image_uris?.normal || (card.card_faces?.[0]?.image_uris?.normal || null);

        let caption = `*乂 MTG CARD DETAILS 乂*\n\n`;
        caption += `🃏 *Name:* ${card.name}\n`;
        caption += `📝 *Type:* ${card.type_line}\n`;
        caption += `💧 *Mana Cost:* ${card.mana_cost || "None"}\n`;
        caption += `✨ *Rarity:* ${card.rarity.toUpperCase()}\n`;
        caption += `💰 *Price:* ${price}\n\n`;
        caption += `📜 *Oracle Text:*\n_${card.oracle_text || "No rule text."}_\n\n`;
        caption += `_Summoned via ${config.BOT_NAME}_`;

        if (imageUrl) {
          await sock.sendMessage(chatId, { image: { url: imageUrl }, caption }, { quoted: msg.raw });
        } else {
          await sock.sendMessage(chatId, { text: caption }, { quoted: msg.raw });
        }
        return await react("✅");
      }

      // 2. PRICE SUB-COMMAND
      if (subCommand === "price" || subCommand === "pricing") {
        if (!query) return sock.sendMessage(chatId, { text: "❌ Please provide a card name.\n*Usage:* `.mtg price <name>`" }, { quoted: msg.raw });
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(query)}`);

        let text = `*乂 MTG PRICES: ${card.name} 乂*\n\n`;
        text += `${formatPrices(card.prices)}\n\n`;
        text += `🛒 *Buy Links:*\n`;
        if (card.purchase_uris?.tcgplayer) text += `• TCGplayer: ${card.purchase_uris.tcgplayer}\n`;
        if (card.purchase_uris?.cardmarket) text += `• Cardmarket: ${card.purchase_uris.cardmarket}\n`;
        if (card.purchase_uris?.cardhoarder) text += `• Cardhoarder: ${card.purchase_uris.cardhoarder}\n`;
        
        await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
        return await react("✅");
      }

      // 3. RULINGS SUB-COMMAND
      if (subCommand === "rulings" || subCommand === "ruling") {
        if (!query) return sock.sendMessage(chatId, { text: "❌ Please provide a card name.\n*Usage:* `.mtg rulings <name>`" }, { quoted: msg.raw });
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(query)}`);
        const { data: rulingData } = await axios.get(`https://api.scryfall.com/cards/${card.id}/rulings`);

        let text = `*乂 OFFICIAL RULINGS: ${card.name} 乂*\n\n`;
        if (rulingData.data.length === 0) {
          text += `No official rulings found for this card.`;
        } else {
          rulingData.data.slice(0, 5).forEach((rule, idx) => {
            text += `*${idx + 1}. [${rule.published_at}]*\n_${rule.comment}_\n\n`;
          });
          if (rulingData.data.length > 5) {
            text += `_Showing 5 of ${rulingData.data.length} rulings._`;
          }
        }

        await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
        return await react("✅");
      }

      // 4. ART SUB-COMMAND
      if (subCommand === "art" || subCommand === "crop") {
        if (!query) return sock.sendMessage(chatId, { text: "❌ Please provide a card name.\n*Usage:* `.mtg art <name>`" }, { quoted: msg.raw });
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(query)}`);
        const artUrl = card.image_uris?.art_crop || (card.card_faces?.[0]?.image_uris?.art_crop || null);

        if (!artUrl) {
          return sock.sendMessage(chatId, { text: `❌ No high-res art crop found for "${card.name}".` }, { quoted: msg.raw });
        }

        let caption = `🎨 *MTG Art Crop:* ${card.name}\n🖌️ *Artist:* ${card.artist || "Unknown"}`;
        await sock.sendMessage(chatId, { image: { url: artUrl }, caption }, { quoted: msg.raw });
        return await react("✅");
      }

      // 5. LORE / FLAVOR SUB-COMMAND
      if (subCommand === "lore" || subCommand === "flavor" || subCommand === "flavour") {
        if (!query) return sock.sendMessage(chatId, { text: "❌ Please provide a card name.\n*Usage:* `.mtg lore <name>`" }, { quoted: msg.raw });
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(query)}`);

        let text = `*乂 MTG LORE: ${card.name} 乂*\n\n`;
        text += `🎨 *Artist:* ${card.artist || "Unknown"}\n`;
        text += `📚 *Set:* ${card.set_name} (${card.set.toUpperCase()})\n\n`;
        text += `📜 *Flavor Text:*\n`;
        text += card.flavor_text ? `_"${card.flavor_text}"_` : `_No flavor text exists for this printing._`;

        await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
        return await react("✅");
      }

      // 6. RANDOM SUB-COMMAND
      if (subCommand === "random") {
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/random`);
        const price = card.prices?.usd ? `$${card.prices.usd}` : (card.prices?.eur ? `€${card.prices.eur}` : "N/A");
        const imageUrl = card.image_uris?.normal || (card.card_faces?.[0]?.image_uris?.normal || null);

        let caption = `*乂 RANDOM MTG CARD 乂*\n\n`;
        caption += `🃏 *Name:* ${card.name}\n`;
        caption += `📝 *Type:* ${card.type_line}\n`;
        caption += `💧 *Mana Cost:* ${card.mana_cost || "None"}\n`;
        caption += `✨ *Rarity:* ${card.rarity.toUpperCase()}\n`;
        caption += `💰 *Price:* ${price}\n\n`;
        caption += `📜 *Oracle Text:*\n_${card.oracle_text || "No rule text."}_\n\n`;
        caption += `_Summoned via ${config.BOT_NAME}_`;

        if (imageUrl) {
          await sock.sendMessage(chatId, { image: { url: imageUrl }, caption }, { quoted: msg.raw });
        } else {
          await sock.sendMessage(chatId, { text: caption }, { quoted: msg.raw });
        }
        return await react("✅");
      }

      // 7. COMMANDER SUB-COMMAND
      if (subCommand === "commander") {
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/random?q=is:commander`);
        const price = card.prices?.usd ? `$${card.prices.usd}` : (card.prices?.eur ? `€${card.prices.eur}` : "N/A");
        const imageUrl = card.image_uris?.normal || (card.card_faces?.[0]?.image_uris?.normal || null);

        let caption = `*乂 RANDOM COMMANDER 乂*\n\n`;
        caption += `👑 *Commander Name:* ${card.name}\n`;
        caption += `📝 *Type:* ${card.type_line}\n`;
        caption += `💧 *Mana Cost:* ${card.mana_cost || "None"}\n`;
        caption += `🎨 *Colors:* ${card.colors?.join(", ") || "Colorless"}\n`;
        caption += `💰 *Price:* ${price}\n\n`;
        caption += `📜 *Oracle Text:*\n_${card.oracle_text || "No rule text."}_\n\n`;
        caption += `_Summoned via ${config.BOT_NAME}_`;

        if (imageUrl) {
          await sock.sendMessage(chatId, { image: { url: imageUrl }, caption }, { quoted: msg.raw });
        } else {
          await sock.sendMessage(chatId, { text: caption }, { quoted: msg.raw });
        }
        return await react("✅");
      }

      // 8. SYNTAX SEARCH SUB-COMMAND
      if (subCommand === "search") {
        if (!query) return sock.sendMessage(chatId, { text: "❌ Please provide a search query.\n*Usage:* `.mtg search c:red t:dragon`" }, { quoted: msg.raw });
        const { data: searchResult } = await axios.get(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}`);

        const total = searchResult.total_cards;
        const list = searchResult.data.slice(0, 10);

        let text = `*乂 MTG SEARCH RESULTS 乂*\n`;
        text += `🔍 *Query:* \`${query}\`\n`;
        text += `📊 *Total Found:* ${total}\n\n`;
        text += `*Top Matches:*\n`;

        list.forEach((card, idx) => {
          const mana = card.mana_cost ? ` (${card.mana_cost})` : "";
          text += `  › \`${card.name}\`${mana} - _${card.type_line}_\n`;
        });

        if (total > 10) {
          text += `\n_...and ${total - 10} more results._`;
        }

        await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
        return await react("✅");
      }

      // 9. LEGALITY SUB-COMMAND
      if (subCommand === "legal" || subCommand === "legality") {
        if (!query) return sock.sendMessage(chatId, { text: "❌ Please provide a card name.\n*Usage:* `.mtg legal <name>`" }, { quoted: msg.raw });
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(query)}`);

        let text = `*乂 LEGALITY: ${card.name} 乂*\n\n`;
        const formats = ["standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper"];
        
        formats.forEach(f => {
          const leg = card.legalities[f] || "unknown";
          let icon = "❓";
          if (leg === "legal") icon = "✅";
          else if (leg === "not_legal") icon = "❌";
          else if (leg === "restricted") icon = "⚠️";
          else if (leg === "banned") icon = "🚫";

          text += `${icon} *${f.toUpperCase()}:* ${leg.replace("_", " ")}\n`;
        });

        await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
        return await react("✅");
      }

      // 10. SET SUB-COMMAND
      if (subCommand === "set" || subCommand === "setinfo") {
        if (!query) return sock.sendMessage(chatId, { text: "❌ Please provide a set code.\n*Usage:* `.mtg set <set_code>`" }, { quoted: msg.raw });
        const { data: set } = await axios.get(`https://api.scryfall.com/sets/${encodeURIComponent(query)}`);

        let text = `*乂 MTG SET INFO: ${set.name} 乂*\n\n`;
        text += `🏷️ *Set Code:* ${set.code.toUpperCase()}\n`;
        text += `📅 *Release Date:* ${set.released_at || "N/A"}\n`;
        text += `📊 *Total Cards:* ${set.card_count}\n`;
        text += `✨ *Set Type:* ${set.set_type.replace("_", " ")}\n`;
        if (set.parent_set_code) text += `⛓️ *Parent Set:* ${set.parent_set_code.toUpperCase()}\n`;

        await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
        return await react("✅");
      }

      // 11. TRIVIA SUB-COMMAND
      if (subCommand === "trivia") {
        // Fetch a random card query that has flavor text
        const { data: card } = await axios.get(`https://api.scryfall.com/cards/random?q=has:flavor`);
        
        let text = `🃏 *MTG CARD TRIVIA CHALLENGE* 🃏\n\n`;
        text += `Can you guess the Magic card from these clues?\n\n`;
        text += `📝 *Type:* ${card.type_line}\n`;
        text += `💧 *Mana Cost:* ${card.mana_cost || "None"}\n`;
        if (card.power) text += `⚔️ *Power/Toughness:* ${card.power}/${card.toughness}\n`;
        if (card.loyalty) text += `🛡️ *Loyalty:* ${card.loyalty}\n`;
        text += `🎨 *Color Identity:* ${card.color_identity?.join(", ") || "Colorless"}\n`;
        text += `🖌️ *Artist:* ${card.artist || "Unknown"}\n\n`;
        text += `📜 *Flavor Text Clue:*\n`;
        text += `_"${card.flavor_text}"_\n\n`;
        text += `*Answer (Tap to Reveal):* ||${card.name}||\n\n`;
        text += `_Try again with \`${prefix}mtg trivia\`!_`;

        await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
        return await react("✅");
      }

      // If command unrecognized
      await react("❌");
      await sock.sendMessage(chatId, { text: `❌ Unknown sub-command \`${subCommand}\`. Use \`${prefix}mtg\` to view available sub-commands.` }, { quoted: msg.raw });

    } catch (err) {
      console.error("Scryfall command execution error:", err.message);
      await react("❌");
      if (err.response && err.response.status === 404) {
        await sock.sendMessage(chatId, { text: `❌ *Scryfall Error:* Card or set not found. Check spelling and try again.` }, { quoted: msg.raw });
      } else {
        await sock.sendMessage(chatId, { text: `❌ *Scryfall API Error:* Failed to retrieve data.` }, { quoted: msg.raw });
      }
    }
  }
};
