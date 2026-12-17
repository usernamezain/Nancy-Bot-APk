// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Group Management Plugins
//  tagall, tag, groupinfo, kick, add, promote, demote
// ─────────────────────────────────────────────────────────────────────────────

const { checkGroupPerms, findParticipant } = require("../../../lib/groupHelper");

// ── Tag All Members ───────────────────────────────────────────────────────
const tagAllPlugin = {
  name: "tagall",
  aliases: ["everyone", "all", "pingall"],
  category: "group",
  groupOnly: true,
  description: "Tag every member in the group.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    let perms;
    try {
      perms = await checkGroupPerms(sock, m, config);
    } catch {
      return sock.sendMessage(from, { text: "❌ Failed to fetch group metadata." }, { quoted: raw });
    }

    if (!perms.isAdmin) {
      return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
    }

    const participants = perms.groupMetadata.participants || [];
    const message = args.join(" ") || "No Message";
    let text = `*乂 TAG ALL MEMBERS 乂*\n\n📢 *Message:* ${message}\n\n`;
    participants.forEach((p, index) => {
      text += `${index + 1}. @${(p.id || "").split("@")[0]}\n`;
    });
    text += `\n_Total: ${participants.length}_`;

    await sock.sendMessage(from, { text, mentions: participants.map(p => p.id) }, { quoted: raw });
  }
};

// ── Ghost Tag ─────────────────────────────────────────────────────────────
const tagPlugin = {
  name: "tag",
  aliases: ["hidetag", "ghosttag"],
  category: "group",
  groupOnly: true,
  description: "Mention everyone silently with a custom message.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    let perms;
    try {
      perms = await checkGroupPerms(sock, m, config);
    } catch {
      return sock.sendMessage(from, { text: "❌ Failed to fetch group metadata." }, { quoted: raw });
    }

    if (!perms.isAdmin) {
      return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
    }

    const participants = perms.groupMetadata.participants || [];
    let message = args.join(" ");
    const ephem = raw.message?.ephemeralMessage ? raw.message.ephemeralMessage.message : raw.message;
    if (!message && ephem?.extendedTextMessage?.contextInfo?.quotedMessage) {
      message = ephem.extendedTextMessage.contextInfo.quotedMessage.conversation ||
        ephem.extendedTextMessage.contextInfo.quotedMessage.extendedTextMessage?.text;
    }
    if (!message) return sock.sendMessage(from, { text: "❌ Please provide a message or reply to one." }, { quoted: raw });

    await sock.sendMessage(from, { text: message, mentions: participants.map(p => p.id) });
  }
};

