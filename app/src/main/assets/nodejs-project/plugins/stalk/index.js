// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Stalk Plugins
//  WhatsApp profile stalk, GitHub stalk, IP lookup, country info, phone info
//  All use free/public APIs or Baileys built-ins — NO GiftedTech needed.
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

// ── WhatsApp Profile Stalk ────────────────────────────────────────────────
const stalkPlugin = {
  name: "stalk",
  aliases: ["whosthat", "winfo", "wstalk", "wsinfo"],
  category: "stalk",
  description: "Stalk a WhatsApp user's profile (pic, status, name).",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    // Resolve target: mention, reply, or direct number
    const ephem = raw.message?.ephemeralMessage ? raw.message.ephemeralMessage.message : raw.message;
    const ctx = ephem?.extendedTextMessage?.contextInfo;

    let targetJid = null;

    // Priority: mentioned @user > replied user > provided number
    if (ctx?.mentionedJid?.length > 0) {
      targetJid = ctx.mentionedJid[0];
    } else if (ctx?.participant) {
      targetJid = ctx.participant;
    } else if (args[0]) {
      const num = args[0].replace(/[^0-9]/g, "");
      if (num.length >= 7) targetJid = `${num}@s.whatsapp.net`;
    } else if (!from.endsWith("@g.us")) {
      // In DM: stalk the other person
      targetJid = from;
    }

    if (!targetJid) {
      return sock.sendMessage(from, {
        text: [
          "🕵️ *WhatsApp Profile Stalk*",
          "",
          "*Usage:*",
          "• Reply to a message: `.stalk`",
          "• Mention a user:    `.stalk @user`",
          "• By number:         `.stalk 923XXXXXXXXXX`"
        ].join("\n")
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "🔍 *Fetching profile info...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🕵️", key: raw.key } });

      // Get profile picture
      let ppUrl = null;
      try { ppUrl = await sock.profilePictureUrl(targetJid, "image"); } catch {
        try { ppUrl = await sock.profilePictureUrl(targetJid, "preview"); } catch {}
      }

      // Get status/about
      let status = "_(hidden or no status)_";
      try {
        const statusResult = await sock.fetchStatus(targetJid);
        if (statusResult?.status) status = statusResult.status;
      } catch {}

      // Get business profile if available
      let businessName = null;
      try {
        const biz = await sock.getBusinessProfile(targetJid);
        if (biz?.description) businessName = biz.description;
      } catch {}

      await sock.sendMessage(from, { text: "✅ *Profile found!*", edit: loadingMsg.key });

      const number = targetJid.split("@")[0];
      let caption = `*🕵️ WHATSAPP PROFILE STALK*\n\n`;
      caption += `📱 *Number:* +${number}\n`;
      caption += `📝 *Status:* ${status}\n`;
      if (businessName) caption += `💼 *Business:* ${businessName}\n`;
      caption += `\n_Stalked via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });

      if (ppUrl) {
        await sock.sendMessage(from, { image: { url: ppUrl }, caption }, { quoted: raw });
      } else {
        caption += `\n\n_(No profile picture set or hidden)_`;
        await sock.sendMessage(from, { text: caption }, { quoted: raw });
      }

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: `❌ Failed to fetch profile.\n_${err.message}_`, edit: loadingMsg.key });
    }
  }
};

// ── GitHub Profile Stalk ──────────────────────────────────────────────────
const githubStalkPlugin = {
  name: "githubstalk",
  aliases: ["ghstalk", "gitstalk", "stalkgit"],
  category: "stalk",
  description: "Get detailed GitHub profile info for any user.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const username = args[0];
    if (!username) {
      return sock.sendMessage(from, {
        text: "🐙 *GitHub Profile Stalk*\n\n*Usage:* `.githubstalk <username>`\n*Example:* `.githubstalk torvalds`"
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "🔍 *Fetching GitHub profile...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🔍", key: raw.key } });

      // Fetch user + repos concurrently
      const [userRes, reposRes] = await Promise.all([
        axios.get(`https://api.github.com/users/${username}`, { timeout: 15000 }),
        axios.get(`https://api.github.com/users/${username}/repos?sort=stars&per_page=3`, { timeout: 15000 })
      ]);

      const d = userRes.data;
      const repos = reposRes.data;

      await sock.sendMessage(from, { text: "✅ *Profile found!*", edit: loadingMsg.key });

      let caption = `*乂 GITHUB PROFILE STALK 乂*\n\n`;
      caption += `👤 *Username:* ${d.login}\n`;
      caption += `📛 *Name:* ${d.name || "N/A"}\n`;
      caption += `📝 *Bio:* ${d.bio || "No bio."}\n`;
      caption += `🏢 *Company:* ${d.company || "N/A"}\n`;
      caption += `📍 *Location:* ${d.location || "N/A"}\n`;
      caption += `🌐 *Blog:* ${d.blog || "N/A"}\n`;
      caption += `📦 *Public Repos:* ${d.public_repos}\n`;
      caption += `👥 *Followers:* ${d.followers.toLocaleString()}\n`;
      caption += `➡️ *Following:* ${d.following.toLocaleString()}\n`;
      caption += `📅 *Joined:* ${new Date(d.created_at).toDateString()}\n\n`;

      if (repos.length > 0) {
        caption += `⭐ *Top Repos:*\n`;
        repos.forEach((r, i) => {
          caption += `${i + 1}. *${r.name}* — ⭐${r.stargazers_count} 🍴${r.forks_count}\n`;
        });
        caption += "\n";
      }

      caption += `🔗 ${d.html_url}\n\n_Stalked via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, {
        image: { url: d.avatar_url },
        caption
      }, { quoted: raw });

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      const is404 = err.response?.status === 404;
      await sock.sendMessage(from, {
        text: is404 ? `❌ GitHub user *${username}* not found.` : "❌ Failed to fetch GitHub profile.",
        edit: loadingMsg.key
      });
    }
  }
};

// ── IP Address Geolocation ────────────────────────────────────────────────
const ipPlugin = {
  name: "ip",
  aliases: ["iplookup", "ipinfo", "geoip", "iptrace"],
  category: "stalk",
  description: "Lookup geolocation info for an IP address. (ip-api.com, free)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const ip = args[0];
    if (!ip) {
      return sock.sendMessage(from, {
        text: "🌐 *IP Lookup*\n\n*Usage:* `.ip <address>`\n*Example:* `.ip 8.8.8.8`"
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "🌐 *Looking up IP...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🌐", key: raw.key } });

      const { data } = await axios.get(`http://ip-api.com/json/${ip}?fields=status,message,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,query`, { timeout: 10000 });

      if (data.status === "fail") {
        await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
        return sock.sendMessage(from, { text: `❌ IP lookup failed: ${data.message}`, edit: loadingMsg.key });
      }

      await sock.sendMessage(from, { text: "✅ *IP Info Retrieved!*", edit: loadingMsg.key });

      const flagEmoji = data.countryCode ? [...data.countryCode].map(c => String.fromCodePoint(c.charCodeAt(0) + 127397)).join("") : "🏳";

      let text = `*乂 IP LOOKUP 乂*\n\n`;
      text += `🔍 *IP:* \`${data.query}\`\n`;
      text += `${flagEmoji} *Country:* ${data.country} (${data.countryCode})\n`;
      text += `🏙️ *City:* ${data.city}, ${data.regionName}\n`;
      text += `📮 *ZIP:* ${data.zip || "N/A"}\n`;
      text += `🌍 *Coordinates:* ${data.lat}, ${data.lon}\n`;
      text += `🕐 *Timezone:* ${data.timezone}\n`;
      text += `📡 *ISP:* ${data.isp}\n`;
      text += `🏢 *Org:* ${data.org || "N/A"}\n`;
      text += `🔢 *AS:* ${data.as || "N/A"}\n\n`;
      text += `_Looked up via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text }, { quoted: raw });

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to lookup IP.", edit: loadingMsg.key });
    }
  }
};

// ── Country Info Stalk ────────────────────────────────────────────────────
const countryPlugin = {
  name: "country",
  aliases: ["countryinfo", "nation", "cinfo"],
  category: "stalk",
  description: "Get detailed info about any country. (restcountries.com, free)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const query = args.join(" ");
    if (!query) {
      return sock.sendMessage(from, {
        text: "🌍 *Country Info*\n\n*Usage:* `.country <name or code>`\n*Example:* `.country Pakistan`"
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "🌍 *Fetching country data...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🌍", key: raw.key } });

      const { data } = await axios.get(`https://restcountries.com/v3.1/name/${encodeURIComponent(query)}?fullText=false`, { timeout: 10000 });

      const c = data[0];
      const nativeName = Object.values(c.name.nativeName || {})[0]?.common || c.name.common;
      const currencies = Object.values(c.currencies || {}).map(cur => `${cur.name} (${cur.symbol})`).join(", ");
      const languages = Object.values(c.languages || {}).join(", ");
      const capital = c.capital?.[0] || "N/A";
      const region = `${c.region} / ${c.subregion || ""}`;
      const pop = c.population?.toLocaleString() || "N/A";
      const flagUrl = c.flags?.png;

      await sock.sendMessage(from, { text: "✅ *Country found!*", edit: loadingMsg.key });

      let caption = `*乂 COUNTRY INFO 乂*\n\n`;
      caption += `${c.flag || "🏳"} *Name:* ${c.name.common}\n`;
      caption += `📛 *Native Name:* ${nativeName}\n`;
      caption += `🏛️ *Capital:* ${capital}\n`;
      caption += `🌍 *Region:* ${region}\n`;
      caption += `👥 *Population:* ${pop}\n`;
      caption += `🗣️ *Languages:* ${languages || "N/A"}\n`;
      caption += `💰 *Currency:* ${currencies || "N/A"}\n`;
      caption += `📞 *Phone Code:* +${c.idd?.root?.replace("+", "")}${(c.idd?.suffixes || [])[0] || ""}\n`;
      caption += `🚗 *Driving Side:* ${c.car?.side || "N/A"}\n`;
      caption += `🌐 *TLD:* ${(c.tld || []).join(", ") || "N/A"}\n\n`;
      caption += `_Info via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });

      if (flagUrl) {
        await sock.sendMessage(from, { image: { url: flagUrl }, caption }, { quoted: raw });
      } else {
        await sock.sendMessage(from, { text: caption }, { quoted: raw });
      }

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      const is404 = err.response?.status === 404;
      await sock.sendMessage(from, {
        text: is404 ? `❌ Country *${query}* not found.` : "❌ Failed to fetch country info.",
        edit: loadingMsg.key
      });
    }
  }
};

// ── Phone Number Info (offline, libphonenumber-js) ────────────────────────
const phonePlugin = {
  name: "phoneinfo",
  aliases: ["phone", "numinfo", "checknum"],
  category: "stalk",
  description: "Parse and validate a phone number offline.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const numInput = args[0];
    if (!numInput) {
      return sock.sendMessage(from, {
        text: "📱 *Phone Info*\n\n*Usage:* `.phone +923XXXXXXXXX`\n_Include country code with +_"
      }, { quoted: raw });
    }

    try {
      // Dynamic import to avoid startup errors if not installed
      const { parsePhoneNumber, isValidPhoneNumber } = require("libphonenumber-js");

      let phone;
      try {
        phone = parsePhoneNumber(numInput);
      } catch {
        return sock.sendMessage(from, { text: "❌ Invalid phone number format. Include country code: `+923XXXXXXXXX`" }, { quoted: raw });
      }

      const valid = isValidPhoneNumber(numInput);
      const countryCode = phone.country || "Unknown";

      // Get country name
      let countryName = "Unknown";
      try {
        const { data } = await axios.get(`https://restcountries.com/v3.1/alpha/${countryCode}?fields=name,flag`, { timeout: 5000 });
        countryName = data.name?.common || countryCode;
      } catch {}

      let text = `*乂 PHONE NUMBER INFO 乂*\n\n`;
      text += `📱 *Number:* ${phone.formatInternational()}\n`;
      text += `📋 *E.164:* ${phone.format("E.164")}\n`;
      text += `🏷️ *National:* ${phone.formatNational()}\n`;
      text += `📞 *Country Code:* +${phone.countryCallingCode}\n`;
      text += `🏳️ *Country:* ${countryName} (${countryCode})\n`;
      text += `✅ *Valid:* ${valid ? "Yes ✅" : "No ❌"}\n`;
      text += `📡 *Type:* ${phone.getType() || "Unknown"}\n\n`;
      text += `_Parsed offline via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text }, { quoted: raw });

    } catch (err) {
      await sock.sendMessage(from, { text: `❌ Phone parsing failed: ${err.message}` }, { quoted: raw });
    }
  }
};

module.exports = [stalkPlugin, githubStalkPlugin, ipPlugin, countryPlugin, phonePlugin];
