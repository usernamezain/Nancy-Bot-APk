// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Message Helper & Vault Capture
//  Handles SQLite caching, View-Once capture, and Anti-Delete (WhatsApp + Vault)
// ─────────────────────────────────────────────────────────────────────────────

const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const { Message } = require("./db/master");
const { downloadMedia, getMessageTimestamp } = require("./utils");
const runtimeConfig = require("./runtimeConfig");
const vaultBridge = require("./vaultBridge");

// Set of processed revoke message IDs to prevent double alerts
const processedRevokes = new Set();
const groupTitleCache = new Map();

async function resolveChatName(sock, chatId) {
  if (!chatId) return "Unknown Chat";
  if (!chatId.endsWith("@g.us")) {
    return chatId.split("@")[0];
  }
  if (groupTitleCache.has(chatId)) {
    return groupTitleCache.get(chatId);
  }
  try {
    const meta = await sock.groupMetadata(chatId);
    if (meta && meta.subject) {
      groupTitleCache.set(chatId, meta.subject);
      return meta.subject;
    }
  } catch (_) {}
  return chatId.split("@")[0];
}

function extractQuotedText(mContent) {
  if (!mContent) return "";
  const ctx =
    mContent.extendedTextMessage?.contextInfo ||
    mContent.imageMessage?.contextInfo ||
    mContent.videoMessage?.contextInfo ||
    mContent.audioMessage?.contextInfo ||
    mContent.documentMessage?.contextInfo ||
    mContent.stickerMessage?.contextInfo;
  const q = ctx?.quotedMessage;
  if (!q) return "";
  return (
    q.conversation ||
    q.extendedTextMessage?.text ||
    q.imageMessage?.caption ||
    q.videoMessage?.caption ||
    ""
  );
}

/**
 * Extract body text, metadata, and media from any incoming message
 */
async function extractMessageContent(msg) {
  const mContent = msg.message?.ephemeralMessage?.message || msg.message;
  if (!mContent) {
    return {
      text: null,
      quotedText: "",
      mediaType: null,
      mediaBuffer: null,
      isViewOnce: false,
      mimeType: "",
      fileName: ""
    };
  }

  let text = null;
  let mediaType = null;
  let mediaBuffer = null;
  let isViewOnce = false;
  let mimeType = "";
  let fileName = "";
  const quotedText = extractQuotedText(mContent);

  const type = Object.keys(mContent)[0];

  if (type === "conversation") {
    text = mContent.conversation;
  } else if (type === "extendedTextMessage") {
    text = mContent.extendedTextMessage.text;
  } else if (type === "imageMessage") {
    mediaType = "image";
    text = mContent.imageMessage.caption || null;
    mimeType = mContent.imageMessage.mimetype || "image/jpeg";
    isViewOnce = Boolean(mContent.imageMessage.viewOnce);
  } else if (type === "videoMessage") {
    mediaType = "video";
    text = mContent.videoMessage.caption || null;
    mimeType = mContent.videoMessage.mimetype || "video/mp4";
    isViewOnce = Boolean(mContent.videoMessage.viewOnce);
  } else if (type === "stickerMessage") {
    mediaType = "sticker";
    mimeType = mContent.stickerMessage.mimetype || "image/webp";
  } else if (type === "audioMessage") {
    mediaType = "audio";
    mimeType = mContent.audioMessage.mimetype || "audio/ogg";
    isViewOnce = Boolean(mContent.audioMessage.viewOnce);
  } else if (type === "documentMessage") {
    mediaType = "document";
    text = mContent.documentMessage.caption || null;
    mimeType = mContent.documentMessage.mimetype || "application/octet-stream";
    fileName = mContent.documentMessage.fileName || "document.bin";
  } else if (
    type === "viewOnceMessageV2" ||
    type === "viewOnceMessage" ||
    type === "viewOnceMessageV2Extension"
  ) {
    isViewOnce = true;
    const viewOnceMsg =
      mContent.viewOnceMessageV2?.message ||
      mContent.viewOnceMessage?.message ||
      mContent.viewOnceMessageV2Extension?.message;
    if (viewOnceMsg) {
      const vType = Object.keys(viewOnceMsg)[0];
      mediaType = vType.replace("Message", "");
      const mediaObj = viewOnceMsg[vType] || {};
      text = mediaObj.caption || null;
      mimeType = mediaObj.mimetype || "";
      try {
        mediaBuffer = await downloadMedia(mediaObj, mediaType).catch(() => null);
      } catch (err) {
        console.error("[Anti-ViewOnce Download Error]:", err.message);
      }
    }
  }

  // Download media for View-Once (flag on image/video/audio) or Anti-Delete tracking
  if (isViewOnce && !mediaBuffer && mediaType) {
    try {
      const mediaKey =
        mContent.imageMessage || mContent.videoMessage || mContent.audioMessage;
      if (mediaKey) {
        mediaBuffer = await downloadMedia(mediaKey, mediaType).catch(() => null);
      }
    } catch (_) {}
  } else if (["image", "sticker", "audio", "video"].includes(mediaType) && !mediaBuffer) {
    try {
      const mediaKey =
        mContent.imageMessage ||
        mContent.stickerMessage ||
        mContent.audioMessage ||
        mContent.videoMessage;
      const fileLen = Number(mediaKey?.fileLength || 0);
      if (mediaKey && (fileLen === 0 || fileLen <= 8 * 1024 * 1024)) {
        mediaBuffer = await downloadMedia(mediaKey, mediaType).catch(() => null);
      }
    } catch (_) {}
  }

  return { text, quotedText, mediaType, mediaBuffer, isViewOnce, mimeType, fileName };
}

