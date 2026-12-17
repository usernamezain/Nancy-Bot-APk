// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Group Anti-Tag / Anti-Mention Spam Plugin
//  .antitag [on|off|status]
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

const antitagPath = path.join(process.cwd(), "data", "antitag.json");

async function loadAntitagGroups() {
  await fs.ensureDir(path.dirname(antitagPath));
  if (fs.existsSync(antitagPath)) {
    try {
      return await fs.readJson(antitagPath);
    } catch {
      return [];
    }
  }
  return [];
}

async function saveAntitagGroups(data) {
  await fs.ensureDir(path.dirname(antitagPath));
  await fs.writeJson(antitagPath, data, { spaces: 2 });
}

// Check admin
async function checkAdmin(sock, m, config) {
  const { checkGroupPerms } = require("../../../lib/groupHelper");
  return await checkGroupPerms(sock, m, config);
}

module.exports = {
  name: "antitag",
  aliases: ["antimention"],
  category: "group",
  groupOnly: true,
  description: "Prevent non-admin members from mass-tagging members in the group.",
  usage: ".antitag [on|off|status]",
  example: ".antitag on",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const perms = await checkAdmin(sock, m, config);
    if (!perms.isAdmin) {
      return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can toggle Anti-Tag." }, { quoted: raw });
    }

    const enabledGroups = await loadAntitagGroups();
    const isCurrentlyEnabled = enabledGroups.includes(from);
    const subCommand = (args[0] || "").toLowerCase();

    if (!subCommand || subCommand === "status") {
      return sock.sendMessage(from, {
        text: `🛡️ *Group Anti-Tag Spam System*\n\n` +
              `• *Status:* ${isCurrentlyEnabled ? "🟢 Enabled" : "🔴 Disabled"}\n` +
              `• *Threshold:* 5 or more mentions by non-admins\n` +
              `• *Action:* Deletes the message & sends warning\n\n` +
              `*Usage:*\n` +
              `• \`.antitag on\` — Enable anti-tag protection\n` +
              `• \`.antitag off\` — Disable anti-tag protection`
      }, { quoted: raw });
    }

    if (subCommand === "on" || subCommand === "enable") {
      if (!isCurrentlyEnabled) {
        enabledGroups.push(from);
        await saveAntitagGroups(enabledGroups);
      }
      return sock.sendMessage(from, {
        text: "🛡️ *Anti-Tag Protection Enabled!* Non-admins cannot mass-mention members."
      }, { quoted: raw });
    }

    if (subCommand === "off" || subCommand === "disable") {
      const filtered = enabledGroups.filter(id => id !== from);
      await saveAntitagGroups(filtered);
      return sock.sendMessage(from, {
        text: "🔴 *Anti-Tag Protection Disabled.*"
      }, { quoted: raw });
    }

    return sock.sendMessage(from, {
      text: "❌ Invalid argument. Use `.antitag on` or `.antitag off`."
    }, { quoted: raw });
  },

  // ── Background Monitor: Deletes mass mentions from regular members ───────────
  async monitor(sock, m) {
    if (!m || !m.key) return;
    if (m.key.fromMe) return;

    const from = m.key.remoteJid;
    if (!from || !from.endsWith("@g.us")) return;

    const enabledGroups = await loadAntitagGroups();
    if (!enabledGroups.includes(from)) return;

    const ephem = m.message?.ephemeralMessage ? m.message.ephemeralMessage.message : m.message;
    const contextInfo =
      ephem?.extendedTextMessage?.contextInfo ||
      ephem?.imageMessage?.contextInfo ||
      ephem?.videoMessage?.contextInfo ||
      ephem?.audioMessage?.contextInfo ||
      ephem?.documentMessage?.contextInfo;

    const mentionedJids = contextInfo?.mentionedJid || [];
    if (mentionedJids.length < 5) return;

    const senderJid = jidNormalizedUser(m.key.participant || from);
    const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : null;
    if (senderJid === botJid) return;

    try {
      const groupMetadata = await sock.groupMetadata(from);
      const { findParticipant } = require("../../../lib/groupHelper");
      const participant = findParticipant(groupMetadata.participants, senderJid, sock);
      const isAdmin = participant?.admin === "admin" || participant?.admin === "superadmin";

      // If sender is an admin, mass-tagging is allowed
      if (isAdmin) return;

      // Non-admin mass tagging detected!
      await sock.sendMessage(from, { delete: m.key }).catch(() => {});
      await sock.sendMessage(from, {
        text: `⚠️ @${senderJid.split("@")[0]} *Mass-tagging is not allowed for non-admin members.*`,
        mentions: [senderJid]
      }).catch(() => {});
    } catch (err) {
      console.error("[Anti-Tag Monitor Error]:", err.message);
    }
  }
};
