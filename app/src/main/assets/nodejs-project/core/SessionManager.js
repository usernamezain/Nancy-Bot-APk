// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Session Manager
//  Manages lifecycle of multiple concurrent user WhatsApp sessions.
// ─────────────────────────────────────────────────────────────────────────────

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  Browsers,
} = require("@whiskeysockets/baileys");

const path = require("path");
const fs = require("fs-extra");
const NodeCache = require("node-cache");

const config = require("../config");
const { User, Op } = require("../lib/db/master");
const { filteredLogger } = require("../lib/logger");
const { getMessageTimestamp } = require("../lib/utils");
const {
  getMessage,
  storeMessage,
  saveOutgoingMessage,
  msgRetryCounterCache,
  userDevicesCache
} = require("../lib/messageStore");

// Active sockets map: phone -> WASocket instance
const activeSessions = new Map();
const reconnectCounters = new Map();
let currentMainSock = null;

// Message de-duplication cache (prevents duplicate execution of same message ID)
const processedMsgCache = new NodeCache({ stdTTL: 600 });

function getMainBotJid() {
  const { jidNormalizedUser } = require("@whiskeysockets/baileys");
  return currentMainSock?.user?.id ? jidNormalizedUser(currentMainSock.user.id) : null;
}


/**
 * Start a user WhatsApp session
 * @param {string} phone Normalized phone number (e.g. 923124030056)
 * @param {import("@whiskeysockets/baileys").WASocket} mainSock Main bot socket for DMing pairing code
 * @param {string} [requestJid] JID of the chat where pairing was requested
 */
