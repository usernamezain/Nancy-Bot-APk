// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Monster Hunter World/Wilds Lookup (.mhw)
//  Query monsters, weapons, armor, locations, and ailments.
//  Powered by mhw-db.com API.
//  Commands: .mhw, .wilds, .monsterhunter
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

const BASE_URL = "https://mhw-db.com";

// Helper to format clean text
const clean = (val) => val || "N/A";

module.exports = {
  name: "mhw",
  aliases: ["wilds", "monsterhunter"],
  category: "fun",
  description: "Search and lookup monsters, weapons, armor, locations, and ailments from Monster Hunter World.",
  usage: ".mhw [monster|weapon|armor|location|ailment] <id|name> [--fr|--de|--zh|--zht]",
  example: ".mhw monster Rathalos",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Parse language flag
    let langPrefix = "";
    const frIdx = args.findIndex(arg => arg === "--fr");
    if (frIdx !== -1) { langPrefix = "fr/"; args.splice(frIdx, 1); }
    const deIdx = args.findIndex(arg => arg === "--de");
    if (deIdx !== -1) { langPrefix = "de/"; args.splice(deIdx, 1); }
    const zhIdx = args.findIndex(arg => arg === "--zh");
    if (zhIdx !== -1) { langPrefix = "zh/"; args.splice(zhIdx, 1); }
    const zhtIdx = args.findIndex(arg => arg === "--zht" || arg === "--zh-Hant");
    if (zhtIdx !== -1) { langPrefix = "zh-Hant/"; args.splice(zhtIdx, 1); }

    // ── Main Menu: .mhw (no args) ──
    if (args.length === 0) {
      const menuText =
        `🐉 *MONSTER HUNTER WORLD/WILDS DATABASE* 🐉\n\n` +
        `Search and query monsters, weapons, armor, locations, and ailments!\n\n` +
        `*Commands:*\n` +
        `• \`.mhw monster <id|name>\` — Lookup monsters (e.g. \`.mhw monster Rathalos\`)\n` +
        `• \`.mhw weapon <id|name>\` — Lookup weapons (e.g. \`.mhw weapon Buster Sword 1\`)\n` +
        `• \`.mhw armor <id|name>\` — Lookup armor pieces (e.g. \`.mhw armor Leather Headgear\`)\n` +
        `• \`.mhw location <id|name>\` — Lookup locations (e.g. \`.mhw location Ancient Forest\`)\n` +
        `• \`.mhw ailment <id|name>\` — Lookup ailments (e.g. \`.mhw ailment Bleeding\`)\n\n` +
        `💡 *Language Support:* Add \`--fr\`, \`--de\`, \`--zh\`, or \`--zht\` to translate results (e.g. \`.mhw monster Rathalos --fr\`)\n\n` +
        `— _Nancy Bot Platform | Powered by mhw-db.com_`;
      return sock.sendMessage(from, { text: menuText }, { quoted: raw });
    }

    const type = args[0].toLowerCase();
    const query = args.slice(1).join(" ").trim();

    const endpointMap = {
      monster: "monsters",
      weapon: "weapons",
      armor: "armor",
      location: "locations",
      ailment: "ailments"
    };

    const endpoint = endpointMap[type];
    if (!endpoint) {
      return sock.sendMessage(from, { text: "⚠️ Invalid option. Use: \`.mhw monster\`, \`.mhw weapon\`, \`.mhw armor\`, \`.mhw location\`, or \`.mhw ailment\`." }, { quoted: raw });
    }

    if (!query) {
      return sock.sendMessage(from, { text: `⚠️ Please specify an ID or name search keyword.\nExample: \`.mhw ${type} Rathalos\`` }, { quoted: raw });
    }

    await react("⏳");
    const displayType = type.charAt(0).toUpperCase() + type.slice(1);
    const loading = await sock.sendMessage(from, { text: `🐉 *Searching Monster Hunter ${displayType} database for: "${query}"...*` }, { quoted: raw });

    try {
      let data = null;
      let extraMatches = [];
      const isId = /^\d+$/.test(query);

      if (isId) {
        // Direct ID lookup
        const res = await axios.get(`${BASE_URL}/${langPrefix}${endpoint}/${query}`, { timeout: 15000 });
        data = res.data;
        if (data && !data.name) {
          try {
            const engRes = await axios.get(`${BASE_URL}/${endpoint}/${query}`, { timeout: 10000 });
            data.name = engRes.data?.name;
          } catch {}
        }
      } else {
        // Fetch index using default language (English) with name and ID only for fast matching
        const resList = await axios.get(`${BASE_URL}/${endpoint}`, {
          params: { p: JSON.stringify({ id: true, name: true }) },
          timeout: 15000
        });

        const list = resList.data || [];
        const normalizedQuery = query.toLowerCase();

        // Exact match first, then substring match
        let matches = list.filter(item => item.name && item.name.toLowerCase() === normalizedQuery);
        if (matches.length === 0) {
          matches = list.filter(item => item.name && item.name.toLowerCase().includes(normalizedQuery));
        }

        if (matches.length > 0) {
          const bestMatch = matches[0];
          const detailRes = await axios.get(`${BASE_URL}/${langPrefix}${endpoint}/${bestMatch.id}`, { timeout: 15000 });
          data = detailRes.data;
          
          if (data && !data.name) {
            data.name = bestMatch.name;
          }

          if (matches.length > 1) {
            extraMatches = matches.slice(1, 9);
          }
        }
      }

      if (!data) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ No matching MHW ${displayType} found for "${query}".`, edit: loading.key });
      }

      let responseText = "";

      // ── Subcommand Formatter: MONSTER ──
      if (type === "monster") {
        const elements = data.elements && data.elements.length > 0 ? data.elements.join(", ") : "None";
        const ailments = data.ailments && data.ailments.length > 0 ? data.ailments.map(a => a.name).join(", ") : "None";
        const locations = data.locations && data.locations.length > 0 ? data.locations.map(l => l.name).join(", ") : "None";

        let weaknesses = "None";
        if (data.weaknesses && data.weaknesses.length > 0) {
          weaknesses = data.weaknesses.map(w => {
            const stars = "★".repeat(w.stars || 1);
            return `• ${w.element} (${stars})${w.condition ? ` [${w.condition}]` : ""}`;
          }).join("\n");
        }

        let resistances = "None";
        if (data.resistances && data.resistances.length > 0) {
          resistances = data.resistances.map(r => {
            return `• ${r.element}${r.condition ? ` [${r.condition}]` : ""}`;
          }).join("\n");
        }

        let drops = "None";
        if (data.rewards && data.rewards.length > 0) {
          drops = data.rewards.slice(0, 10).map(r => {
            const cond = r.conditions && r.conditions[0] ? ` (${r.conditions[0].type}: ${r.conditions[0].chance}%)` : "";
            return `• ${r.item?.name || "Material"}${cond}`;
          }).join("\n");
          if (data.rewards.length > 10) {
            drops += `\n• ...and ${data.rewards.length - 10} more drops.`;
          }
        }

        responseText =
          `🐉 *MHW MONSTER DETAILS* 🐉\n\n` +
          `• *Name:* ${data.name}\n` +
          `• *Species:* ${clean(data.species)}\n` +
          `• *Type:* ${clean(data.type)}\n` +
          `• *Description:* ${clean(data.description)}\n\n` +
          `⭐ *Elements:* ${elements}\n` +
          `🤮 *Ailments:* ${ailments}\n` +
          `📍 *Locations:* ${locations}\n\n` +
          `🔥 *Weaknesses:*\n${weaknesses}\n\n` +
          `🛡️ *Resistances:*\n${resistances}\n\n` +
          `💎 *Notable Material Drops:*\n${drops}\n`;
      }

      // ── Subcommand Formatter: WEAPON ──
      else if (type === "weapon") {
        const attack = data.attack ? `Raw: ${data.attack.raw} | Display: ${data.attack.display}` : "N/A";
        const damageType = data.damageType || (data.attributes && data.attributes.damageType) || "N/A";
        
        let elements = "None";
        if (data.elements && data.elements.length > 0) {
          elements = data.elements.map(e => `${e.type} (${e.damage}${e.hidden ? " - Hidden" : ""})`).join(", ");
        }

        let slots = "None";
        if (data.slots && data.slots.length > 0) {
          slots = data.slots.map(s => `[Rank ${s.rank}]`).join(" ");
        }

        // Draw durability/sharpness bar
        let sharpnessText = "N/A";
        if (data.durability && data.durability[0]) {
          const db = data.durability[0];
          const bars = [];
          if (db.red) bars.push(`🟥 ${db.red}`);
          if (db.orange) bars.push(`🟧 ${db.orange}`);
          if (db.yellow) bars.push(`🟨 ${db.yellow}`);
          if (db.green) bars.push(`🟩 ${db.green}`);
          if (db.blue) bars.push(`🟦 ${db.blue}`);
          if (db.white) bars.push(`⬜ ${db.white}`);
          if (db.purple) bars.push(`🟪 ${db.purple}`);
          sharpnessText = bars.join(" | ");
        }

        let crafting = "";
        if (data.crafting) {
          crafting += `• *Direct Craftable:* ${data.crafting.craftable ? "Yes" : "No"}\n`;
          if (data.crafting.upgradeMaterials && data.crafting.upgradeMaterials.length > 0) {
            crafting += `• *Upgrade Cost:*\n`;
            data.crafting.upgradeMaterials.forEach(m => {
              crafting += `  - ${m.item.name} x${m.quantity}\n`;
            });
          } else if (data.crafting.craftingMaterials && data.crafting.craftingMaterials.length > 0) {
            crafting += `• *Crafting Cost:*\n`;
            data.crafting.craftingMaterials.forEach(m => {
              crafting += `  - ${m.item.name} x${m.quantity}\n`;
            });
          }
        }

        responseText =
          `⚔️ *MHW WEAPON DETAILS* ⚔️\n\n` +
          `• *Name:* ${data.name}\n` +
          `• *Type:* ${clean(data.type)}\n` +
          `• *Rarity:* Level ${clean(data.rarity)}\n` +
          `• *Attack:* ${attack}\n` +
          `• *Damage Type:* ${clean(damageType)}\n` +
          `• *Elderseal:* ${clean(data.elderseal)}\n\n` +
          `⚡ *Elements:* ${elements}\n` +
          `💠 *Slots:* ${slots}\n\n` +
          `📏 *Sharpness Durability:*\n${sharpnessText}\n\n` +
          `${crafting}`;
      }

      // ── Subcommand Formatter: ARMOR ──
      else if (type === "armor") {
        const defense = data.defense ? `Base: ${data.defense.base} | Max: ${data.defense.max} | Aug: ${data.defense.augmented}` : "N/A";
        
        let resistances = "N/A";
        if (data.resistances) {
          const r = data.resistances;
          resistances = `🔥 Fire: ${r.fire || 0} | 💧 Water: ${r.water || 0} | ⚡ Thunder: ${r.thunder || 0} | ❄️ Ice: ${r.ice || 0} | 🐉 Dragon: ${r.dragon || 0}`;
        }

        let slots = "None";
        if (data.slots && data.slots.length > 0) {
          slots = data.slots.map(s => `[Rank ${s.rank}]`).join(" ");
        }

        let skills = "None";
        if (data.skills && data.skills.length > 0) {
          skills = data.skills.map(s => `• *${s.skillName}* (Lv. ${s.level})\n  _${s.description || ""}_`).join("\n");
        }

        let materials = "";
        if (data.crafting && data.crafting.materials && data.crafting.materials.length > 0) {
          materials += `💎 *Crafting Costs:*\n`;
          data.crafting.materials.forEach(m => {
            materials += `• ${m.item.name} x${m.quantity}\n`;
          });
        }

        responseText =
          `🛡️ *MHW ARMOR PIECE DETAILS* 🛡️\n\n` +
          `• *Name:* ${data.name}\n` +
          `• *Type:* ${clean(data.type)} (Slot)\n` +
          `• *Rank:* ${clean(data.rank)}\n` +
          `• *Rarity:* Level ${clean(data.rarity)}\n\n` +
          `🛡️ *Defense:* ${defense}\n` +
          `🧱 *Elemental Resistances:*\n${resistances}\n\n` +
          `💠 *Slots:* ${slots}\n\n` +
          `✨ *Granted Skills:*\n${skills}\n\n` +
          `${materials}`;
      }

      // ── Subcommand Formatter: LOCATION ──
      else if (type === "location") {
        let camps = "None";
        if (data.camps && data.camps.length > 0) {
          camps = data.camps.map(c => `• ${c.name} (Zone ${c.zone})`).join("\n");
        }

        responseText =
          `📍 *MHW LOCATION DETAILS* 📍\n\n` +
          `• *Name:* ${data.name}\n` +
          `• *Zones Count:* ${clean(data.zoneCount)}\n\n` +
          `⛺ *Camps:*\n${camps}\n`;
      }

      // ── Subcommand Formatter: AILMENT ──
      else if (type === "ailment") {
        let recovery = "N/A";
        if (data.recovery) {
          const recActions = data.recovery.actions || [];
          const recItems = data.recovery.items || [];
          recovery = `• Actions: ${recActions.join(", ") || "None"}\n• Items: ${recItems.map(i => i.name).join(", ") || "None"}`;
        }

        let protection = "N/A";
        if (data.protection) {
          const protSkills = data.protection.skills || [];
          const protItems = data.protection.items || [];
          protection = `• Skills: ${protSkills.map(s => s.name).join(", ") || "None"}\n• Items: ${protItems.map(i => i.name).join(", ") || "None"}`;
        }

        responseText =
          `🤮 *MHW AILMENT DETAILS* 🤮\n\n` +
          `• *Name:* ${data.name}\n` +
          `• *Description:* ${clean(data.description)}\n\n` +
          `🩹 *Recovery Method:*\n${recovery}\n\n` +
          `🛡️ *Protection / Mitigation:*\n${protection}\n`;
      }

      // Append matches hint if search found multiple
      if (extraMatches.length > 0) {
        responseText += `\n💡 *Other Matches:* ` + extraMatches.map(m => `\`${m.name}\``).join(", ") + `\n`;
      }

      responseText += `\n— _Nancy Bot Encyclopedia_`;

      await react("✅");
      await sock.sendMessage(from, { text: responseText, edit: loading.key });

    } catch (err) {
      console.error("[mhw lookup] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Search request failed: ${err.message}`, edit: loading.key });
    }
  }
};
