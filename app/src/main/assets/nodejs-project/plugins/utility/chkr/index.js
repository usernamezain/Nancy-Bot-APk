// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Card Checker & BIN Validation Engine
//  Validates cards via api.chkr.cc and returns BIN information.
//  Commands: .chk, .bin
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

module.exports = [
  {
    name: "chk",
    aliases: ["cardcheck", "cc", "chkr"],
    category: "utility",
    description: "Validate a card string and check status (Live/Die/Unknown).",
    usage: ".chk <cc_number>|<month>|<year>|<cvv>",
    example: ".chk 4242424242424242|12|2030|123",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();

      if (!query) {
        return sock.sendMessage(from, {
          text: `💳 *Card Validator & Checker*\n\n` +
                `*Usage:* \`.chk <card_number>|<month>|<year>|<cvv>\`\n` +
                `*Example:* \`.chk 4242424242424242|12|2030|123\``
        }, { quoted: raw });
      }

      // Basic input normalization (extract CC formatted strings: e.g. 16-19 digits, expiry, cvv)
      // Matches formats like 4242424242424242|12|25|123 or similar separators
      const cleanInput = query.replace(/\s+/g, "");
      const ccMatch = cleanInput.match(/(\d{15,19})[\s|/\\,-]+(\d{2})[\s|/\\,-]+(\d{2,4})[\s|/\\,-]+(\d{3,4})/);
      
      let payloadData = query;
      if (ccMatch) {
        const number = ccMatch[1];
        const month = ccMatch[2];
        let year = ccMatch[3];
        if (year.length === 2) {
          year = "20" + year; // Pad year to 4 digits
        }
        const cvv = ccMatch[4];
        payloadData = `${number}|${month}|${year}|${cvv}`;
      }

      const react = async (emoji) => {
        await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
      };

      await react("⏳");
      const progressMsg = await sock.sendMessage(from, { text: "🔍 *Checking card status... Please wait.*" }, { quoted: raw });

      try {
        const response = await axios.post("https://api.chkr.cc/", {
          data: payloadData
        }, {
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "NancyBot/1.0.0 (Node.js/Axios)"
          },
          timeout: 25000
        });

        const resData = response.data;

        if (!resData || typeof resData.code === "undefined") {
          throw new Error("Invalid API response format");
        }

        // Emoji & styling based on response code:
        // Code 1: Live (Success)
        // Code 0: Die (Failed)
        // Code 2: Unknown
        let statusEmoji = "❓";
        let statusColor = "⚠️";
        if (resData.code === 1) {
          statusEmoji = "✅";
          statusColor = "🟢";
          await react("🟢");
        } else if (resData.code === 0) {
          statusEmoji = "❌";
          statusColor = "🔴";
          await react("🔴");
        } else {
          await react("🟡");
        }

        let responseText = 
          `💳 *Nancy Bot — Card Checker Result*\n\n` +
          `*Input:* \`${payloadData}\`\n` +
          `*Status:* ${statusColor} *${resData.status || "Unknown"}*\n` +
          `*Message:* \`${resData.message || "No message returned"}\`\n\n`;

        if (resData.card) {
          const c = resData.card;
          responseText += 
            `📋 *Card Details:*\n` +
            `• *BIN:* \`${c.card ? c.card.substring(0, 6) : "Unknown"}\`\n` +
            `• *Bank:* \`${c.bank || "N/A"}\`\n` +
            `• *Brand:* \`${c.type || "N/A"}\`\n` +
            `• *Type:* \`${c.category || "N/A"}\`\n`;
          if (c.country) {
            responseText += `• *Country:* ${c.country.emoji || ""} \`${c.country.name || "N/A"}\`\n`;
          }
        }

        responseText += `\n_Checked via ${config.BOT_NAME || "Nancy"}_`;

        await sock.sendMessage(from, {
          text: responseText,
          edit: progressMsg.key
        });

      } catch (err) {
        console.error("Card Check Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, {
          text: `❌ *Checker Error:* Failed to check the card. Service might be down or rejected the request.\n_Details:_ \`${err.message}\``,
          edit: progressMsg.key
        });
      }
    }
  },
  {
    name: "bin",
    aliases: ["binlookup", "checkbin"],
    category: "utility",
    description: "Look up details of a Bank Identification Number (BIN).",
    usage: ".bin <6-8 digit BIN>",
    example: ".bin 424242",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;
      const binInput = args[0]?.trim()?.replace(/[^0-9]/g, "");

      if (!binInput || binInput.length < 6) {
        return sock.sendMessage(from, {
          text: `🔍 *BIN Lookup*\n\n` +
                `*Usage:* \`.bin <6-8 digit BIN>\`\n` +
                `*Example:* \`.bin 424242\``
        }, { quoted: raw });
      }

      const binToQuery = binInput.substring(0, 8);
      const react = async (emoji) => {
        await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
      };

      await react("⏳");
      const progressMsg = await sock.sendMessage(from, { text: `🔍 *Looking up BIN: ${binToQuery}...*` }, { quoted: raw });

      try {
        // Query api.chkr.cc with a dummy card formatting to leverage its validator data engine
        // Format: BIN00000|01|2030|000
        const dummyCard = `${binToQuery.padEnd(16, "0")}|12|2030|123`;
        const response = await axios.post("https://api.chkr.cc/", {
          data: dummyCard
        }, {
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "NancyBot/1.0.0 (Node.js/Axios)"
          },
          timeout: 25000
        });

        const resData = response.data;
        if (!resData || !resData.card) {
          throw new Error("BIN details not found in lookup database.");
        }

        const c = resData.card;
        let responseText = 
          `🔍 *Nancy Bot — BIN Info Result*\n\n` +
          `*BIN query:* \`${binToQuery}\`\n\n` +
          `📋 *Information:*\n` +
          `• *Bank:* \`${c.bank || "N/A"}\`\n` +
          `• *Brand:* \`${c.type || "N/A"}\`\n` +
          `• *Type:* \`${c.category || "N/A"}\`\n`;

        if (c.country) {
          responseText += `• *Country:* ${c.country.emoji || ""} \`${c.country.name || "N/A"}\`\n`;
        }

        responseText += `\n_Checked via ${config.BOT_NAME || "Nancy"}_`;

        await react("✅");
        await sock.sendMessage(from, {
          text: responseText,
          edit: progressMsg.key
        });

      } catch (err) {
        // Fallback to binlist.net or another free public API if the chkr API fails for bin lookup
        try {
          const fallbackRes = await axios.get(`https://lookup.binlist.net/${binToQuery}`, {
            headers: {
              "Accept-Version": "3"
            },
            timeout: 10000
          });
          
          const fd = fallbackRes.data;
          let responseText = 
            `🔍 *Nancy Bot — BIN Info Result (Backup Lookup)*\n\n` +
            `*BIN query:* \`${binToQuery}\`\n\n` +
            `📋 *Information:*\n` +
            `• *Bank:* \`${fd.bank?.name || "N/A"}\`\n` +
            `• *Brand:* \`${fd.scheme || "N/A"}\`\n` +
            `• *Type:* \`${fd.type || "N/A"}\`\n` +
            `• *Category:* \`${fd.brand || "N/A"}\`\n`;

          if (fd.country) {
            responseText += `• *Country:* ${fd.country.emoji || ""} \`${fd.country.name || "N/A"}\`\n`;
          }

          responseText += `\n_Checked via ${config.BOT_NAME || "Nancy"}_`;

          await react("✅");
          await sock.sendMessage(from, {
            text: responseText,
            edit: progressMsg.key
          });

        } catch (fallbackErr) {
          console.error("BIN Lookup Error:", err.message, fallbackErr.message);
          await react("❌");
          await sock.sendMessage(from, {
            text: `❌ *Lookup Error:* Failed to fetch BIN information.\n_Details:_ \`${err.message} / ${fallbackErr.message}\``,
            edit: progressMsg.key
          });
        }
      }
    }
  }
];
