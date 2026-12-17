// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Anti-Link Processor Helper
//  Detects promotional links (WhatsApp Groups/Channels, Telegram Groups/Channels)
//  in groups, deletes them, alerts admins, warns users, and auto-kicks on 3 warnings.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const config = require("../config");

const antilinkPath = path.join(process.cwd(), "data", "antilink.json");

// In-memory cache for user link warnings: groupJid:userJid -> count
const warnings = new Map();

// Promotional Link Patterns (WhatsApp Groups, WhatsApp Channels, Telegram Groups & Channels)
const WA_GROUP_REGEX = /(?:https?:\/\/)?(?:www\.)?chat\.whatsapp\.com\/(?:invite\/)?[0-9A-Za-z]{15,28}/i;
const WA_CHANNEL_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:whatsapp\.com|wa\.me)\/channel\/[0-9A-Za-z_-]+/i;
const TG_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/(?:joinchat\/|\+[0-9A-Za-z_-]+|s\/[0-9A-Za-z_-]+|[a-zA-Z0-9_]{4,})/i;

const PROMOTIONAL_LINK_REGEX = new RegExp(
  `${WA_GROUP_REGEX.source}|${WA_CHANNEL_REGEX.source}|${TG_REGEX.source}`,
  "i"
);

/**
 * Detects if the message contains a promotional link (WhatsApp Group/Channel or Telegram).
 * Excludes normal URLs like YouTube, GitHub, Instagram, Twitter, etc.
 * @param {string} text 
 * @returns {{ isPromo: boolean, type: string, link: string }}
 */
function extractPromotionalLink(text) {
  if (!text || typeof text !== "string") {
    return { isPromo: false, type: "", link: "" };
  }

  const match = text.match(PROMOTIONAL_LINK_REGEX);
  if (!match) {
    return { isPromo: false, type: "", link: "" };
  }

  const rawLink = match[0].replace(/[.,!?;:)\]]+$/, "");
  let type = "Promotional";
  if (/chat\.whatsapp\.com/i.test(rawLink)) {
    type = "WhatsApp Group";
  } else if (/whatsapp\.com\/channel|wa\.me\/channel/i.test(rawLink)) {
    type = "WhatsApp Channel";
  } else if (/t\.me|telegram\.me|telegram\.dog/i.test(rawLink)) {
    type = "Telegram";
  }

  return {
    isPromo: true,
    type,
    link: rawLink
  };
}

/**
 * Checks incoming message for promotional links, notifies admins, deletes message, warns user, and kicks if limit reached.
 * @param {import("@whiskeysockets/baileys").WASocket} sock 
 * @param {import("@whiskeysockets/baileys").proto.IWebMessageInfo} m 
 * @param {string} body Message text content
 * @param {boolean} isOwner Whether the sender is the bot owner
 * @returns {Promise<boolean>} True if message was deleted/handled (stops further execution in handler)
 */
async function handleIncomingAntilink(sock, m, body, isOwner) {
  const from = m.key.remoteJid;
  const isGroup = from.endsWith("@g.us");
  if (!isGroup) return false;

  const sender = m.key.participant || from;
  const senderNumber = sender.split("@")[0];

  // 1. Check if antilink is enabled for this group
  if (!fs.existsSync(antilinkPath)) return false;
  let enabledGroups = [];
  try {
    enabledGroups = await fs.readJson(antilinkPath);
  } catch {
    return false;
  }
  if (!enabledGroups.includes(from)) return false;

  // 2. Check if text contains a promotional link (WhatsApp Group/Channel or Telegram)
  const promo = extractPromotionalLink(body);
  if (!promo.isPromo) return false; // Allowed links (YouTube, GitHub, etc.) or non-links are ignored

  // 3. Check group metadata and permissions
  let perms;
  try {
    const { checkGroupPerms, findParticipant } = require("./groupHelper");
    perms = await checkGroupPerms(sock, m, config);
  } catch {
    return false;
  }

  const { groupMetadata, isBotAdmin, isAdmin } = perms;
  if (isAdmin || isOwner) return false; // Admins and bot owners are permitted to send links

  // 4. Gather group admins to mention
  const admins = (groupMetadata.participants || [])
    .filter(p => p.admin === "admin" || p.admin === "superadmin")
    .map(p => p.id);

  // Send admin notification
  const adminAlertText = `⚠️ *Promotional Link Detected in Group!*\n\n• *User:* @${senderNumber}\n• *Type:* ${promo.type} Link\n• *Link:* ${promo.link}\n\n_Alerting all group admins._`;
  await sock.sendMessage(from, { 
    text: adminAlertText, 
    mentions: [sender, ...admins] 
  });

  // If bot is not admin, it cannot delete messages or kick, just print warnings without action
  if (!isBotAdmin) {
    await sock.sendMessage(from, { 
      text: `⚠️ *Warning:* @${senderNumber}, ${promo.type} promotional links are not allowed here! (Make the bot admin to enable automatic deletion & kicks).`,
      mentions: [sender]
    });
    return false;
  }

  // 5. Delete message and warning increment flow
  try {
    // Delete link message
    await sock.sendMessage(from, { delete: m.key });

    // Warning Tracker
    const warnKey = `${from}:${sender}`;
    const currentWarns = (warnings.get(warnKey) || 0) + 1;
    warnings.set(warnKey, currentWarns);

    if (currentWarns >= 3) {
      // Kick user on 3rd warning
      await sock.sendMessage(from, { 
        text: `🚫 @${senderNumber} has been kicked from the group for sending promotional links repeatedly (3/3 warnings reached).`,
        mentions: [sender]
      });
      const { findParticipant } = require("./groupHelper");
      const targetPart = findParticipant(groupMetadata.participants, sender, sock);
      const jidToRemove = targetPart?.id || sender;
      await sock.groupParticipantsUpdate(from, [jidToRemove], "remove").catch((err) => {
        console.error("[antilink kick failed]:", err.message);
      });
      warnings.delete(warnKey); // Reset warnings
    } else {
      // Send warning alert
      await sock.sendMessage(from, { 
        text: `⚠️ *Promotional Link Deleted!* @${senderNumber}, ${promo.type} links (WhatsApp & Telegram groups/channels) are prohibited in this group.\n\n• *Warnings:* ${currentWarns}/3`,
        mentions: [sender]
      });
    }
    return true; // Handled successfully (halts handler execution)
  } catch (err) {
    console.error("[antilink] Failed to delete or warn/kick:", err.message);
  }

  return false;
}

module.exports = {
  handleIncomingAntilink,
  extractPromotionalLink,
  PROMOTIONAL_LINK_REGEX
};