async function startSession(phone, mainSock, requestJid = null) {
  if (mainSock) currentMainSock = mainSock;

  if (!phone || typeof phone !== "string" || !/^\d+$/.test(phone)) {
    console.error(`[SESSION ERROR] Invalid phone number for session: "${phone}"`);
    return;
  }

  const resolvedSessionsRoot = path.resolve(config.USER_SESSIONS_DIR);
  const sessionDir = path.join(resolvedSessionsRoot, phone);

  const safeRemove = async (dir) => {
    const resolvedDir = path.resolve(dir);
    if (
      phone &&
      resolvedDir &&
      resolvedDir !== resolvedSessionsRoot &&
      resolvedDir.includes(phone) &&
      !resolvedDir.endsWith("nancy_main")
    ) {
      await fs.remove(resolvedDir).catch(() => {});
    } else {
      console.warn(`[SESSION CLEAR SAFETY] Prevented deletion of root or invalid directory for phone ${phone}:`, resolvedDir);
    }
  };

  if (activeSessions.has(phone)) {
    const existingSock = activeSessions.get(phone);
    if (existingSock.authState?.creds?.registered) {
      console.log(`[SESSION] Session for ${phone} is already running and registered.`);
      return;
    } else {
      console.log(`[SESSION] Unregistered session for ${phone} exists in memory. Wiping and restarting pairing flow.`);
      await stopSession(phone);
      await safeRemove(sessionDir);
    }
  } else {
    // Check if unregistered session credentials exist on disk and wipe them
    const credsPath = path.join(sessionDir, "creds.json");
    if (fs.existsSync(credsPath)) {
      try {
        const creds = await fs.readJson(credsPath);
        if (!creds.registered) {
          console.log(`[SESSION] Unregistered credentials found on disk for ${phone}. Wiping to start fresh.`);
          await safeRemove(sessionDir);
        }
      } catch (e) {
        await safeRemove(sessionDir);
      }
    }
  }

  await fs.ensureDir(sessionDir);

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, filteredLogger),
    },
    logger: filteredLogger,
    browser: Browsers.macOS("Chrome"), // macOS Chrome is optimized for WhatsApp Web pairing code push notifications
    printQRInTerminal: false,
    msgRetryCounterCache,
    userDevicesCache,
    getMessage, // Resolves missing keys/messages for multi-device retry receipts
    markOnlineOnConnect: true, // Set to true to ensure instant message delivery and response speeds
    retryRequestDelayMs: 2000,
    maxMsgRetryCount: 5,
    fireInitQueries: false, // Set to false to reduce startup queries and lag
    syncFullHistory: false, // Skip full history sync on startup
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 25000,
  });

  // Patch sendMessage to prevent quoting and reactions in channels (avoids delays/timeouts)
  const originalSendMessage = sock.sendMessage;
  sock.sendMessage = async (jid, content, options) => {
    if (jid && jid.endsWith("@newsletter")) {
      // Channel messages do not support standard reactions, drop them to prevent timeouts
      if (content && content.react) {
        return { key: { remoteJid: jid, id: "mock_channel_react" } };
      }
      if (options && options.quoted) {
        delete options.quoted;
      }
    }
    const result = await originalSendMessage.call(sock, jid, content, options);

    // Cache outgoing message for multi-device retry decryption & persistence
    if (result && result.key && result.key.id && result.message) {
      storeMessage(result);
      saveOutgoingMessage(sock, result).catch(() => {});
    }

    return result;
  };

  sock.phone = phone;
  activeSessions.set(phone, sock);

  // Request Pairing Code if not registered
  if (!sock.authState.creds.registered) {
    let pairingRequestSent = false;

    const requestWithRetry = async () => {
      if (pairingRequestSent) return;
      pairingRequestSent = true;

      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          let code = await sock.requestPairingCode(phone);
          code = code?.match(/.{1,4}/g)?.join("-") || code;

          // DM the pairing code to the user via the main bot number
          const userJid = `${phone}@s.whatsapp.net`;
          const codeMsg = 
            `🔑 *Nancy Bot — Pairing Code Request*\n\n` +
            `Enter this code in your WhatsApp to connect your private session:\n` +
            `👉 *${code}*\n\n` +
            `*Instructions:*\n` +
            `1. Open WhatsApp on your phone.\n` +
            `2. Go to *Settings* -> *Linked Devices* -> *Link a Device*.\n` +
            `3. Select *Link with phone number instead* and enter the code above.\n\n` +
            `— _Powered by Mughal Dev_`;

          await currentMainSock.sendMessage(userJid, { text: codeMsg });
          if (requestJid && requestJid !== userJid) {
            await currentMainSock.sendMessage(requestJid, { text: codeMsg }).catch(() => {});
          }
          return;
        } catch (err) {
          if (attempt === 5) {
            pairingRequestSent = false; // Reset to allow retry on next connection update
          } else {
            await new Promise(r => setTimeout(r, 3000));
          }
        }
      }
    };

    sock.ev.on("connection.update", async (update) => {
      const { qr } = update;
      if (qr && !pairingRequestSent) {
        await requestWithRetry();
      }
    });

    // Fallback in case QR event is missed/delayed
    setTimeout(async () => {
      if (!pairingRequestSent) {
        await requestWithRetry();
      }
    }, 8000);
  }

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const reason = Object.entries(DisconnectReason).find(([, v]) => v === statusCode)?.[0] || "Unknown";
      const isRegistered = sock.authState?.creds?.registered;
      const shouldReconnect = isRegistered && statusCode !== DisconnectReason.loggedOut && statusCode !== 401;

      console.log(`[SESSION DISCONNECT] Phone: ${phone} | Registered: ${!!isRegistered} | Reason: ${reason} (code ${statusCode}) | Reconnecting: ${shouldReconnect}`);

      activeSessions.delete(phone);

      if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
        console.log(`[SESSION CLEAR] User session ${phone} logged out. Cleaning storage.`);
        const { closeUserDb } = require("../lib/db/userDb");
        closeUserDb(phone).catch(() => {});
        sock.ev.removeAllListeners();
        setTimeout(() => {
          try {
            const fsDirect = require("fs");
            const resolvedSessionsRoot = path.resolve(config.USER_SESSIONS_DIR);
            const resolvedSessionDir = path.resolve(sessionDir);
            if (
              phone &&
              resolvedSessionDir &&
              resolvedSessionDir !== resolvedSessionsRoot &&
              resolvedSessionDir.includes(phone) &&
              !resolvedSessionDir.endsWith("nancy_main") &&
              fsDirect.existsSync(resolvedSessionDir)
            ) {
              fsDirect.rmSync(resolvedSessionDir, { recursive: true, force: true });
              console.log(`[SESSION CLEAR] User session directory for ${phone} cleaned successfully.`);
            } else {
              console.warn(`[SESSION CLEAR SAFETY] Prevented deletion of root or invalid directory for phone ${phone}:`, resolvedSessionDir);
            }
          } catch (err) {
            console.error(`[SESSION CLEAR ERROR] User session ${phone} sync removal failed:`, err.message);
          }
        }, 1500);
        
        // Notify user
        const userJid = `${phone}@s.whatsapp.net`;
        await currentMainSock.sendMessage(userJid, {
          text: `⚠️ *Nancy Bot — Session Disconnected*\n\nYour session was logged out or expired. If you wish to reconnect, request a new pairing code.\n\n— _Powered by Mughal Dev_`
        }).catch(() => {});
        return;
      }

      if (shouldReconnect) {
        const tries = (reconnectCounters.get(phone) || 0) + 1;
        reconnectCounters.set(phone, tries);
        const delayMs = Math.min(config.RECONNECT_BASE_MS * Math.pow(2, tries - 1), config.RECONNECT_MAX_MS);

        console.log(`[SESSION RECONNECT] Retrying connection for ${phone} in ${delayMs / 1000}s (Attempt ${tries})...`);
        setTimeout(() => startSession(phone, currentMainSock), delayMs);
      }
    } else if (connection === "open") {
      reconnectCounters.set(phone, 0);
      console.log(`[SESSION OPEN] User session CONNECTED: ${phone}`);

      const userJid = `${phone}@s.whatsapp.net`;
      
      // Send confirmation to user on successful pair/connect in background (non-blocking)
      (async () => {
        // Wait 3 seconds for session to stabilize before sending first messages
        await new Promise(r => setTimeout(r, 3000));

        const welcomeBackMsg = 
          `🤍 *Nancy Bot is Connected!*\n\n` +
          `Your user session is active and ready to receive commands.\n\n` +
          `• *Try:* \`.ping\` or \`.runtime\`\n\n` +
          `— _Powered by Mughal Dev_`;

        await sock.sendMessage(userJid, { text: welcomeBackMsg });
      })().catch((err) => {
        console.warn(`[SESSION OPEN WARNING] Failed to send welcome back message to ${phone}:`, err.message);
      });
    }
  });

  // Group welcome & goodbye events listener for sub-session
  sock.ev.on("group-participants.update", async (update) => {
    try {
      const { handleGroupParticipantsUpdate } = require("../lib/welcomeHelper");
      await handleGroupParticipantsUpdate(sock, update);
    } catch (e) {
      console.error(`[GROUP PARTICIPANTS ERROR - ${phone}]`, e.message);
    }
  });

  sock.ev.on("messages.upsert", async (m) => {
    // Cache all incoming messages immediately for multi-device retry resolution
    if (m.messages) {
      for (const msg of m.messages) {
        if (msg.message) storeMessage(msg);
      }
    }

    if (m.type !== "notify") return;
    const { saveIncomingMessage } = require("../lib/messageHelper");

    for (const msg of m.messages) {
      if (!msg.message) continue;
      if (msg.key.remoteJid === "status@broadcast") continue; // Discard WhatsApp status updates

      const msgId = msg.key.id;
      if (processedMsgCache.has(msgId)) {
        continue; // Skip already processed messages
      }
      processedMsgCache.set(msgId, true);

      // Save message to SQLite database for anti-delete/auditing (non-blocking)
      saveIncomingMessage(sock, msg).catch(() => {});

      // Filter out messages older than 10 minutes to prevent replying to old offline messages
      const msgTime = getMessageTimestamp(msg);
      const nowSec = Math.floor(Date.now() / 1000);
      if (msgTime) {
        const age = nowSec - msgTime;
        if (age > 600) {
          continue; // Quietly skip old offline messages
        }
      }
      const { handleUserMessage } = require("../handler/UserHandler");
      await handleUserMessage(sock, msg, phone).catch((err) => {
        console.error(`[USER HANDLER ERROR] Phone: ${phone} |`, err);
      });
    }
  });
}

