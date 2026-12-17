// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — WHOIS Lookup
//  Uses the 'whois' npm package (no API key required)
// ─────────────────────────────────────────────────────────────────────────────

const whois = require("whois");
const util = require("util");

const whoisLookup = util.promisify(whois.lookup);

module.exports = {
  name: "whois",
  category: "developer",
  description: "Pulls WHOIS data for a domain.",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const domain = args[0];
    if (!domain) {
      return sock.sendMessage(from, {
        text: "*❌ Error:* No domain provided.\n\n*Usage:* `.whois <domain>`\n*Example:* `.whois google.com`"
      }, { quoted: raw });
    }

    try {
      await sock.sendMessage(from, { text: `🔍 Fetching WHOIS data for *${domain}*...` }, { quoted: raw });
      const data = await whoisLookup(domain);
      // Trim to avoid WhatsApp length limits
      const trimmed = data.length > 3000 ? data.substring(0, 3000) + "\n\n...(truncated)" : data;
      await sock.sendMessage(from, {
        text: `*WHOIS Data for ${domain}:*\n\n\`\`\`\n${trimmed}\n\`\`\``
      }, { quoted: raw });
    } catch (err) {
      await sock.sendMessage(from, {
        text: `*❌ WHOIS Failed:*\n${err.message}`
      }, { quoted: raw });
    }
  }
};
