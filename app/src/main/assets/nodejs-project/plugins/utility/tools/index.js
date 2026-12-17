// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Utility Plugins
//  math, jid, pfp, note, randomuser, microlink, savefile, locallist, mediasend
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const { evaluate } = require("mathjs");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const fs = require("fs-extra");
const path = require("path");
const crypto = require("crypto");

// ── Math Calculator ───────────────────────────────────────────────────────
const mathPlugin = {
  name: "math",
  aliases: ["calc", "calculate"],
  category: "utility",
  description: "Calculate complex math expressions.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const query = args.join(" ");
    if (!query) {
      return sock.sendMessage(from, {
        text: "🔢 *Math Assistant*\n\n*Usage:* `.math <expression>`\n*Example:* `.math 2 + 3 * (5 ^ 2)`"
      }, { quoted: raw });
    }

    try {
      await sock.sendMessage(from, { react: { text: "🔢", key: raw.key } });
      const result = evaluate(query);
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, {
        text: `*乂 MATH RESULT 乂*\n\n📝 *Expression:* ${query}\n🎯 *Result:* ${result}\n\n_Calculated via ${config.BOT_NAME}_`
      }, { quoted: raw });
    } catch (error) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ *Invalid Expression:* Please check your math syntax." }, { quoted: raw });
    }
  }
};

// ── JID Info ─────────────────────────────────────────────────────────────
const jidPlugin = {
  name: "jid",
  aliases: ["getjid", "id", "who"],
  category: "utility",
  description: "Get the WhatsApp JID of a user, group, or yourself.",
  async execute(sock, m) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const isGroup = from.endsWith("@g.us");
    const sender = isGroup ? raw.key.participant : from;
    const lines = ["📋 *JID Information*", ""];

    const ctx = raw.message?.extendedTextMessage?.contextInfo;
    if (ctx?.participant) {
      lines.push("💬 *Replied User JID:*");
      lines.push(`\`${ctx.participant}\``);
      lines.push("");
    }
    lines.push("👤 *Your JID:*");
    lines.push(`\`${sender}\``);
    lines.push("");
    if (isGroup) {
      lines.push("👥 *Group JID:*");
      lines.push(`\`${from}\``);
      lines.push("");
    }
    lines.push("🤖 *Bot JID:*");
    lines.push(`\`${sock.user.id}\``);

    await sock.sendMessage(from, { text: lines.join("\n") }, { quoted: raw });
  }
};

// ── Profile Picture ───────────────────────────────────────────────────────
const pfpPlugin = {
  name: "pfp",
  aliases: ["dp", "profilepic", "getpfp", "getdp"],
  category: "utility",
  description: "Get the profile picture of a user or group.",
  async execute(sock, m) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const isGroup = from.endsWith("@g.us");
    let targetJid = null, label = "";

    const ctx = raw.message?.extendedTextMessage?.contextInfo;
    if (ctx?.participant) {
      targetJid = ctx.participant; label = "User (replied)";
    } else if (isGroup) {
      targetJid = from; label = "This Group";
    } else {
      targetJid = from; label = "You";
    }

    try {
      await sock.sendMessage(from, { react: { text: "🔍", key: raw.key } });
      let ppUrl;
      try {
        ppUrl = await sock.profilePictureUrl(targetJid, "image");
      } catch {
        try {
          ppUrl = await sock.profilePictureUrl(targetJid, "preview");
        } catch {
          ppUrl = null;
        }
      }

      if (!ppUrl) {
        await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
        return sock.sendMessage(from, {
          text: `❌ No profile picture found for *${label}*\n_They may have set privacy to 'Nobody'._`
        }, { quoted: raw });
      }

      await sock.sendMessage(from, {
        image: { url: ppUrl },
        caption: `🖼️ *Profile Picture*\n👤 *${label}*\n\n_JID:_ \`${targetJid}\``
      }, { quoted: raw });
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: `❌ Failed to fetch profile picture.\n_${err.message}_` }, { quoted: raw });
    }
  }
};

