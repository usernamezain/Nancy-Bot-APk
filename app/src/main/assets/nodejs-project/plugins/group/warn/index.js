// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Group Warning & Auto-Kick System
//  warn, unwarn, warnings, resetwarns
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

const warningsPath = path.join(process.cwd(), "data", "warnings.json");

// Helper to load warnings
async function loadWarnings() {
  await fs.ensureDir(path.dirname(warningsPath));
  if (fs.existsSync(warningsPath)) {
    try {
      return await fs.readJson(warningsPath);
    } catch {
      return {};
    }
  }
  return {};
}

// Helper to save warnings
async function saveWarnings(data) {
  await fs.ensureDir(path.dirname(warningsPath));
  await fs.writeJson(warningsPath, data, { spaces: 2 });
}

// Helper to verify group permissions
async function getPerms(sock, m, config) {
  const { checkGroupPerms } = require("../../../lib/groupHelper");
  return await checkGroupPerms(sock, m, config);
}

// Helper to extract target user
function getTarget(m, args) {
  const raw = m.raw || m;
  const ephem = raw.message?.ephemeralMessage ? raw.message.ephemeralMessage.message : raw.message;
  const contextInfo = ephem?.extendedTextMessage?.contextInfo ||
                      ephem?.imageMessage?.contextInfo ||
                      ephem?.videoMessage?.contextInfo;

  if (contextInfo?.participant) {
    return jidNormalizedUser(contextInfo.participant);
  }
  if (contextInfo?.mentionedJid && contextInfo.mentionedJid.length > 0) {
    return jidNormalizedUser(contextInfo.mentionedJid[0]);
  }
  if (args[0] && args[0].replace(/[^0-9]/g, "").length >= 7) {
    return `${args[0].replace(/[^0-9]/g, "")}@s.whatsapp.net`;
  }
  return null;
}