/**
 * Restore all active user sessions from database
 * @param {import("@whiskeysockets/baileys").WASocket} mainSock 
 */
async function restoreAllSessions(mainSock) {
  if (mainSock) currentMainSock = mainSock;
  try {
    const userSessionsDir = path.resolve(config.USER_SESSIONS_DIR);
    if (!fs.existsSync(userSessionsDir)) {
      console.log(`[SESSION RESTORE] Sessions directory does not exist: ${userSessionsDir}`);
      return;
    }

    const dirs = await fs.readdir(userSessionsDir);
    console.log(`[SESSION RESTORE] Scanning sessions directory. Found ${dirs.length} items.`);

    const { jidNormalizedUser } = require("@whiskeysockets/baileys");
    const botNumber = mainSock?.user?.id ? jidNormalizedUser(mainSock.user.id).split("@")[0] : null;

    for (const d of dirs) {
      // Skip main session directory and non-numeric session folders
      if (d === "nancy_main" || !/^\d+$/.test(d)) continue;

      if (botNumber && d === botNumber) {
        console.log(`[SESSION RESTORE] Skipping sub-session restore for main bot number: ${d}`);
        continue;
      }

      const credsPath = path.join(userSessionsDir, d, "creds.json");
      if (fs.existsSync(credsPath)) {
        try {
          const creds = await fs.readJson(credsPath);
          if (creds.registered) {
            // Find if there is a DB record for this JID prefix or mapped phone
            let user = await User.findOne({
              where: {
                [Op.or]: [
                  { phone: d },
                  { pairedPhone: d }
                ]
              }
            });

            // If not in database but successfully registered on disk, recreate database entry
            if (!user) {
              const expiresAt = new Date();
              expiresAt.setDate(expiresAt.getDate() + 30);
              user = await User.create({
                phone: d,
                pairedPhone: d,
                status: "active",
                approvedAt: new Date(),
                expiresAt,
              });
              console.log(`[SESSION RESTORE] Auto-registered missing database record for paired user: ${d}`);
            }

            // Restore if active, otherwise stop and wipe
            if (user && user.status === "active") {
              console.log(`[SESSION RESTORE] Restoring registered user session: ${d}`);
              await startSession(d, mainSock);
              // Stagger session startup to avoid rate limiting
              await new Promise(r => setTimeout(r, 2000));
            } else if (user && (user.status === "banned" || user.status === "rejected")) {
              console.log(`[SESSION RESTORE] Blocked restoration for banned/rejected user: ${d}. Wiping session.`);
              await stopSession(d);
              const targetUserDir = path.join(userSessionsDir, d);
              const resolvedTargetUserDir = path.resolve(targetUserDir);
              if (
                d &&
                resolvedTargetUserDir &&
                resolvedTargetUserDir !== path.resolve(config.USER_SESSIONS_DIR) &&
                resolvedTargetUserDir.includes(d) &&
                !resolvedTargetUserDir.endsWith("nancy_main")
              ) {
                await fs.remove(resolvedTargetUserDir).catch(() => {});
              } else {
                console.warn(`[SESSION RESTORE SAFETY] Prevented deletion of root or invalid directory for banned user ${d}:`, resolvedTargetUserDir);
              }
            }
          }
        } catch (e) {
          console.error(`[SESSION RESTORE] Error checking directory ${d}:`, e.message);
        }
      }
    }

    // Now, run prefix-matching for any other active users who might not have had an exact match folder
    const activeUsers = await User.findAll({ where: { status: "active", pairedPhone: null } });
    for (const user of activeUsers) {
      try {
        for (const d of dirs) {
          if (d === "nancy_main" || !/^\d+$/.test(d)) continue;
          if (user.phone.startsWith(d)) {
            const credsPath = path.join(userSessionsDir, d, "creds.json");
            if (fs.existsSync(credsPath)) {
              const creds = await fs.readJson(credsPath);
              if (creds.registered) {
                user.pairedPhone = d;
                await user.save();
                console.log(`[SESSION RESTORE] Auto-mapped user ${user.phone} to active folder prefix ${d}`);
                
                // Boot if not already booted
                if (!activeSessions.has(d)) {
                  console.log(`[SESSION RESTORE] Restoring registered user session: ${d}`);
                  await startSession(d, mainSock);
                  await new Promise(r => setTimeout(r, 2000));
                }
                break;
              }
            }
          }
        }
      } catch (e) {
        console.error(`[SESSION RESTORE] Prefix-match error for user ${user.phone}:`, e.message);
      }
    }
  } catch (err) {
    console.error("[SESSION RESTORE] Failed to restore sessions:", err);
  }
}

/**
 * Disconnect and remove a session
 * @param {string} phone 
 */
async function stopSession(phone) {
  const sock = activeSessions.get(phone);
  if (sock) {
    try {
      sock.end();
    } catch (e) {}
    activeSessions.delete(phone);
  }
  try {
    const { closeUserDb } = require("../lib/db/userDb");
    await closeUserDb(phone);
  } catch (e) {}
}

module.exports = {
  startSession,
  stopSession,
  restoreAllSessions,
  activeSessions,
  getMainBotJid,
};
