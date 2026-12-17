// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Group Anti-Spam & Anti-Flood Protection
//  .antispam [on|off|status]
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

const antispamPath = path.join(process.cwd(), "data", "antispam.json");

// In-memory flood tracker: `${groupId}:${senderJid}` -> array of message timestamps
const userMessageHistory = new Map();
// In-memory warning cooldown: `${groupId}:${senderJid}` -> lastWarnTimestamp
const lastWarnTracker = new Map();

async function loadAntispamGroups() {
  await fs.ensureDir(path.dirname(antispamPath));
  if (fs.existsSync(antispamPath)) {
    try {
      return await fs.readJson(antispamPath);
    } catch {
      return [];
    }
  }
  return [];
}

async function saveAntispamGroups(data) {
  await fs.ensureDir(path.dirname(antispamPath));
  await fs.writeJson(antispamPath, data, { spaces: 2 });
}

// Check admin
async function checkAdmin(sock, m, config) {
  const { checkGroupPerms } = require("../../../lib/groupHelper");
  return await checkGroupPerms(sock, m, config);
}

module.exports = {
  name: "antispam",
  aliases: ["antiflood"],
  category: "group",
  groupOnly: true,
  description: "Protect group from message flooding and raid spam attacks. (Admins only)",
  usage: ".antispam [on|off|status]",
  example: ".antispam on",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const perms = await checkAdmin(sock, m, config);
    if (!perms.isAdmin) {
      return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can toggle Anti-Spam." }, { quoted: raw });
    }

    const enabledGroups = await loadAntispamGroups();
    const isCurrentlyEnabled = enabledGroups.includes(from);
    const subCommand = (args[0] || "").toLowerCase();

    if (!subCommand || subCommand === "status") {
      return sock.sendMessage(from, {
        text: `🛡️ *Group Anti-Spam & Anti-Flood System*\n\n` +
              `• *Status:* ${isCurrentlyEnabled ? "🟢 Enabled" : "🔴 Disabled"}\n` +
              `• *Limit:* Max 5 messages in 3 seconds\n` +
              `• *Action:* Deletes spam messages & warns member\n\n` +
              `*Usage:*\n` +
              `• \`.antispam on\` — Activate flood protection\n` +
              `• \`.antispam off\` — Deactivate flood protection`
      }, { quoted: raw });
    }

    if (subCommand === "on" || subCommand === "enable") {
      if (!isCurrentlyEnabled) {
        enabledGroups.push(from);
        await saveAntispamGroups(enabledGroups);
      }
      return sock.sendMessage(from, {
        text: "🛡️ *Anti-Spam Activated!* Spammed messages will now be deleted automatically."
      }, { quoted: raw });
    }

    if (subCommand === "off" || subCommand === "disable") {
      const filtered = enabledGroups.filter(id => id !== from);
      await saveAntispamGroups(filtered);
      return sock.sendMessage(from, {
        text: "🔴 *Anti-Spam Deactivated.*"
      }, { quoted: raw });
    }

    return sock.sendMessage(from, {
      text: "❌ Invalid argument. Use `.antispam on` or `.antispam off`."
    }, { quoted: raw });
  },

  // ── Background Monitor: Intercepts high-frequency floods ────────────────────
  async monitor(sock, m) {
    if (!m || !m.key) return;
    if (m.key.fromMe) return;

    const from = m.key.remoteJid;
    if (!from || !from.endsWith("@g.us")) return;

    const enabledGroups = await loadAntispamGroups();
    if (!enabledGroups.includes(from)) return;

    const sender = jidNormalizedUser(m.key.participant || from);
    const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : null;
    if (sender === botJid) return;

    // Check message history rate limit
    const now = Date.now();
    const key = `${from}:${sender}`;

    let history = userMessageHistory.get(key) || [];
    // Keep timestamps from the last 4 seconds only
    history = history.filter(ts => now - ts < 4000);
    history.push(now);
    userMessageHistory.set(key, history);

    // If more than 5 messages within 3-4 seconds, trigger anti-spam
    if (history.length >= 5) {
      // 1. Delete the spam message
      await sock.sendMessage(from, { delete: m.key }).catch(() => {});

      // 2. Send warning (throttled to once every 10 seconds per spammer)
      const lastWarn = lastWarnTracker.get(key) || 0;
      if (now - lastWarn > 10000) {
        lastWarnTracker.set(key, now);
        await sock.sendMessage(from, {
          text: `⚠️ @${sender.split("@")[0]} *Please slow down!* Flood and message spam is prohibited in this group.`,
          mentions: [sender]
        }).catch(() => {});
      }
    }
  }
};
