// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — User Message Handler
//  Handles all messages received on each user's paired personal session.
// ─────────────────────────────────────────────────────────────────────────────

const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const path = require("path");

const config = require("../config");
const { getUserDb } = require("../lib/db/userDb");
const { User } = require("../lib/db/master");
const { plugins } = require("../core/PluginLoader");
const { normalizeMessage, getMsgDescription } = require("../lib/utils");

/**
 * Handle incoming message on a user's private session
 * @param {import("@whiskeysockets/baileys").WASocket} sock User's socket instance
 * @param {import("@whiskeysockets/baileys").proto.IWebMessageInfo} m 
 * @param {string} userPhone User's phone number
 */
async function handleUserMessage(sock, m, userPhone) {
  if (!m.message) return;

  // De-encapsulate ephemeral messages
  if (m.message.ephemeralMessage) {
    m.message = m.message.ephemeralMessage.message;
  }

  const from = m.key.remoteJid;
  const isGroup = from.endsWith("@g.us");
  const isNewsletter = from.endsWith("@newsletter");

  // Prevent duplicate execution: Skip processing in user sub-sessions if the chat is with the main bot
  const { getMainBotJid } = require("../core/SessionManager");
  const mainBotJid = getMainBotJid();
  if (mainBotJid && jidNormalizedUser(from) === jidNormalizedUser(mainBotJid)) {
    return;
  }

  const sender = isGroup ? (m.key.participant || from) : from;
  const fromMe = m.key.fromMe;
  const senderNumber = sender.split("@")[0];

  // GhostWatch: mark sender as replied
  try {
    const tracker = require("../lib/tracker");
    if (tracker.ghostEnabled() && !fromMe && !isGroup && !isNewsletter) {
      tracker.markReplied(sender);
    }
  } catch (err) {}

  // Extract body
  const body =
    m.message.conversation ||
    m.message.extendedTextMessage?.text ||
    m.message.imageMessage?.caption ||
    m.message.videoMessage?.caption ||
    "";

  // Load current runtime settings
  const fs = require("fs-extra");
  const settings = await fs.readJson(path.join(__dirname, "../settings.json")).catch(() => ({
    open_mode: false
  }));

  // Precise Logging of Incoming Messages
  const logText = getMsgDescription(m, body);
  if (logText && logText !== "[System/Other]") {
    const timeStr = new Date().toLocaleTimeString();
    const chatName = isGroup ? `Group: ${from}` : (isNewsletter ? `Channel: ${from}` : "Private DM");
    console.log(`\x1b[90m[${timeStr}]\x1b[0m \x1b[36m[INCOMING USER - ${userPhone}]\x1b[0m ${chatName} | Sender: @${senderNumber} | Text: "${logText}" | fromMe: ${fromMe}`);
  }

  // Auto-Reply intercept (before private mode access checks)
  if (!fromMe && !isNewsletter) {
    const { handleAutoReplyCheck } = require("../lib/autoReplyHelper");
    const isAutoReplied = await handleAutoReplyCheck(sock, m, body);
    if (isAutoReplied) return;
  }

  const ownerJid = config.OWNER_NUMBER.includes("@")
    ? config.OWNER_NUMBER
    : `${config.OWNER_NUMBER}@s.whatsapp.net`;

  // Distinguish Nancy Bot Super-Admin from the paired sub-session owner
  const isBotAdmin = jidNormalizedUser(sender) === jidNormalizedUser(ownerJid);
  const isSessionOwner = fromMe || jidNormalizedUser(sender) === jidNormalizedUser(sock.user.id);
  const isAuthorized = isBotAdmin || isSessionOwner || isNewsletter;

  // 🛡️ Group Anti-Link check
  if (isGroup && body) {
    const { handleIncomingAntilink } = require("../lib/antilinkHelper");
    const wasHandled = await handleIncomingAntilink(sock, m, body, isBotAdmin || isSessionOwner);
    if (wasHandled) return;
  }

  // Check if sender is registered and approved (active) in the master database
  const user = await User.findByPk(senderNumber);
  const isActiveUser = user && user.status === "active";

  // Access check: If private mode, only respond to authorized users, active registered users, or if tagged
  const ephem = m.message?.ephemeralMessage ? m.message.ephemeralMessage.message : m.message;
  const contextInfo = ephem?.extendedTextMessage?.contextInfo ||
                      ephem?.imageMessage?.contextInfo ||
                      ephem?.videoMessage?.contextInfo;
  const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : null;
  const mentionedJids = (contextInfo?.mentionedJid || []).map(jidNormalizedUser);
  const isBotMentioned = botJid && (
    mentionedJids.includes(botJid) ||
    (contextInfo?.participant && jidNormalizedUser(contextInfo.participant) === botJid)
  );

  if (!settings.open_mode && !isAuthorized && !isActiveUser && !isBotMentioned) {
    return;
  }

  // Load custom prefix if any from user's private database
  let prefix = config.PREFIX;
  try {
    const { UserSetting } = await getUserDb(userPhone);
    const prefixSetting = await UserSetting.findByPk("prefix");
    if (prefixSetting) {
      prefix = prefixSetting.value;
    }
  } catch (e) {
    console.error(`[USER HANDLER] Failed to load custom prefix for ${userPhone}:`, e.message);
  }

  let isCommand = body.startsWith(prefix);
  let args = [];
  let command = "";

  if (isCommand) {
    args = body.slice(prefix.length).trim().split(/ +/);
    command = args.shift().toLowerCase();
  } else if (body.startsWith("-aiskill")) {
    isCommand = true;
    args = body.slice("-aiskill".length).trim().split(/ +/);
    command = "aiskill";
  } else if (body.startsWith("-qnote")) {
    isCommand = true;
    args = body.slice("-qnote".length).trim().split(/ +/);
    command = "qnote";
  } else {
    // Run monitor hooks on any plugins that define monitor or _monitor
    for (const p of plugins.values()) {
      const monitorFn = p.monitor || p._monitor;
      if (typeof monitorFn === "function") {
        try {
          const compatM = {
            key: {
              remoteJid: from,
              fromMe: fromMe,
              id: m.key?.id || m.raw?.key?.id,
              participant: sender
            },
            message: m.message || m.raw?.message
          };
          monitorFn(sock, compatM).catch(() => {});
        } catch (e) {}
      }
    }
    return;
  }

  // Send composing presence update to WhatsApp for immediate websocket warmup
  await sock.sendPresenceUpdate("composing", from).catch(() => {});

  // Check if dynamic plugin exists
  const plugin = plugins.get(command);
  if (plugin) {
    // Guards: ownerOnly is strictly restricted to the real Nancy Bot Owner (isBotAdmin)
    if (plugin.ownerOnly && !isBotAdmin) {
      return; // restricted to bot admin
    }
    if (plugin.groupOnly && !isGroup) {
      return; // restricted to groups, silent return
    }
    if (plugin.privateOnly && (isGroup || isNewsletter)) {
      return; // restricted to private chats, silent return
    }

    const msg = normalizeMessage(m);
    msg.isBotAdmin = isBotAdmin;
    msg.isSessionOwner = isSessionOwner;
    msg.prefix = prefix;
    const db = await getUserDb(userPhone);

    try {
      await plugin.execute(sock, msg, args, config, db, settings);
    } catch (err) {
      // Execute failed silently to preserve user session privacy
    }
    return;
  }

  switch (command) {
    case "ping": {
      const start = Date.now();
      const pingMsg = await sock.sendMessage(from, { text: "⚡ Pinging..." }, { quoted: m });
      const latency = Date.now() - start;
      await sock.sendMessage(from, {
        text: `🚀 *Pong! Latency:* \`${latency}ms\`\n👤 *Session:* ${userPhone}`
      }, { quoted: pingMsg || m });
      break;
    }

    case "runtime": {
      const uptime = process.uptime();
      const h = Math.floor(uptime / 3600);
      const mMin = Math.floor((uptime % 3600) / 60);
      const s = Math.floor(uptime % 60);
      await sock.sendMessage(from, {
        text: `🕒 *Nancy Uptime:* \`${h}h ${mMin}m ${s}s\``
      }, { quoted: m });
      break;
    }

    case "prefix": {
      if (!isSessionOwner && !isBotAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only the session owner can change the prefix." }, { quoted: m });
      }
      const newPrefix = args[0]?.trim();
      if (!newPrefix) {
        return sock.sendMessage(from, { text: `⚠️ *Usage:* \`${prefix}prefix NEW_PREFIX\`\nExample: \`${prefix}prefix !\`` }, { quoted: m });
      }

      try {
        const { UserSetting } = await getUserDb(userPhone);
        await UserSetting.upsert({ key: "prefix", value: newPrefix });
        await sock.sendMessage(from, { text: `✅ *Prefix successfully changed to:* \`${newPrefix}\`` }, { quoted: m });
      } catch (err) {
        console.error("Prefix change error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to update prefix in your database." }, { quoted: m });
      }
      break;
    }

    // 👑 OWNER-ONLY COMMAND FORWARDING (allows Nancy Bot Owner to control bot settings from their sub-session)
    case "approve":
    case "reject":
    case "ban":
    case "unban":
    case "users":
    case "stats":
    case "open":
    case "close":
    case "broadcast":
    case "kick":
    case "expiry": {
      if (!isBotAdmin) return;
      const { handleMasterMessage } = require("./MasterHandler");
      await handleMasterMessage(sock, m);
      break;
    }

    default:
      break;
  }
}

module.exports = {
  handleUserMessage
};
