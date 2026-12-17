// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Regex Utility Suite (.regex, .regexgen, .regexlearn)
//  Test, generate, and learn regular expressions interactively in chat.
//  Commands: .regex, .regexgen, .regexlearn
// ─────────────────────────────────────────────────────────────────────────────

const NodeCache = require("node-cache");

// Memory cache to store custom builder sessions (TTL: 10 minutes)
const builderCache = new NodeCache({ stdTTL: 600 });

// ── REGEX TESTER ─────────────────────────────────────────────────────────────
const regexTesterPlugin = {
  name: "regex",
  aliases: ["regextest"],
  category: "developer",
  description: "Test a regular expression against text. Format: .regex <pattern> <flags> | <text>",
  usage: ".regex <pattern> [flags] | <text>",
  example: ".regex \\d+ g | Hello 123 World 456",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const fullText = args.join(" ");
    if (!fullText.includes("|")) {
      return sock.sendMessage(from, {
        text: `⚠️ *Usage Error*\n\nFormat: \`${config.PREFIX}regex <pattern> [flags] | <text>\`\n` +
              `Example: \`${config.PREFIX}regex \\b[A-Za-z]+\\b gi | Hello 123 World!\``
      }, { quoted: raw });
    }

    const parts = fullText.split("|");
    const regexPart = parts[0].trim();
    const textPart = parts.slice(1).join("|").trim();

    // Parse pattern and optional flags
    const spaceIdx = regexPart.indexOf(" ");
    let pattern = regexPart;
    let flags = "";
    if (spaceIdx !== -1) {
      pattern = regexPart.slice(0, spaceIdx).trim();
      flags = regexPart.slice(spaceIdx + 1).trim();
    }

    // Filter valid regex flags
    const cleanFlags = flags.replace(/[^gimsuy]/g, "");

    try {
      const regex = new RegExp(pattern, cleanFlags);
      const matches = [...textPart.matchAll(regex)];

      if (matches.length === 0) {
        return sock.sendMessage(from, { text: "🔍 *No matches found.*" }, { quoted: raw });
      }

      let responseText = `🔍 *REGEX TEST RESULTS*\n\n`;
      responseText += `• *Pattern:* \`/${pattern}/${cleanFlags}\`\n`;
      responseText += `• *Total Matches:* ${matches.length}\n\n`;

      matches.forEach((match, idx) => {
        responseText += `*${idx + 1}.* "${match[0]}" _(Index: ${match.index})_\n`;
        if (match.length > 1) {
          for (let g = 1; g < match.length; g++) {
            responseText += `   └ Group ${g}: "${match[g]}"\n`;
          }
        }
      });

      await sock.sendMessage(from, { text: responseText }, { quoted: raw });
    } catch (err) {
      await sock.sendMessage(from, { text: `❌ *Invalid Regular Expression:*\n${err.message}` }, { quoted: raw });
    }
  }
};

