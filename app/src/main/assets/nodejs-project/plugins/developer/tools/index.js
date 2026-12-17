// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Developer Tools
//  dns, github, npm, stackoverflow, httpstatus, compile (ownerOnly), whois
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const dns = require("node:dns").promises;
const util = require("util");
const { STATUS_CODES } = require("http");
const moment = require("moment-timezone");

// ── DNS Lookup ─────────────────────────────────────────────────────────────
const dnsPlugin = {
  name: "dns",
  category: "developer",
  description: "Lookup DNS records for a domain.",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const domain = args[0];
    if (!domain) {
      return sock.sendMessage(from, {
        text: "*❌ Error:* No domain provided.\n\n*Usage:* `.dns <domain>`\n*Example:* `.dns google.com`"
      }, { quoted: raw });
    }

    try {
      await sock.sendMessage(from, { text: `🌐 Looking up DNS records for *${domain}*...` }, { quoted: raw });
      const results = {};
      try { results.A = await dns.resolve4(domain); } catch (e) {}
      try { results.AAAA = await dns.resolve6(domain); } catch (e) {}
      try { results.MX = await dns.resolveMx(domain); } catch (e) {}
      try { results.NS = await dns.resolveNs(domain); } catch (e) {}
      try { results.TXT = await dns.resolveTxt(domain); } catch (e) {}

      let output = `*DNS Records for ${domain}:*\n\n`;
      for (const [type, data] of Object.entries(results)) {
        if (data && data.length > 0) output += `*${type}:*\n${util.inspect(data)}\n\n`;
      }
      if (output === `*DNS Records for ${domain}:*\n\n`) output = `*❌ No DNS records found for ${domain}.*`;

      await sock.sendMessage(from, { text: output.trim() }, { quoted: raw });
    } catch (err) {
      await sock.sendMessage(from, { text: `*❌ DNS Lookup Failed:*\n${err.message}` }, { quoted: raw });
    }
  }
};


// ── NPM Package Search ────────────────────────────────────────────────────
const npmPlugin = {
  name: "npm",
  aliases: ["package", "npminfo"],
  category: "developer",
  description: "Search for a package on the NPM registry.",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const packageName = args[0];
    if (!packageName) {
      return sock.sendMessage(from, {
        text: "📦 *NPM Package Search*\n\n*Usage:* `.npm <package_name>`\n*Example:* `.npm axios`"
      }, { quoted: raw });
    }

    try {
      await sock.sendMessage(from, { react: { text: "🔍", key: raw.key } });
      const { data } = await axios.get(`https://registry.npmjs.org/${packageName}`, { timeout: 15000 });
      const latestVersion = data["dist-tags"].latest;
      const versionInfo = data.versions[latestVersion];

      let text = `📦 *NPM: ${data.name}*\n\n`;
      text += `📝 *Description:* ${data.description || "N/A"}\n`;
      text += `🏷️ *Latest Version:* ${latestVersion}\n`;
      text += `👤 *Author:* ${data.author?.name || "Unknown"}\n`;
      text += `⚖️ *License:* ${data.license || "None"}\n`;
      text += `🔗 *Homepage:* ${data.homepage || "N/A"}\n\n`;
      text += `*Installation:*\n\`npm install ${data.name}\``;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text }, { quoted: raw });
    } catch (error) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: `❌ Package *${packageName}* not found.` }, { quoted: raw });
    }
  }
};

// ── StackOverflow Search ──────────────────────────────────────────────────
// ── HTTP Status Code ──────────────────────────────────────────────────────
const httpStatusPlugin = {
  name: "httpstatus",
  aliases: ["statuscode", "httpcode"],
  category: "developer",
  description: "Get visual info for HTTP status codes.",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const code = args[0];
    if (!code) {
      return sock.sendMessage(from, {
        text: "🌐 *HTTP Status Helper*\n\n*Usage:* `.statuscode <code>`\n*Example:* `.statuscode 404`"
      }, { quoted: raw });
    }

    try {
      const imageUrl = `https://http.cat/${code}.jpg`;
      const description = STATUS_CODES[code] || "Unknown Status";
      try {
        await axios.head(imageUrl, { timeout: 10000 });
      } catch (e) {
        return sock.sendMessage(from, { text: `❌ Invalid or unsupported HTTP status code: ${code}` }, { quoted: raw });
      }

      await sock.sendMessage(from, {
        image: { url: imageUrl },
        caption: `🌐 *HTTP ${code}: ${description}*`
      }, { quoted: raw });
    } catch (error) {
      await sock.sendMessage(from, { text: "❌ Failed to fetch status code info." }, { quoted: raw });
    }
  }
};

// ── JS Compiler/Eval (owner only) ────────────────────────────────────────
const compilePlugin = {
  name: "compile",
  aliases: ["js", "eval"],
  category: "developer",
  ownerOnly: true,
  description: "Run JavaScript code and return the output. (Owner only)",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const code = args.join(" ");
    if (!code) return sock.sendMessage(from, { text: "Please provide JavaScript code to run." }, { quoted: raw });

    let logs = [];
    const customConsole = {
      log: (...a) => logs.push(a.map(x => (typeof x === "object" ? util.inspect(x) : x)).join(" ")),
      error: (...a) => logs.push("ERROR: " + a.map(x => (typeof x === "object" ? util.inspect(x) : x)).join(" ")),
      warn: (...a) => logs.push("WARN: " + a.map(x => (typeof x === "object" ? util.inspect(x) : x)).join(" ")),
    };

    try {
      const context = { sock, m: raw, args, console: customConsole, require, process, fs: require("fs-extra"), path: require("path"), util, Buffer };
      const fn = new Function(...Object.keys(context), `return (async () => { ${code} })()`);
      const result = await fn(...Object.values(context));

      let finalOutput = "";
      if (logs.length > 0) finalOutput += `*Console:*\n${logs.join("\n")}\n\n`;
      if (result !== undefined) finalOutput += `*Result:*\n${util.inspect(result)}`;
      if (!finalOutput) finalOutput = "Executed successfully with no output.";

      await sock.sendMessage(from, { text: finalOutput }, { quoted: raw });
    } catch (err) {
      let msg = `*Error:*\n${err.stack || err.message}`;
      if (logs.length > 0) msg = `*Console (before error):*\n${logs.join("\n")}\n\n` + msg;
      await sock.sendMessage(from, { text: msg }, { quoted: raw });
    }
  }
};

module.exports = [dnsPlugin, npmPlugin, httpStatusPlugin, compilePlugin];