// ── Group Info ─────────────────────────────────────────────────────────────
const groupInfoPlugin = {
  name: "groupinfo",
  aliases: ["ginfo", "gcinfo"],
  category: "group",
  description: "Display information about a group.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const loadingMsg = await sock.sendMessage(from, { text: "🔍 *Fetching Group Metadata...*" }, { quoted: raw });

    try {
      let groupMetadata;
      const linkRegex = /chat.whatsapp.com\/([0-9A-Za-z]{20,24})/i;
      const match = args[0]?.match(linkRegex);

      if (match) {
        groupMetadata = await sock.groupGetInviteInfo(match[1]);
      } else {
        if (!from.endsWith("@g.us")) {
          return sock.sendMessage(from, { text: "❌ Use this command in a group or provide a group link.", edit: loadingMsg.key });
        }
        groupMetadata = await sock.groupMetadata(from);
      }

      let pp;
      try { pp = await sock.profilePictureUrl(groupMetadata.id, "image"); } catch { pp = "https://i.imgur.com/2wzGhpF.jpeg"; }

      const participants = groupMetadata.participants || [];
      const admins = participants.filter(p => p.admin).map(p => `@${p.id.split("@")[0]}`);
      const owner = groupMetadata.owner || participants.find(p => p.admin === "superadmin")?.id || "Unknown";

      let text = `*乂 GROUP INFORMATION 乂*\n\n`;
      text += `📝 *Name:* ${groupMetadata.subject}\n`;
      text += `🆔 *ID:* ${groupMetadata.id}\n`;
      text += `👑 *Owner:* @${owner.split("@")[0]}\n`;
      text += `👥 *Members:* ${participants.length}\n`;
      text += `👮 *Admins:* ${admins.length}\n`;
      text += `📅 *Created:* ${groupMetadata.creation ? new Date(groupMetadata.creation * 1000).toLocaleString() : "Unknown"}\n\n`;
      text += `📌 *Description:*\n_${groupMetadata.desc?.toString() || "No description."}_\n\n`;
      if (admins.length > 0) text += `🛡️ *Admins:* ${admins.join(", ")}\n\n`;
      text += `_Generated via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { text: "✅ *Metadata Retrieved!*", edit: loadingMsg.key });
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, {
        image: { url: pp },
        caption: text,
        mentions: [...participants.filter(p => p.admin).map(p => p.id), owner]
      }, { quoted: raw });

    } catch (error) {
      await sock.sendMessage(from, { text: "❌ Failed to fetch group info.", edit: loadingMsg.key });
    }
  }
};

// ── Group Member Management ────────────────────────────────────────────────
const kickPlugin = {
  name: "kick",
  aliases: ["remove"],
  category: "group",
  groupOnly: true,
  description: "Remove a member from the group.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    let perms;
    try {
      perms = await checkGroupPerms(sock, m, config);
    } catch {
      return sock.sendMessage(from, { text: "❌ Failed to fetch group metadata." }, { quoted: raw });
    }

    if (!perms.isAdmin) return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
    if (!perms.isBotAdmin) return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to kick members." }, { quoted: raw });

    const ephem = raw.message?.ephemeralMessage ? raw.message.ephemeralMessage.message : raw.message;
    let users = ephem?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    if (ephem?.extendedTextMessage?.contextInfo?.quotedMessage && ephem?.extendedTextMessage?.contextInfo?.participant) {
      users.push(ephem.extendedTextMessage.contextInfo.participant);
    }
    if (users.length === 0 && args && args[0]) {
      const clean = args[0].replace(/[^0-9]/g, "");
      if (clean.length >= 7) users.push(`${clean}@s.whatsapp.net`);
    }
    if (users.length === 0) return sock.sendMessage(from, { text: "❌ Please mention or reply to the user you want to kick." }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "👢", key: raw.key } });
      const targetJids = users.map(u => {
        const p = findParticipant(perms.groupMetadata.participants, u, sock);
        return p?.id || u;
      });
      await sock.groupParticipantsUpdate(from, targetJids, "remove");
      await sock.sendMessage(from, { text: `✅ Successfully removed ${targetJids.length} member(s).` }, { quoted: raw });
    } catch (e) {
      sock.sendMessage(from, { text: `❌ Failed to kick user: ${e.message}` }, { quoted: raw });
    }
  }
};

const addPlugin = {
  name: "add",
  aliases: ["addmember"],
  category: "group",
  groupOnly: true,
  description: "Add a member to the group.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    let perms;
    try {
      perms = await checkGroupPerms(sock, m, config);
    } catch {
      return sock.sendMessage(from, { text: "❌ Failed to fetch group metadata." }, { quoted: raw });
    }

    if (!perms.isAdmin) return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
    if (!perms.isBotAdmin) return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to add members." }, { quoted: raw });

    const user = args[0]?.replace(/[^0-9]/g, "");
    if (!user) return sock.sendMessage(from, { text: "❌ Please provide a phone number.\n*Example:* `.add 923124030056`" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "➕", key: raw.key } });
      const response = await sock.groupParticipantsUpdate(from, [user + "@s.whatsapp.net"], "add");
      if (response && response[0] && response[0].status === "403") {
        await sock.sendMessage(from, { text: "❌ Failed. User has privacy settings enabled." }, { quoted: raw });
      } else {
        await sock.sendMessage(from, { text: "✅ User added successfully." }, { quoted: raw });
      }
    } catch (e) {
      sock.sendMessage(from, { text: `❌ Failed to add user: ${e.message}` }, { quoted: raw });
    }
  }
};

const promotePlugin = {
  name: "promote",
  aliases: ["admin"],
  category: "group",
  groupOnly: true,
  description: "Promote a member to admin.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    let perms;
    try {
      perms = await checkGroupPerms(sock, m, config);
    } catch {
      return sock.sendMessage(from, { text: "❌ Failed to fetch group metadata." }, { quoted: raw });
    }

    if (!perms.isAdmin) return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
    if (!perms.isBotAdmin) return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to promote members." }, { quoted: raw });

    const ephem = raw.message?.ephemeralMessage ? raw.message.ephemeralMessage.message : raw.message;
    let users = ephem?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    if (ephem?.extendedTextMessage?.contextInfo?.quotedMessage && ephem?.extendedTextMessage?.contextInfo?.participant) {
      users.push(ephem.extendedTextMessage.contextInfo.participant);
    }
    if (users.length === 0 && args && args[0]) {
      const clean = args[0].replace(/[^0-9]/g, "");
      if (clean.length >= 7) users.push(`${clean}@s.whatsapp.net`);
    }
    if (users.length === 0) return sock.sendMessage(from, { text: "❌ Please mention or reply to the user to promote." }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "⭐", key: raw.key } });
      const targetJids = users.map(u => {
        const p = findParticipant(perms.groupMetadata.participants, u, sock);
        return p?.id || u;
      });
      await sock.groupParticipantsUpdate(from, targetJids, "promote");
      await sock.sendMessage(from, { text: "✅ Successfully promoted to admin." }, { quoted: raw });
    } catch (e) {
      sock.sendMessage(from, { text: `❌ Failed to promote user: ${e.message}` }, { quoted: raw });
    }
  }
};

const demotePlugin = {
  name: "demote",
  aliases: ["depromote", "unadmin"],
  category: "group",
  groupOnly: true,
  description: "Demote an admin to member.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    let perms;
    try {
      perms = await checkGroupPerms(sock, m, config);
    } catch {
      return sock.sendMessage(from, { text: "❌ Failed to fetch group metadata." }, { quoted: raw });
    }

    if (!perms.isAdmin) return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
    if (!perms.isBotAdmin) return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to demote members." }, { quoted: raw });

    const ephem = raw.message?.ephemeralMessage ? raw.message.ephemeralMessage.message : raw.message;
    let users = ephem?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    if (ephem?.extendedTextMessage?.contextInfo?.quotedMessage && ephem?.extendedTextMessage?.contextInfo?.participant) {
      users.push(ephem.extendedTextMessage.contextInfo.participant);
    }
    if (users.length === 0 && args && args[0]) {
      const clean = args[0].replace(/[^0-9]/g, "");
      if (clean.length >= 7) users.push(`${clean}@s.whatsapp.net`);
    }
    if (users.length === 0) return sock.sendMessage(from, { text: "❌ Please mention or reply to the admin to demote." }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "📉", key: raw.key } });
      const targetJids = users.map(u => {
        const p = findParticipant(perms.groupMetadata.participants, u, sock);
        return p?.id || u;
      });
      await sock.groupParticipantsUpdate(from, targetJids, "demote");
      await sock.sendMessage(from, { text: "✅ Successfully demoted to member." }, { quoted: raw });
    } catch (e) {
      sock.sendMessage(from, { text: `❌ Failed to demote user: ${e.message}` }, { quoted: raw });
    }
  }
};

module.exports = [tagAllPlugin, tagPlugin, groupInfoPlugin, kickPlugin, addPlugin, promotePlugin, demotePlugin];