// ── REGEX GENERATOR ──
const regexGenPlugin = {
  name: "regexgen",
  aliases: ["regexgenerator"],
  category: "developer",
  description: "Generate common regexes or build custom ones step-by-step.",
  usage: ".regexgen [1-6] or .regexgen custom ...",
  example: ".regexgen 1",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const sender = m.sender || m.raw?.key?.participant || from;

    if (args.length === 0) {
      const menu =
        `🧩 *NANCY REGEX GENERATOR WIZARD* 🧩\n` +
        `Please choose the option number you want to generate:\n\n` +
        `• Type \`${config.PREFIX}regexgen 1\` — Match Email addresses\n` +
        `• Type \`${config.PREFIX}regexgen 2\` — Match URLs / Websites\n` +
        `• Type \`${config.PREFIX}regexgen 3\` — Match Phone numbers (US/Intl)\n` +
        `• Type \`${config.PREFIX}regexgen 4\` — Match Dates (YYYY-MM-DD)\n` +
        `• Type \`${config.PREFIX}regexgen 5\` — Match Numbers only (integer/float)\n` +
        `• Type \`${config.PREFIX}regexgen 6\` — 🛠️ *Custom Step-by-Step Builder*\n\n` +
        `— _Nancy Regex Suite_`;
      return sock.sendMessage(from, { text: menu }, { quoted: raw });
    }

    const sub = args[0].toLowerCase();

    // Preset options
    const presets = {
      1: {
        pattern: "^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$",
        name: "Email Address",
        desc: "Matches typical email addresses containing username, domain, and TLD.",
        example: "test@example.com, user.name+tag@sub.domain.co"
      },
      2: {
        pattern: "https?:\\/\\/(www\\.)?[-a-zA-Z0-9@:%._\\+~#=]{1,256}\\.[a-zA-Z0-9()]{1,6}\\b([-a-zA-Z0-9()@:%_\\+.~#?&//=]*)",
        name: "URL / Website Link",
        desc: "Matches standard HTTP/HTTPS links.",
        example: "https://google.com, http://www.example.co.uk/page?id=12"
      },
      3: {
        pattern: "^\\+?\\d{1,4}?[-.\\s]?\\(?\\d{1,3}?\\)?[-.\\s]?\\d{1,4}[-.\\s]?\\d{1,4}[-.\\s]?\\d{1,9}$",
        name: "Phone Number",
        desc: "Matches domestic and international phone formats.",
        example: "+1-555-555-5555, 03124030056"
      },
      4: {
        pattern: "^\\d{4}-\\d{2}-\\d{2}$",
        name: "Date (YYYY-MM-DD)",
        desc: "Matches dates formatted with 4-digit year and 2-digit month/day.",
        example: "2026-06-23"
      },
      5: {
        pattern: "^-?\\d+(\\.\\d+)?$",
        name: "Numbers Only",
        desc: "Matches positive/negative integers and decimal floats.",
        example: "42, -128, 3.14159"
      }
    };

    if (presets[sub]) {
      const p = presets[sub];
      const text =
        `🧩 *REGEX GENERATION SUCCESS* 🧩\n\n` +
        `• *Name:* ${p.name}\n` +
        `• *Pattern:* \`/${p.pattern}/\`\n` +
        `• *Description:* ${p.desc}\n` +
        `• *Examples:* ${p.example}\n\n` +
        `👉 Test it using: \`${config.PREFIX}regex ${p.pattern} g | your_text_here\``;
      return sock.sendMessage(from, { text }, { quoted: raw });
    }

    // Step 6: Initialize Custom Builder
    if (sub === "6") {
      builderCache.set(sender, { step: 1, data: {} });
      const builderMenu =
        `🛠️ *Nancy Custom Regex Builder* 🛠️\n` +
        `Let's build a regular expression step-by-step!\n\n` +
        `*Step 1: Choose matching character set*\n` +
        `Type:\n` +
        `• \`${config.PREFIX}regexgen custom 1\` — Match only digits (0-9)\n` +
        `• \`${config.PREFIX}regexgen custom 2\` — Match only alphabetical letters (a-z, A-Z)\n` +
        `• \`${config.PREFIX}regexgen custom 3\` — Match alphanumeric characters\n` +
        `• \`${config.PREFIX}regexgen custom 4\` — Match any character (wildcard)\n\n` +
        `Type \`${config.PREFIX}regexgen cancel\` to reset.`;
      return sock.sendMessage(from, { text: builderMenu }, { quoted: raw });
    }

    // Reset session
    if (sub === "cancel") {
      builderCache.del(sender);
      return sock.sendMessage(from, { text: "✅ Regex builder session cleared." }, { quoted: raw });
    }

    // Process custom steps
    if (sub === "custom") {
      const session = builderCache.get(sender);
      if (!session) {
        return sock.sendMessage(from, { text: `❌ No active builder session. Start one using \`${config.PREFIX}regexgen 6\`.` }, { quoted: raw });
      }

      const param = args[1]?.toLowerCase();

      // Step 1: Character set choice
      if (session.step === 1) {
        const charChoices = {
          "1": { match: "[0-9]", desc: "digits (0-9)" },
          "2": { match: "[a-zA-Z]", desc: "letters (a-z, A-Z)" },
          "3": { match: "[a-zA-Z0-9]", desc: "alphanumeric" },
          "4": { match: ".", desc: "any character" }
        };

        if (!charChoices[param]) {
          return sock.sendMessage(from, { text: "⚠️ Invalid choice. Use 1, 2, 3, or 4." }, { quoted: raw });
        }

        session.data.charset = charChoices[param].match;
        session.data.charsetDesc = charChoices[param].desc;
        session.step = 2;
        builderCache.set(sender, session);

        const step2 =
          `🎨 *Custom Builder — Step 2: Choose length constraints*\n` +
          `You selected: _${session.data.charsetDesc}_\n\n` +
          `Type:\n` +
          `• \`${config.PREFIX}regexgen custom len 1\` — Match 1 or more times (greedy \`+\`)\n` +
          `• \`${config.PREFIX}regexgen custom len 2\` — Match 0 or more times (greedy \`*\`)\n` +
          `• \`${config.PREFIX}regexgen custom len 3 <min> <max>\` — Match custom range (e.g. \`len 3 3 5\` for 3 to 5 characters)\n` +
          `• \`${config.PREFIX}regexgen custom len 4 <exact>\` — Match exact length (e.g. \`len 4 6\` for exactly 6 characters)`;
        return sock.sendMessage(from, { text: step2 }, { quoted: raw });
      }

      // Step 2: Length constraints
      if (session.step === 2 && param === "len") {
        const lenType = args[2];
        let quantifier = "";
        let quantDesc = "";

        if (lenType === "1") {
          quantifier = "+";
          quantDesc = "1 or more times";
        } else if (lenType === "2") {
          quantifier = "*";
          quantDesc = "0 or more times";
        } else if (lenType === "3") {
          const min = args[3];
          const max = args[4];
          if (!min || !max) {
            return sock.sendMessage(from, { text: `⚠️ Please specify min and max lengths.\nExample: \`${config.PREFIX}regexgen custom len 3 3 5\`` }, { quoted: raw });
          }
          quantifier = `{${min},${max}}`;
          quantDesc = `between ${min} and ${max} times`;
        } else if (lenType === "4") {
          const exact = args[3];
          if (!exact) {
            return sock.sendMessage(from, { text: `⚠️ Please specify exact length.\nExample: \`${config.PREFIX}regexgen custom len 4 6\`` }, { quoted: raw });
          }
          quantifier = `{${exact}}`;
          quantDesc = `exactly ${exact} times`;
        } else {
          return sock.sendMessage(from, { text: "⚠️ Invalid constraint. Select 1, 2, 3, or 4." }, { quoted: raw });
        }

        session.data.quantifier = quantifier;
        session.data.quantDesc = quantDesc;
        session.step = 3;
        builderCache.set(sender, session);

        const step3 =
          `⚙️ *Custom Builder — Step 3: Choose flags*\n` +
          `Current pattern: \`/${session.data.charset}${session.data.quantifier}/\`\n\n` +
          `Type:\n` +
          `• \`${config.PREFIX}regexgen custom flags g\` — Global match\n` +
          `• \`${config.PREFIX}regexgen custom flags gi\` — Global & Case-insensitive\n` +
          `• \`${config.PREFIX}regexgen custom flags none\` — No flags`;
        return sock.sendMessage(from, { text: step3 }, { quoted: raw });
      }

      // Step 3: Flags selection & Generation
      if (session.step === 3 && param === "flags") {
        let selectedFlags = args[2] || "";
        if (selectedFlags.toLowerCase() === "none") {
          selectedFlags = "";
        }

        const finalPattern = `${session.data.charset}${session.data.quantifier}`;
        const cleanSelectedFlags = selectedFlags.replace(/[^gimsuy]/g, "");

        const result =
          `🎉 *Nancy Custom Regex Built Successfully!* 🎉\n\n` +
          `• *Pattern:* \`/${finalPattern}/${cleanSelectedFlags}\`\n` +
          `• *Criteria:* Matches ${session.data.charsetDesc} ${session.data.quantDesc}.\n\n` +
          `👉 Test it using: \`${config.PREFIX}regex ${finalPattern} ${cleanSelectedFlags || "g"} | <your_text>\``;

        builderCache.del(sender); // Clear session
        return sock.sendMessage(from, { text: result }, { quoted: raw });
      }
    }

    return sock.sendMessage(from, { text: `❌ Invalid usage. Type \`${config.PREFIX}regexgen\` to view choices.` }, { quoted: raw });
  }
};

