// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Message Store & Multi-Device Decryption Resolver
//  Caches incoming and outgoing messages in-memory and SQLite to answer
//  WhatsApp retry receipts (<receipt type="retry">) and eliminate
//  "Waiting for this message. This may take a while."
// ─────────────────────────────────────────────────────────────────────────────

const NodeCache = require("node-cache");
const { proto, jidNormalizedUser } = require("@whiskeysockets/baileys");
const { Message } = require("./db/master");
const { getMessageTimestamp } = require("./utils");

// L1 Message Cache: Stores raw proto.IMessage objects (24 hours TTL, up to 10,000 messages)
const msgCache = new NodeCache({
  stdTTL: 86400, // 24 hours
  maxKeys: 10000,
  useClones: false
});

// Shared Baileys message retry counter cache (prevents retry storms)
const msgRetryCounterCache = new NodeCache({
  stdTTL: 3600, // 1 hour
  useClones: false
});

// Shared Baileys linked user devices cache (5 minutes TTL)
const userDevicesCache = new NodeCache({
  stdTTL: 300, // 5 minutes
  useClones: false
});

/**
 * Cache a message in memory for instant retrieval during retry requests.
 * Accepts either proto.IWebMessageInfo or { key, message }.
 * @param {import("@whiskeysockets/baileys").proto.IWebMessageInfo} msg
 */
function storeMessage(msg) {
  try {
    if (!msg || !msg.key || !msg.key.id || !msg.message) return;

    const id = msg.key.id;
    const remoteJid = msg.key.remoteJid;
    const participant = msg.key.participant;

    // Extract message content
    const content = msg.message;

    // Cache under multiple lookup keys for resilient resolution
    msgCache.set(id, content);
    if (remoteJid) {
      msgCache.set(`${remoteJid}:${id}`, content);
    }
    if (participant) {
      msgCache.set(`${participant}:${id}`, content);
    }
  } catch (err) {
    // Non-fatal, never crash on caching
  }
}

/**
 * Baileys getMessage callback: Resolves a message by key to re-encrypt and
 * resend when mobile phone, web client, or peer requests a retry receipt.
 * @param {import("@whiskeysockets/baileys").proto.IMessageKey} key
 * @returns {Promise<import("@whiskeysockets/baileys").proto.IMessage | undefined>}
 */
async function getMessage(key) {
  if (!key || !key.id) return undefined;

  const id = key.id;
  const remoteJid = key.remoteJid;
  const participant = key.participant;

  // 1. Try fast O(1) in-memory L1 cache
  let cached = null;
  if (remoteJid) {
    cached = msgCache.get(`${remoteJid}:${id}`);
  }
  if (!cached && participant) {
    cached = msgCache.get(`${participant}:${id}`);
  }
  if (!cached) {
    cached = msgCache.get(id);
  }

  if (cached) {
    try {
      return proto.Message.fromObject(cached);
    } catch {
      return cached;
    }
  }

  // 2. Try durable SQLite L2 database (survives bot restarts and covers past 24h)
  try {
    const record = await Message.findByPk(id);
    if (record) {
      if (record.rawMessage) {
        try {
          const parsed = JSON.parse(record.rawMessage);
          if (parsed && typeof parsed === "object") {
            // Re-populate L1 cache for subsequent retries
            msgCache.set(id, parsed);
            if (remoteJid) msgCache.set(`${remoteJid}:${id}`, parsed);
            return proto.Message.fromObject(parsed);
          }
        } catch (e) {}
      }

      // Fallback: If only text was stored
      if (record.text) {
        const fallbackMsg = { conversation: record.text };
        msgCache.set(id, fallbackMsg);
        return proto.Message.fromObject(fallbackMsg);
      }
    }
  } catch (err) {
    // Non-fatal
  }

  return undefined;
}

/**
 * Persist an outgoing message sent by Nancy Bot into SQLite and L1 cache
 * @param {import("@whiskeysockets/baileys").WASocket} sock
 * @param {import("@whiskeysockets/baileys").proto.IWebMessageInfo} msg
 */
async function saveOutgoingMessage(sock, msg) {
  try {
    if (!msg || !msg.key || !msg.key.id || !msg.message) return;
    const msgId = msg.key.id;
    const chatId = msg.key.remoteJid;
    if (!chatId || chatId === "status@broadcast" || chatId.endsWith("@newsletter")) return;

    // Cache in L1 memory immediately
    storeMessage(msg);

    const sender = sock?.user ? jidNormalizedUser(sock.user.id) : (sock?.phone ? `${sock.phone}@s.whatsapp.net` : "me");
    const timestamp = getMessageTimestamp(msg) || Math.floor(Date.now() / 1000);

    const exists = await Message.findByPk(msgId);
    if (exists) {
      if (!exists.rawMessage) {
        await exists.update({
          rawMessage: JSON.stringify(msg.message),
          fromMe: true
        }).catch(() => {});
      }
      return;
    }

    const { extractMessageContent } = require("./messageHelper");
    const { text, mediaType } = await extractMessageContent(msg);

    await Message.create({
      msgId,
      chatId,
      sender,
      text,
      mediaType,
      mediaBuffer: null,
      timestamp,
      rawMessage: JSON.stringify(msg.message),
      fromMe: true
    }).catch(() => {});
  } catch (err) {
    // Non-fatal
  }
}

module.exports = {
  getMessage,
  storeMessage,
  saveOutgoingMessage,
  msgCache,
  msgRetryCounterCache,
  userDevicesCache
};