// ── Random User Generator ─────────────────────────────────────────────────
const randomUserPlugin = {
  name: "randomuser",
  aliases: ["fakeuser", "person", "genuser"],
  category: "utility",
  description: "Generate a random user profile.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    let gender = "", nat = "";
    args.forEach(arg => {
      const a = arg.toLowerCase();
      if (a === "male" || a === "female") gender = a;
      if (a.length === 2) nat = a;
    });

    let apiUrl = "https://randomuser.me/api/";
    const params = [];
    if (gender) params.push(`gender=${gender}`);
    if (nat) params.push(`nat=${nat}`);
    if (params.length > 0) apiUrl += `?${params.join("&")}`;

    const loadingMsg = await sock.sendMessage(from, { text: "👤 *Generating Random Persona...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "👤", key: raw.key } });
      const { data } = await axios.get(apiUrl, { timeout: 15000 });
      const user = data.results[0];

      let text = `*乂 RANDOM PERSONA 乂*\n\n`;
      text += `👤 *Name:* ${user.name.title} ${user.name.first} ${user.name.last}\n`;
      text += `⚧ *Gender:* ${user.gender.toUpperCase()}\n`;
      text += `🎂 *Age:* ${user.dob.age}\n`;
      text += `📧 *Email:* ${user.email}\n`;
      text += `📱 *Phone:* ${user.phone}\n`;
      text += `📍 *Location:* ${user.location.city}, ${user.location.country}\n`;
      text += `🔓 *Login:* ${user.login.username}\n\n`;
      text += `_Generated via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { text: "✅ *Persona Generated!*", edit: loadingMsg.key });
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });

      if (user.picture?.large) {
        await sock.sendMessage(from, { image: { url: user.picture.large }, caption: text }, { quoted: raw });
      } else {
        await sock.sendMessage(from, { text }, { quoted: raw });
      }
    } catch (error) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to generate persona.", edit: loadingMsg.key });
    }
  }
};

// ── Microlink Web Preview ─────────────────────────────────────────────────
const microlinkPlugin = {
  name: "microlink",
  aliases: ["mlink", "ssweb", "webinfo", "webpreview"],
  category: "utility",
  description: "Get metadata and screenshot of any website.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];
    if (!url) {
      return sock.sendMessage(from, {
        text: "🔗 *Web Preview*\n\n*Usage:* `.mlink <url>`\n*Example:* `.mlink https://google.com`"
      }, { quoted: raw });
    }
    if (!url.startsWith("http")) {
      return sock.sendMessage(from, { text: "❌ *Invalid URL:* Please include http:// or https://" }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "🔍 *Analyzing Website...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🌐", key: raw.key } });
      const { data } = await axios.get(`https://api.microlink.io/?url=${encodeURIComponent(url)}&screenshot=true&meta=true`, { timeout: 20000 });
      
      await sock.sendMessage(from, { text: "✅ *Website Captured!*", edit: loadingMsg.key });

      if (data.status === "fail") {
        return sock.sendMessage(from, { text: `❌ Failed to process URL: ${data.message || "Unknown error"}` }, { quoted: raw });
      }

      const { title, description, image, publisher, date } = data.data;
      const screenshotUrl = data.data.screenshot?.url;

      let text = `*乂 WEB PREVIEW 乂*\n\n`;
      text += `🌐 *Title:* ${title || "No Title"}\n`;
      if (description) text += `📝 *Description:* ${description.slice(0, 200)}...\n`;
      if (publisher) text += `🏢 *Publisher:* ${publisher}\n`;
      text += `🔗 *Source:* ${url}\n\n`;
      text += `_Captured via ${config.BOT_NAME}_`;

      const mediaUrl = screenshotUrl || (image?.url);
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });

      if (mediaUrl) {
        await sock.sendMessage(from, { image: { url: mediaUrl }, caption: text }, { quoted: raw });
      } else {
        await sock.sendMessage(from, { text }, { quoted: raw });
      }
    } catch (error) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to fetch website data. The site might be blocking previews.", edit: loadingMsg.key });
    }
  }
};

module.exports = [mathPlugin, jidPlugin, pfpPlugin, randomUserPlugin, microlinkPlugin];