// ── REGEX LEARN (TUTORIALS) ──
const regexLearnPlugin = {
  name: "regexlearn",
  aliases: ["regexclass", "regexlessons"],
  category: "developer",
  description: "Educational library and tutorials to learn regex.",
  usage: ".regexlearn [chapter]",
  example: ".regexlearn 1",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const chapters = {
      1: {
        title: "Chapter 1: Basic Characters",
        body:
          `In Regex, certain characters represent categories of text:\n` +
          `• \`.\` (dot) — Matches *any single character* (except newline).\n` +
          `• \`\\d\` — Matches *any digit* (0-9). Same as \`[0-9]\`.\n` +
          `• \`\\w\` — Matches *any word character* (letters, digits, and underscore).\n` +
          `• \`\\s\` — Matches *any whitespace character* (spaces, tabs, newlines).\n\n` +
          `*Examples:*\n` +
          `• \`\\d\\d\\d\` matches three consecutive digits (e.g., "123").\n` +
          `• \`\\w\\w\` matches two word characters (e.g., "hi", "a1").\n\n` +
          `📝 *Practice Task:*\n` +
          `Try writing a regex that matches a phone area code followed by a space and a 3-digit number (e.g., "912 345").\n` +
          `👉 *Answer Pattern:* \`\\d\\d\\d\\s\\d\\d\\d\``
      },
      2: {
        title: "Chapter 2: Anchors & Boundaries",
        body:
          `Anchors do not match characters; instead, they match positions:\n` +
          `• \`^\` (caret) — Asserts the *start* of the string/line.\n` +
          `• \`$\` (dollar) — Asserts the *end* of the string/line.\n` +
          `• \`\\b\` (boundary) — Asserts a *word boundary* (transition between word & non-word characters).\n\n` +
          `*Examples:*\n` +
          `• \`^cat\` matches "cat" only if it starts the text.\n` +
          `• \`\\bcat\\b\` matches "cat" as a whole word, but not inside "caterpillar" or "bobcat".\n\n` +
          `📝 *Practice Task:*\n` +
          `Write a regex that matches a string consisting of exactly 4 digits, nothing else.\n` +
          `👉 *Answer Pattern:* \`^\\d\\d\\d\\d$\``
      },
      3: {
        title: "Chapter 3: Quantifiers",
        body:
          `Quantifiers specify how many times a character should match:\n` +
          `• \`*\` — Matches *0 or more* times.\n` +
          `• \`+\` — Matches *1 or more* times.\n` +
          `• \`?\` — Matches *0 or 1* time (makes character optional).\n` +
          `• \`{n}\` — Matches *exactly n* times.\n` +
          `• \`{n,m}\` — Matches *between n and m* times.\n\n` +
          `*Examples:*\n` +
          `• \`\\d+\` matches one or more digits (e.g., "7", "4092").\n` +
          `• \`colou?r\` matches "color" or "colour".\n\n` +
          `📝 *Practice Task:*\n` +
          `Write a regex that matches a whole number containing between 2 and 4 digits.\n` +
          `👉 *Answer Pattern:* \`^\\d{2,4}$\``
      },
      4: {
        title: "Chapter 4: Groups & Ranges",
        body:
          `Groups and ranges define options and capture matches:\n` +
          `• \`[abc]\` (brackets) — Character set. Matches *a, b, or c*.\n` +
          `• \`[^abc]\` — Negated character set. Matches *any character except a, b, or c*.\n` +
          `• \`[a-z]\` — Range. Matches lowercase letters a through z.\n` +
          `• \`(abc)\` (parentheses) — Captures and groups characters together.\n` +
          `• \`|\` (pipe) — Logical OR. Matches option on left or right.\n\n` +
          `*Examples:*\n` +
          `• \`[A-Z]\\d\` matches a capital letter followed by a digit (e.g., "A1").\n` +
          `• \`(cat|dog)\` matches "cat" or "dog".\n\n` +
          `📝 *Practice Task:*\n` +
          `Write a regex that matches a uppercase letter followed by two digits.\n` +
          `👉 *Answer Pattern:* \`[A-Z]\\d{2}\``
      },
      5: {
        title: "Chapter 5: Lookarounds (Advanced)",
        body:
          `Lookarounds assert conditions without consuming characters:\n` +
          `• \`(?=...)\` — Positive lookahead. Asserts condition matches to the right.\n` +
          `• \`(?!...)\` — Negative lookahead. Asserts condition does *not* match to the right.\n` +
          `• \`(?<=...)\` — Positive lookbehind. Asserts condition matches to the left.\n\n` +
          `*Examples:*\n` +
          `• \`\\d+(?=px)\` matches digits only if they are followed by "px" (e.g. in "100px", matches "100").\n\n` +
          `📝 *Practice Task:*\n` +
          `Write a regex that matches a word character only if it's followed by a percentage sign (\`%\`).\n` +
          `👉 *Answer Pattern:* \`\\w(?=%)\``
      }
    };

    const chapterNum = args[0];

    if (!chapterNum || !chapters[chapterNum]) {
      const text =
        `📚 *NANCY REGEX TUTORIAL CLASSROOM* 📚\n\n` +
        `Master the art of Regular Expressions step-by-step!\n\n` +
        `*Available Chapters:*\n` +
        `• \`${config.PREFIX}regexlearn 1\` — Basic Characters (\\d, \\w, \\s, .)\n` +
        `• \`${config.PREFIX}regexlearn 2\` — Anchors & Boundaries (^, $, \\b)\n` +
        `• \`${config.PREFIX}regexlearn 3\` — Quantifiers (*, +, ?, {n})\n` +
        `• \`${config.PREFIX}regexlearn 4\` — Groups & Ranges ([], (), |)\n` +
        `• \`${config.PREFIX}regexlearn 5\` — Lookarounds (Lookahead/Lookbehind)\n\n` +
        `💡 *Example:* Type \`${config.PREFIX}regexlearn 1\` to start your first lesson!`;
      return sock.sendMessage(from, { text }, { quoted: raw });
    }

    const chap = chapters[chapterNum];
    const header = `📚 *${chap.title}* 📚\n───────────────────────────────────\n\n`;
    await sock.sendMessage(from, { text: header + chap.body }, { quoted: raw });
  }
};

module.exports = [regexTesterPlugin, regexGenPlugin, regexLearnPlugin];
