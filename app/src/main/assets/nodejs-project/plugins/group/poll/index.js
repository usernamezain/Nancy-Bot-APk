// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Native WhatsApp Poll Creator
//  .poll Question | Option 1 | Option 2 | Option 3 [--multi]
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  name: "poll",
  aliases: ["vote", "createpoll"],
  category: "group",
  description: "Create an official interactive WhatsApp poll with clickable voting options.",
  usage: ".poll Question | Option 1 | Option 2 | ... [--multi]",
  example: ".poll Best programming language? | JavaScript | Python | Rust | Go",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const fullText = args.join(" ").trim();
    if (!fullText) {
      return sock.sendMessage(from, {
        text: `📊 *Interactive WhatsApp Poll Creator*\n\n` +
              `*Usage:* \`.poll <question> | <option 1> | <option 2> | ...\`\n` +
              `*Example:* \`.poll Which day for match? | Friday | Saturday | Sunday\`\n\n` +
              `_Add \`--multi\` at the end to allow multiple choice selections!_`
      }, { quoted: raw });
    }

    // Check for --multi flag
    let isMulti = false;
    let cleanText = fullText;
    if (cleanText.toLowerCase().includes("--multi")) {
      isMulti = true;
      cleanText = cleanText.replace(/--multi/gi, "").trim();
    }

    // Split by pipe | or newlines
    let parts = cleanText.includes("|")
      ? cleanText.split("|").map(p => p.trim()).filter(Boolean)
      : cleanText.split("\n").map(p => p.trim()).filter(Boolean);

    if (parts.length < 3) {
      return sock.sendMessage(from, {
        text: `❌ Please provide at least 1 question and at least 2 options separated by \`|\`.\n\n` +
              `*Example:* \`.poll Favorite Food? | Biryani | Pizza | Burger\``
      }, { quoted: raw });
    }

    const question = parts[0];
    const options = parts.slice(1);

    if (options.length > 12) {
      return sock.sendMessage(from, {
        text: `❌ WhatsApp polls support a maximum of 12 options. You provided ${options.length}.`
      }, { quoted: raw });
    }

    try {
      await sock.sendMessage(from, {
        poll: {
          name: question,
          values: options,
          selectableCount: isMulti ? options.length : 1
        }
      });
    } catch (err) {
      console.error("[Poll Error]:", err.message);
      await sock.sendMessage(from, {
        text: `❌ Failed to create poll: ${err.message}`
      }, { quoted: raw });
    }
  }
};