module.exports = [
  // 1. Warn command
  {
    name: "warn",
    aliases: ["strike"],
    category: "group",
    groupOnly: true,
    description: "Issue a warning strike to a member. 3 strikes will trigger an automatic kick.",
    usage: ".warn @user [reason] (or reply to user's message with .warn [reason])",
    example: ".warn @user No disrespectful behavior",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const perms = await getPerms(sock, m, config);
      if (!perms.isAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can issue warnings." }, { quoted: raw });
      }

      const target = getTarget(m, args);
      if (!target) {
        return sock.sendMessage(from, { text: "❌ Please mention a member or reply to their message to warn them.\n*Usage:* `.warn @user <reason>`" }, { quoted: raw });
      }

      // Prevent warning the bot, group creator, or owner
      const { findParticipant, getBotIdentifiers, matchesCandidate } = require("../../../lib/groupHelper");
      const botIds = getBotIdentifiers(sock, config);
      if (matchesCandidate({ id: target }, botIds)) {
        return sock.sendMessage(from, { text: "❌ You cannot warn Nancy Bot." }, { quoted: raw });
      }

      const targetParticipant = findParticipant(perms.groupMetadata.participants, target, sock);
      if (targetParticipant?.admin) {
        return sock.sendMessage(from, { text: "❌ Group admins cannot be warned." }, { quoted: raw });
      }

      const cleanArgs = args.filter(a => !a.startsWith("@"));
      const reason = cleanArgs.join(" ").trim() || "Rule violation";

      const allWarns = await loadWarnings();
      if (!allWarns[from]) allWarns[from] = {};
      if (!allWarns[from][target]) allWarns[from][target] = { count: 0, reasons: [] };

      allWarns[from][target].count += 1;
      allWarns[from][target].reasons.push({
        reason,
        by: perms.senderJid,
        date: new Date().toISOString()
      });

      const currentCount = allWarns[from][target].count;
      await saveWarnings(allWarns);

      const targetTag = `@${target.split("@")[0]}`;
      const adminTag = `@${perms.senderJid.split("@")[0]}`;

      if (currentCount >= 3) {
        // Reset warning count
        delete allWarns[from][target];
        await saveWarnings(allWarns);

        if (perms.isBotAdmin) {
          await sock.sendMessage(from, {
            text: `🚨 *MAX WARNINGS REACHED (3/3)* 🚨\n\n${targetTag} has received 3 warnings and is being removed from the group.\n*Last Reason:* ${reason}`,
            mentions: [target]
          }, { quoted: raw });
          const jidToRemove = targetParticipant?.id || target;
          await sock.groupParticipantsUpdate(from, [jidToRemove], "remove").catch((err) => {
            console.error("[warn kick error]:", err.message);
          });
        } else {
          await sock.sendMessage(from, {
            text: `⚠️ *MAX WARNINGS REACHED (3/3)* ⚠️\n\n${targetTag} has received 3 warnings!\n*Note:* Nancy is not an admin, so please remove this member manually.`,
            mentions: [target]
          }, { quoted: raw });
        }
      } else {
        await sock.sendMessage(from, {
          text: `⚠️ *WARNING ISSUED (${currentCount}/3)*\n\n` +
                `• *Member:* ${targetTag}\n` +
                `• *Reason:* ${reason}\n` +
                `• *Warned by:* ${adminTag}\n` +
                `• *Strikes Remaining:* ${3 - currentCount}\n\n` +
                `_Reach 3 strikes and you will be automatically removed._`,
          mentions: [target, perms.senderJid]
        }, { quoted: raw });
      }
    }
  },

  // 2. Unwarn command
  {
    name: "unwarn",
    aliases: ["delwarn", "remwarn"],
    category: "group",
    groupOnly: true,
    description: "Remove 1 warning strike from a member.",
    usage: ".unwarn @user",
    example: ".unwarn @user",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const perms = await getPerms(sock, m, config);
      if (!perms.isAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can remove warnings." }, { quoted: raw });
      }

      const target = getTarget(m, args);
      if (!target) {
        return sock.sendMessage(from, { text: "❌ Please mention a member or reply to their message.\n*Usage:* `.unwarn @user`" }, { quoted: raw });
      }

      const allWarns = await loadWarnings();
      if (!allWarns[from] || !allWarns[from][target] || allWarns[from][target].count <= 0) {
        return sock.sendMessage(from, { text: `✅ @${target.split("@")[0]} has 0 warnings.`, mentions: [target] }, { quoted: raw });
      }

      allWarns[from][target].count -= 1;
      if (allWarns[from][target].reasons.length > 0) {
        allWarns[from][target].reasons.pop();
      }
      const newCount = allWarns[from][target].count;
      await saveWarnings(allWarns);

      await sock.sendMessage(from, {
        text: `🟢 *Warning Removed!*\n\n• *Member:* @${target.split("@")[0]}\n• *Current Warnings:* ${newCount}/3`,
        mentions: [target]
      }, { quoted: raw });
    }
  },

  // 3. Check warnings
  {
    name: "warnings",
    aliases: ["warns", "warnlist"],
    category: "group",
    groupOnly: true,
    description: "Check warning count and history for a member.",
    usage: ".warnings [@user]",
    example: ".warnings @user",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      let target = getTarget(m, args);
      if (!target) {
        target = jidNormalizedUser(m.sender || raw.key?.participant || from);
      }

      const allWarns = await loadWarnings();
      const userRecord = allWarns[from]?.[target];
      const count = userRecord?.count || 0;

      if (count === 0) {
        return sock.sendMessage(from, {
          text: `🟢 @${target.split("@")[0]} has *0/3* warnings. Clean record!`,
          mentions: [target]
        }, { quoted: raw });
      }

      let historyText = "";
      if (userRecord.reasons && userRecord.reasons.length > 0) {
        historyText = userRecord.reasons.map((r, i) => `   ${i + 1}. ${r.reason}`).join("\n");
      }

      await sock.sendMessage(from, {
        text: `⚠️ *Warning Status for @${target.split("@")[0]}*\n\n` +
              `• *Total Strikes:* ${count}/3\n` +
              (historyText ? `• *Strike Reasons:*\n${historyText}\n\n` : "\n") +
              `_3 warnings will result in an automatic removal._`,
        mentions: [target]
      }, { quoted: raw });
    }
  },

  // 4. Reset warnings
  {
    name: "resetwarns",
    aliases: ["clearwarns"],
    category: "group",
    groupOnly: true,
    description: "Reset all warnings for a member or for the entire group.",
    usage: ".resetwarns @user OR .resetwarns all",
    example: ".resetwarns @user",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const perms = await getPerms(sock, m, config);
      if (!perms.isAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can reset warnings." }, { quoted: raw });
      }

      const allWarns = await loadWarnings();
      if (!allWarns[from]) allWarns[from] = {};

      if (args[0] && args[0].toLowerCase() === "all") {
        allWarns[from] = {};
        await saveWarnings(allWarns);
        return sock.sendMessage(from, { text: "✅ *All warnings for this group have been reset to 0.*" }, { quoted: raw });
      }

      const target = getTarget(m, args);
      if (!target) {
        return sock.sendMessage(from, { text: "❌ Please mention a member or type `.resetwarns all` to clear the whole group." }, { quoted: raw });
      }

      delete allWarns[from][target];
      await saveWarnings(allWarns);

      await sock.sendMessage(from, {
        text: `✅ Warnings reset to 0 for @${target.split("@")[0]}.`,
        mentions: [target]
      }, { quoted: raw });
    }
  }
];