/**
 * Saves incoming messages to SQLite and captures View-Once items into the Encrypted Vault.
 */
async function saveIncomingMessage(sock, msg) {
  try {
    if (!msg.message) return;
    const msgId = msg.key.id;
    const chatId = msg.key.remoteJid;
    if (!chatId || chatId === "status@broadcast") return;

    const sender = msg.key.participant || msg.key.remoteJid;
    const senderNumber = String(sender).split("@")[0];
    const senderName = msg.pushName || senderNumber;
    const timestamp = getMessageTimestamp(msg) || Math.floor(Date.now() / 1000);

    // Check if message type is a revoked message
    const type = Object.keys(msg.message)[0];
    if (type === "protocolMessage") {
      const pMsg = msg.message.protocolMessage;
      if (pMsg.type === 0 || pMsg.type === "REVOKE") {
        await handleMessageDelete(sock, msg, pMsg.key?.id);
        return;
      }
    }

    if (type === "senderKeyDistributionMessage") return;

    const { storeMessage } = require("./messageStore");
    storeMessage(msg);

    const extracted = await extractMessageContent(msg);
    const { text, quotedText, mediaType, mediaBuffer, isViewOnce, mimeType, fileName } = extracted;

    // Auto-capture View-Once into Encrypted Vault when config.vault.saveViewOnce is enabled
    const vaultCfg = runtimeConfig.getVaultSettings();
    if (isViewOnce && vaultCfg.saveViewOnce && mediaBuffer) {
      const chatName = await resolveChatName(sock, chatId);
      await vaultBridge.ingestVaultItem({
        id: `vo_${msgId}`,
        bucket: "view_once",
        mediaType: mediaType || "image",
        sender,
        senderName,
        chatId,
        chatName,
        caption: text || "",
        text: text || "",
        quotedText,
        mimeType,
        fileName: fileName || `viewonce_${msgId}`,
        timestamp: timestamp * 1000,
        dataBase64: mediaBuffer.toString("base64")
      }).catch((err) => console.error("[Vault ViewOnce Ingest Error]:", err.message));
      console.log(`[VAULT] Captured View-Once ${mediaType} from @${senderNumber} (${chatName})`);
    }

    const exists = await Message.findByPk(msgId);
    if (exists) {
      if (!exists.rawMessage && msg.message) {
        await exists.update({
          rawMessage: JSON.stringify(msg.message),
          fromMe: !!msg.key.fromMe
        }).catch(() => {});
      }
      return;
    }

    await Message.create({
      msgId,
      chatId,
      sender,
      text,
      mediaType,
      mediaBuffer,
      timestamp,
      rawMessage: msg.message ? JSON.stringify(msg.message) : null,
      fromMe: !!msg.key.fromMe
    });
  } catch (err) {
    console.error("[Message Store Error]:", err.message);
  }
}

let purgeIntervalStarted = false;
function startMessagePurgeTimer() {
  if (purgeIntervalStarted) return;
  purgeIntervalStarted = true;

  const purge = async () => {
    try {
      const oneDayAgo = Math.floor(Date.now() / 1000) - 24 * 60 * 60;
      const { Op } = require("./db/master");
      const count = await Message.destroy({
        where: { timestamp: { [Op.lt]: oneDayAgo } }
      });
      if (count > 0) {
        console.log(`\x1b[90m[DB CLEANUP]\x1b[0m Purged ${count} expired messages (>24h).`);
      }
    } catch (e) {
      console.error("[DB CLEANUP ERROR]:", e.message);
    }
  };

  setTimeout(purge, 30000);
  setInterval(purge, 60 * 60 * 1000);
}

startMessagePurgeTimer();

/**
 * Process deleted messages (REVOKE):
 * 1) Push structured record + media to App Encrypted Vault (if config.vault.saveDeleted)
 * 2) Restore inside WhatsApp chat simultaneously (if WhatsApp Anti-Delete is active)
 */
