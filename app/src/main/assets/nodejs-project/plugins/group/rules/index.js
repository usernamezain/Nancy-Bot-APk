// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Group Rules Manager
//  .rules, .setrules, .delrules
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

const rulesPath = path.join(process.cwd(), "data", "rules.json");

async function loadRules() {
  await fs.ensureDir(path.dirname(rulesPath));
  if (fs.existsSync(rulesPath)) {
    try {
      return await fs.readJson(rulesPath);
    } catch {
      return {};
    }
  }
  return {};
}

async function saveRules(data) {
  await fs.ensureDir(path.dirname(rulesPath));
  await fs.writeJson(rulesPath, data, { spaces: 2 });
}

// Check admin
async function checkAdmin(sock, m, config) {
  const { checkGroupPerms } = require("../../../lib/groupHelper");
  return await checkGroupPerms(sock, m, config);
}

module.exports = [
  // 1. Show group rules
  {
    name: "rules",
    aliases: ["grouprules"],
    category: "group",
    groupOnly: true,
    description: "Display the official rules of this group.",
    usage: ".rules",

    async execute(sock, m, args) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const groupMetadata = await sock.groupMetadata(from).catch(() => ({ subject: "Group" }));
      const allRules = await loadRules();
      const groupData = allRules[from];

      if (!groupData || !groupData.rules) {
        return sock.sendMessage(from, {
          text: `📜 *Group Rules — ${groupMetadata.subject}*\n\n` +
                `_No official rules have been set for this group yet._\n\n` +
                `*Admins:* You can set rules using:\n\`.setrules 1. Be respectful\n2. No spam\n3. No links\``
        }, { quoted: raw });
      }

      await sock.sendMessage(from, {
        text: `📜 *OFFICIAL GROUP RULES*\n` +
              `*Group:* ${groupMetadata.subject}\n\n` +
              `${groupData.rules}\n\n` +
              `────────────────────────\n` +
              `_⚠️ Please adhere to all guidelines. Violating rules may lead to warning strikes or removal._`
      }, { quoted: raw });
    }
  },

  // 2. Set group rules
  {
    name: "setrules",
    aliases: ["updaterules"],
    category: "group",
    groupOnly: true,
    description: "Set or update the rules for this group. (Admins only)",
    usage: ".setrules <rules text>",
    example: ".setrules 1. Respect everyone\n2. No spam or ads\n3. Only English and Urdu",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const perms = await checkAdmin(sock, m, config);
      if (!perms.isAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can set group rules." }, { quoted: raw });
      }

      const rulesText = args.join(" ").trim();
      if (!rulesText) {
        return sock.sendMessage(from, {
          text: `❌ Please provide the rules text.\n\n*Example:*\n\`.setrules 1. Be polite\n2. No promotions\n3. Keep topics relevant\``
        }, { quoted: raw });
      }

      const allRules = await loadRules();
      allRules[from] = {
        rules: rulesText,
        updatedBy: perms.senderJid,
        updatedAt: new Date().toISOString()
      };
      await saveRules(allRules);

      await sock.sendMessage(from, {
        text: `✅ *Group rules successfully updated!*\n\nMembers can view them anytime by typing \`.rules\`.`
      }, { quoted: raw });
    }
  },

  // 3. Clear group rules
  {
    name: "delrules",
    aliases: ["resetrules", "clearrules"],
    category: "group",
    groupOnly: true,
    description: "Clear and delete the rules for this group. (Admins only)",
    usage: ".delrules",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const perms = await checkAdmin(sock, m, config);
      if (!perms.isAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can delete group rules." }, { quoted: raw });
      }

      const allRules = await loadRules();
      if (!allRules[from]) {
        return sock.sendMessage(from, { text: "ℹ️ No rules were currently set for this group." }, { quoted: raw });
      }

      delete allRules[from];
      await saveRules(allRules);

      await sock.sendMessage(from, { text: "🗑️ *Group rules have been cleared.*" }, { quoted: raw });
    }
  }
];
