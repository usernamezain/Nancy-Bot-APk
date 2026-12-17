// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Extra Group Management Suite
//  11 Group Administration Commands: mute, unmute, setname, setdesc, setpp,
//  link, revoke, admins, tagadmin, leave, join.
// ─────────────────────────────────────────────────────────────────────────────

const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const { downloadMedia } = require("../../lib/utils");

// Helper function to check if the sender is admin or owner, and if bot is admin
async function checkGroupPermissions(sock, m, config) {
  const { checkGroupPerms } = require("../../lib/groupHelper");
  return await checkGroupPerms(sock, m, config);
}

module.exports = [
  // 1. Mute group
  {
    name: "mute",
    aliases: ["lock"],
    category: "group",
    groupOnly: true,
    description: "Mutes the group (announcement mode, Admins only).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      try {
        const perms = await checkGroupPermissions(sock, m, config);
        if (!perms.isOwner && !perms.isAdmin) {
          return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
        }
        if (!perms.isBotAdmin) {
          return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to change group settings." }, { quoted: raw });
        }
        await sock.groupSettingUpdate(from, "announcement");
        await sock.sendMessage(from, { text: "🔒 *Group Muted:* Only admins can send messages now." }, { quoted: raw });
      } catch (err) {
        console.error("Mute Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 2. Unmute group
  {
    name: "unmute",
    aliases: ["unlock"],
    category: "group",
    groupOnly: true,
    description: "Unmutes the group (all participants, Admins only).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      try {
        const perms = await checkGroupPermissions(sock, m, config);
        if (!perms.isOwner && !perms.isAdmin) {
          return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
        }
        if (!perms.isBotAdmin) {
          return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to change group settings." }, { quoted: raw });
        }
        await sock.groupSettingUpdate(from, "not_announcement");
        await sock.sendMessage(from, { text: "🔓 *Group Unmuted:* All participants can send messages now." }, { quoted: raw });
      } catch (err) {
        console.error("Unmute Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 3. Set group name
  {
    name: "setname",
    aliases: ["setsubject"],
    category: "group",
    groupOnly: true,
    description: "Changes the group name/subject (Admins only).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      const subject = args.join(" ").trim();
      if (!subject) {
        return sock.sendMessage(from, { text: "❌ Please provide a new name for the group.\n*Example:* `.setname Nancy Chat`" }, { quoted: raw });
      }
      if (subject.length > 100) {
        return sock.sendMessage(from, { text: "❌ Group name cannot exceed 100 characters." }, { quoted: raw });
      }
      try {
        const perms = await checkGroupPermissions(sock, m, config);
        if (!perms.isOwner && !perms.isAdmin) {
          return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
        }
        if (!perms.isBotAdmin) {
          return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to change the group name." }, { quoted: raw });
        }
        await sock.groupUpdateSubject(from, subject);
        await sock.sendMessage(from, { text: `✅ *Success:* Group name has been changed to:\n\n*${subject}*` }, { quoted: raw });
      } catch (err) {
        console.error("SetName Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 4. Set group description
  {
    name: "setdesc",
    aliases: ["setdescription"],
    category: "group",
    groupOnly: true,
    description: "Changes the group description (Admins only).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      const description = args.join(" ").trim();
      try {
        const perms = await checkGroupPermissions(sock, m, config);
        if (!perms.isOwner && !perms.isAdmin) {
          return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
        }
        if (!perms.isBotAdmin) {
          return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to change the group description." }, { quoted: raw });
        }
        await sock.groupUpdateDescription(from, description);
        await sock.sendMessage(from, { text: `✅ *Success:* Group description has been updated.` }, { quoted: raw });
      } catch (err) {
        console.error("SetDesc Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 5. Set group profile picture
  {
    name: "setpp",
    aliases: ["setgroupicon"],
    category: "group",
    groupOnly: true,
    description: "Updates group profile picture by replying to an image (Admins only).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      const quoted = m.quoted;
      if (!quoted?.message?.imageMessage) {
        return sock.sendMessage(from, { text: "❌ Please reply to an image with `.setpp`" }, { quoted: raw });
      }
      try {
        const perms = await checkGroupPermissions(sock, m, config);
        if (!perms.isOwner && !perms.isAdmin) {
          return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
        }
        if (!perms.isBotAdmin) {
          return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to change the group icon." }, { quoted: raw });
        }
        const buffer = await downloadMedia(quoted.message.imageMessage, "image");
        await sock.updateProfilePicture(from, buffer);
        await sock.sendMessage(from, { text: "✅ *Success:* Group profile picture updated successfully." }, { quoted: raw });
      } catch (err) {
        console.error("SetPP Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 6. Get group invite link
  {
    name: "link",
    aliases: ["invite"],
    category: "group",
    groupOnly: true,
    description: "Retrieves group invite link (Admins only).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      try {
        const perms = await checkGroupPermissions(sock, m, config);
        if (!perms.isOwner && !perms.isAdmin) {
          return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
        }
        if (!perms.isBotAdmin) {
          return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to get the invite link." }, { quoted: raw });
        }
        const code = await sock.groupInviteCode(from);
        const link = `https://chat.whatsapp.com/${code}`;
        await sock.sendMessage(from, { text: `🔗 *Group Invite Link:*\n\n${link}` }, { quoted: raw });
      } catch (err) {
        console.error("Link Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 7. Revoke invite link
  {
    name: "revoke",
    aliases: ["resetlink"],
    category: "group",
    groupOnly: true,
    description: "Revokes and resets the group invite link (Admins only).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      try {
        const perms = await checkGroupPermissions(sock, m, config);
        if (!perms.isOwner && !perms.isAdmin) {
          return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can use this command." }, { quoted: raw });
        }
        if (!perms.isBotAdmin) {
          return sock.sendMessage(from, { text: "❌ *Error:* I need to be an admin to revoke the invite link." }, { quoted: raw });
        }
        await sock.groupRevokeInvite(from);
        const newCode = await sock.groupInviteCode(from);
        const link = `https://chat.whatsapp.com/${newCode}`;
        await sock.sendMessage(from, { text: `✅ *Link Revoked!* New invite link:\n\n${link}` }, { quoted: raw });
      } catch (err) {
        console.error("Revoke Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 8. Admins ping
  {
    name: "admins",
    aliases: ["pingadmins"],
    category: "group",
    groupOnly: true,
    description: "Mentions all group admins.",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      try {
        const groupMetadata = await sock.groupMetadata(from);
        const admins = groupMetadata.participants.filter(p => p.admin);
        if (admins.length === 0) {
          return sock.sendMessage(from, { text: "❌ No admins found in this group." }, { quoted: raw });
        }
        let text = `👮 *乂 GROUP ADMINS 乂*\n\n📢 *Attention Admins:*\n`;
        admins.forEach((p, index) => {
          text += `${index + 1}. @${p.id.split("@")[0]}\n`;
        });
        await sock.sendMessage(from, { text, mentions: admins.map(p => p.id) }, { quoted: raw });
      } catch (err) {
        console.error("Admins Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 9. Tag admin
  {
    name: "tagadmin",
    category: "group",
    groupOnly: true,
    description: "Pings group admins with a custom message.",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      const msgText = args.join(" ").trim();
      if (!msgText) {
        return sock.sendMessage(from, { text: "❌ Please provide a message for the admins.\n*Example:* `.tagadmin There is a spammer in the chat!`" }, { quoted: raw });
      }
      try {
        const groupMetadata = await sock.groupMetadata(from);
        const admins = groupMetadata.participants.filter(p => p.admin);
        if (admins.length === 0) {
          return sock.sendMessage(from, { text: "❌ No admins found in this group." }, { quoted: raw });
        }
        let text = `🚨 *乂 ADMIN ALERT 乂*\n\n💬 *Message:* ${msgText}\n\n`;
        admins.forEach((p) => {
          text += `@${p.id.split("@")[0]} `;
        });
        await sock.sendMessage(from, { text, mentions: admins.map(p => p.id) }, { quoted: raw });
      } catch (err) {
        console.error("TagAdmin Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 10. Leave group
  {
    name: "leave",
    aliases: ["leavegroup"],
    category: "group",
    groupOnly: true,
    description: "Makes the bot leave the group (Owner/Admin restricted).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      try {
        const perms = await checkGroupPermissions(sock, m, config);
        if (!perms.isOwner && !perms.isAdmin) {
          return sock.sendMessage(from, { text: "❌ *Access Denied:* Only the bot owner or group admins can make me leave." }, { quoted: raw });
        }
        await sock.sendMessage(from, { text: "👋 Bye! Nancy is leaving this group." });
        await sock.groupLeave(from);
      } catch (err) {
        console.error("Leave Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 11. Join group via invite link
  {
    name: "join",
    category: "group",
    ownerOnly: true,
    description: "Bot joins group using invite link (Owner restricted).",
    async execute(sock, m, args, config) {
      const from = m.chatId;
      const raw = m.raw || m;
      const link = args[0]?.trim();
      if (!link) {
        return sock.sendMessage(from, { text: "❌ Please provide the WhatsApp group link or invite code.\n*Example:* `.join https://chat.whatsapp.com/Abc123xyz`" }, { quoted: raw });
      }
      const match = link.match(/chat\.whatsapp\.com\/([0-9A-Za-z]{20,24})/i);
      const code = match ? match[1] : link;
      try {
        await sock.groupAcceptInvite(code);
        await sock.sendMessage(from, { text: "✅ Successfully joined the group!" }, { quoted: raw });
      } catch (err) {
        console.error("Join Command Error:", err.message);
        await sock.sendMessage(from, { text: `❌ *Failed to join group:* ${err.message}` }, { quoted: raw });
      }
    }
  }
];