async function handleMessageDelete(sock, msg, deletedMsgId) {
  if (!deletedMsgId) return;
  if (processedRevokes.has(deletedMsgId)) return;
  processedRevokes.add(deletedMsgId);

  if (processedRevokes.size > 500) {
    const firstVal = processedRevokes.values().next().value;
    processedRevokes.delete(firstVal);
  }

  try {
    const originalMsg = await Message.findByPk(deletedMsgId);
    if (!originalMsg) return;

    const from = msg.key.remoteJid;
    const deleter = msg.key.participant || msg.key.remoteJid;
    const isGroup = from.endsWith("@g.us");
    const chatName = await resolveChatName(sock, from);
    const dynamicCfg = runtimeConfig.getDynamicConfig();
    const vaultCfg = runtimeConfig.getVaultSettings();

    let quotedText = "";
    try {
      if (originalMsg.rawMessage) {
        quotedText = extractQuotedText(JSON.parse(originalMsg.rawMessage));
      }
    } catch (_) {}

    // 1) Vault Anti-Delete ingestion
    if (vaultCfg.saveDeleted) {
      await vaultBridge.ingestVaultItem({
        id: `del_${deletedMsgId}`,
        bucket: "deleted",
        mediaType: originalMsg.mediaType || "text",
        sender: originalMsg.sender || "",
        senderName: (originalMsg.sender || "").split("@")[0],
        deletedBy: deleter,
        chatId: from,
        chatName,
        text: originalMsg.text || "",
        quotedText,
        timestamp: Date.now(),
        dataBase64: originalMsg.mediaBuffer ? Buffer.from(originalMsg.mediaBuffer).toString("base64") : ""
      }).catch((err) => console.error("[Vault Anti-Delete Ingest Error]:", err.message));
      console.log(`[VAULT] Logged deleted message ${deletedMsgId} (${chatName})`);
    }

    // 2) WhatsApp chat Anti-Delete alert
    let antidelete = dynamicCfg.antiDelete ? "all" : "off";
    let antideleteTarget = "";

    try {
      if (sock.isMaster) {
        const { MasterSetting } = require("./db/master");
        const adSetting = await MasterSetting.findByPk("antidelete");
        if (adSetting && adSetting.value !== "off") antidelete = adSetting.value;
        const targetSetting = await MasterSetting.findByPk("antidelete_target");
        if (targetSetting) antideleteTarget = targetSetting.value;
      } else {
        const { getUserDb } = require("./db/userDb");
        const phone = sock.phone || jidNormalizedUser(sock.user.id).split("@")[0];
        const userDb = await getUserDb(phone);
        const adSetting = await userDb.UserSetting.findByPk("antidelete");
        if (adSetting && adSetting.value !== "off") antidelete = adSetting.value;
        const targetSetting = await userDb.UserSetting.findByPk("antidelete_target");
        if (targetSetting) antideleteTarget = targetSetting.value;
      }
    } catch (e) {
      console.error("[Anti-Delete Settings Fetch Error]:", e.message);
    }

    const mode = (antidelete || "off").toLowerCase();
    if (mode === "off") return;
    if (mode === "p" && isGroup) return;
    if (mode === "g" && !isGroup) return;

    let targetJid = antideleteTarget;
    if (!targetJid) {
      if (sock.isMaster) {
        const config = require("../config");
        targetJid = config.OWNER_NUMBER.includes("@")
          ? config.OWNER_NUMBER
          : `${config.OWNER_NUMBER}@s.whatsapp.net`;
      } else {
        targetJid = jidNormalizedUser(sock.user.id);
      }
    }

    const timeStr = new Date().toLocaleTimeString();
    let report =
      `🛡️ *乂 ANTI-DELETE DETECTED 乂*\n\n` +
      `🗑️ *Deleted By:* @${deleter.split("@")[0]}\n` +
      `👤 *Original Sender:* @${originalMsg.sender.split("@")[0]}\n` +
      `🕒 *Time:* ${timeStr}\n`;

    if (isGroup) {
      report += `👥 *Group:* ${chatName} (\`${from}\`)\n`;
    }
    if (quotedText) {
      report += `↩️ *Quoted:* _${quotedText}_\n`;
    }
    if (originalMsg.text) {
      report += `💬 *Message text:* \`\`\`${originalMsg.text}\`\`\`\n`;
    }

    await sock.sendMessage(targetJid, {
      text: report,
      mentions: [deleter, originalMsg.sender]
    });

    if (originalMsg.mediaBuffer && originalMsg.mediaType) {
      await sock.sendMessage(targetJid, {
        [originalMsg.mediaType]: originalMsg.mediaBuffer,
        caption: `🛡️ *Restored media from original message*`,
        contextInfo: { mentionedJid: [originalMsg.sender] }
      });
    }
  } catch (err) {
    console.error("[Anti-Delete Notification Error]:", err.message);
  }
}

module.exports = {
  extractMessageContent,
  saveIncomingMessage,
  handleMessageDelete,
  resolveChatName
};
