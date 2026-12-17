// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Games & Interactive Command Menu
//  Displays all interactive games, trivia, and entertainment command suites.
//  Commands: .games, .gamemenu
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  name: "games",
  aliases: ["gamemenu", "game"],
  category: "fun",
  description: "Display the Games & Entertainment command menu.",
  usage: ".games",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const prefix = config.PREFIX || ".";

    const menuText =
      `*乂 NANCY INTERACTIVE GAMES & ENTERTAINMENT 乂*\n` +
      `_Powered by Nancy Bot Platform — Play & Learn Directly in Chat_\n\n` +
      `🧠 *1. General Trivia (.trivia)*\n` +
      `  › *Command:* \`${prefix}trivia [easy|medium|hard]\`\n` +
      `  › *Desc:* Play a multiple-choice general knowledge quiz.\n\n` +
      `🃏 *2. Magic Card Trivia (.mtg trivia)*\n` +
      `  › *Command:* \`${prefix}mtg trivia\`\n` +
      `  › *Desc:* Guess the MTG card from flavor text and stats.\n\n` +
      `💣 *3. Message Spammer (.bomb)*\n` +
      `  › *Command:* \`${prefix}bomb <count> <message>\`\n` +
      `  › *Desc:* Spams a message in this chat (safely limited to 20).\n\n` +
      `📚 *4. Interactive Manga Reader (.manga)*\n` +
      `  › *Command:* \`${prefix}manga <query>\`\n` +
      `  › *Desc:* Search, browse chapters, read inline pages, or download booklets.\n\n` +
      `📖 *5. Urdu Novels Library (.unovel)*\n` +
      `  › *Command:* \`${prefix}unovel <query>\`\n` +
      `  › *Desc:* Browse categories, authors, series, and download novel PDFs.\n\n` +
      `❄️ *6. Ice & Fire Encyclopedia (.got)*\n` +
      `  › *Command:* \`${prefix}got <book|character|house>\`\n` +
      `  › *Desc:* Lookup lore, books, characters, and houses in Game of Thrones.\n\n` +
      `🎬 *7. Anime Reactions (.neko)*\n` +
      `  › *Command:* \`${prefix}neko categories\` or \`${prefix}<reaction>\` (e.g. \`.hug\`, \`.pat\`)\n` +
      `  › *Desc:* Fetch anime images, waifus, and animated reaction GIFs.\n\n` +
      `☄️ *8. Cross Universe Cards (.cu)*\n` +
      `  › *Command:* \`${prefix}cu card <id|name>\`\n` +
      `  › *Desc:* Search and look up cards and artwork in Cross Universe TCG.\n\n` +
      `🐉 *9. Monster Hunter World (.mhw)*\n` +
      `  › *Command:* \`${prefix}mhw monster <id|name>\`\n` +
      `  › *Desc:* Query monsters, weapons, armor, locations, and ailments from Monster Hunter World.\n\n` +
      `💡 *Example:* Type \`${prefix}mhw monster Rathalos\` or \`${prefix}cu card Pandemic Rat\`!\n\n` +
      `— _Nancy Bot Platform | Minimalist Monochrome Style_`;

    await sock.sendMessage(from, { react: { text: "🎮", key: raw.key } }).catch(() => {});
    await sock.sendMessage(from, { text: menuText }, { quoted: raw });
  }
};
