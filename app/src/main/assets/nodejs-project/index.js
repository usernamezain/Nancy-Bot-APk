// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Index (Bootloader)
//  Main entry point. Bootstraps Nancy's WhatsApp session and handles lifecycle.
// ─────────────────────────────────────────────────────────────────────────────

require("dotenv").config();

const dns = require("dns");
const http = require("http");
const https = require("https");
const axios = require("axios");

// ── DNS Server configuration ───────────────────────────────────────────
try {
  dns.setServers(["1.1.1.1", "8.8.8.8", "8.8.4.4"]);
  // Pre-resolve core API to warm up DNS cache
  dns.lookup("api.gifted.co.ke", (err, address) => {
    if (!err) console.log(`\x1b[90m[DNS Cache]\x1b[0m Pre-resolved api.gifted.co.ke to: ${address}`);
  });
} catch (err) {
  console.warn("[DNS] Warning: Failed to set custom DNS servers:", err.message);
}

// ── Global Network Socket Reuse (Keep-Alive) ───────────────────────────
axios.defaults.httpAgent = new http.Agent({ keepAlive: true, keepAliveMsecs: 60000 });
axios.defaults.httpsAgent = new https.Agent({ keepAlive: true, keepAliveMsecs: 60000 });
console.log("\x1b[90m[Network Opt]\x1b[0m Global TCP Keep-Alive sockets initialized for Axios");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  Browsers,
  jidNormalizedUser,
} = require("@whiskeysockets/baileys");

const path = require("path");
const fs = require("fs-extra");
const NodeCache = require("node-cache");

const config = require("./config");
const { filteredLogger } = require("./lib/logger");
const { setupNoiseFilter } = require("./lib/noiseFilter");

// Suppress libsignal noise
setupNoiseFilter();

const { handleMasterMessage } = require("./handler/MasterHandler");
const { initDatabase } = require("./lib/db/master");
const { getMessageTimestamp } = require("./lib/utils");
const {
  getMessage,
  storeMessage,
  saveOutgoingMessage,
  msgRetryCounterCache,
  userDevicesCache
} = require("./lib/messageStore");

// ── BotEngine Localhost Bridge (127.0.0.1:3000 HTTP + WS /logs) ─────────────
const { startBridgeServer } = require("./server");
const authState = { state: "connecting", qr: "", pairingCode: "", error: "" };
let activeBridgeSock = null;

function forwardAuthUpdate(patch) {
  if (patch.state !== undefined) authState.state = patch.state;
  if (patch.qr !== undefined) authState.qr = patch.qr;
  if (patch.pairingCode !== undefined) authState.pairingCode = patch.pairingCode;
  if (patch.error !== undefined) authState.error = patch.error;
  try {
    const body = JSON.stringify({
      state: authState.state,
      qr: authState.qr || "",
      pairingCode: authState.pairingCode || "",
      error: authState.error || ""
    });
    const req = http.request({
      hostname: "127.0.0.1",
      port: 3000,
      path: "/api/auth/update",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body)
      },
      timeout: 2000
    }, (res) => { res.resume(); });
    req.on("error", () => {});
    req.on("timeout", () => req.destroy());
    req.write(body);
    req.end();
  } catch (_) {}
}

const { broadcastLog } = startBridgeServer(__dirname, authState, {
  requestPairingCode: async (phoneNumber) => {
    const clean = String(phoneNumber || "").replace(/[^0-9]/g, "");
    if (clean.length < 8) {
      throw new Error("Enter a valid international phone number (e.g. 923000000000)");
    }
    if (!activeBridgeSock || typeof activeBridgeSock.requestPairingCode !== "function") {
      throw new Error("Baileys socket is still connecting — retry in a moment.");
    }
    try {
      let code = await activeBridgeSock.requestPairingCode(clean);
      code = code?.match(/.{1,4}/g)?.join("-") || code;
      forwardAuthUpdate({ state: "pairing", qr: "", pairingCode: code, error: "" });
      broadcastLog("INFO", "Nancy-Bot", `Pairing code for ${clean}: ${code}`);
      return code;
    } catch (err) {
      forwardAuthUpdate({ error: err.message || "Pairing code request failed" });
      throw err;
    }
  },
  requestQr: async () => {
    if (authState.qr) {
      return { state: "qr", qr: authState.qr };
    }
    throw new Error("Waiting for Baileys QR from WhatsApp servers — retry in a moment.");
  },
  disconnect: async () => {
    if (activeBridgeSock) {
      try { await activeBridgeSock.logout(); } catch (_) {}
      try { activeBridgeSock.end(); } catch (_) {}
      activeBridgeSock = null;
    }
    forwardAuthUpdate({ state: "disconnected", qr: "", pairingCode: "", error: "" });
    broadcastLog("WARN", "Nancy-Bot", "WhatsApp Multi-Device session disconnected.");
  }
});

const envManager = require("./lib/envManager");
try { envManager.ensureEnvFile(__dirname); } catch (_) {}

const origLog = console.log.bind(console);
const origWarn = console.warn.bind(console);
const origErr = console.error.bind(console);
const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, "");
console.log = (...args) => {
  origLog(...args);
  const clean = stripAnsi(args.join(" "));
  if (clean.startsWith("[ENV]")) {
    broadcastLog("ENV", "ENV", clean.replace(/^\[ENV\]\s*/, ""));
  } else {
    broadcastLog("INFO", "Nancy-Bot", clean);
  }
};
console.warn = (...args) => { origWarn(...args); broadcastLog("WARN", "Nancy-Bot", stripAnsi(args.join(" "))); };
console.error = (...args) => { origErr(...args); broadcastLog("ERROR", "Nancy-Bot", stripAnsi(args.join(" "))); };

let botStatus = "starting";

// Message de-duplication cache (prevents duplicate execution of same message ID)
const processedMsgCache = new NodeCache({ stdTTL: 600 });

let isStarting = false;
let startMessageSent = false;
let reconnectTries = 0;

async function startNancy() {
  if (isStarting) return;
  isStarting = true;

  console.log("\x1b[30m\x1b[47m%s\x1b[0m", ` 🤍 NANCY BOT — v1.0.0 | Powered by ${config.POWERED_BY} `);
  console.log("\x1b[90m%s\x1b[0m", "Initializing WhatsApp socket connection...");

  await initDatabase();

  const { loadAllPlugins } = require("./core/PluginLoader");
  await loadAllPlugins();

  const sessionDir = path.resolve(config.NANCY_SESSION_DIR);
  await fs.ensureDir(sessionDir);

  const credsFile = path.join(sessionDir, "creds.json");
  let hasValidSession = false;
  try {
    if (fs.existsSync(credsFile)) {
      const creds = fs.readJsonSync(credsFile);
      if (creds && creds.registered) {
        hasValidSession = true;
      }
    }
  } catch (e) {
    hasValidSession = false;
  }

  // If session is not registered, purge stale un-paired keys before initializing auth state
  if (!hasValidSession) {
    try {
      const resolvedSessionDir = path.resolve(sessionDir);
      const resolvedSessionsRoot = path.resolve("sessions");
      if (resolvedSessionDir !== resolvedSessionsRoot && resolvedSessionDir.endsWith("nancy_main")) {
        fs.emptyDirSync(resolvedSessionDir);
      }
    } catch (e) {}
  }

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`Using Baileys v${version.join(".")} (Latest: ${isLatest})`);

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

  sock.isMaster = true;
  activeBridgeSock = sock;

  // Patch sendMessage to prevent quoting and reactions in channels (avoids delays/timeouts) and log ghosts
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

    // GhostWatch logging for private messages
    if (result && result.key && result.key.id && jid && !jid.endsWith("@newsletter") && !jid.endsWith("@g.us")) {
      try {
        const tracker = require("./lib/tracker");
        if (tracker.ghostEnabled()) {
          const text = content && typeof content === "object" ? (content.text || "") : (typeof content === "string" ? content : "");
          tracker.trackOutgoing(result.key.id, jid, text);
        }
      } catch (err) {
        console.error("[ghostwatch log error]:", err.message);
      }
    }

    return result;
  };

  isStarting = false;

  // ── Handle Pairing Code Flow (Non-Interactive / Docker Safe) ────────────────
  if (!hasValidSession) {
    const askPhoneNumber = () => new Promise(resolve => {
      if (!process.stdin.isTTY) {
        console.log(`[Boot] Non-interactive environment detected. Using default phone number: ${config.BOT_NUMBER}`);
        return resolve(config.BOT_NUMBER);
      }

      const readline = require("readline");
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
      });

      const timer = setTimeout(() => {
        console.log(`\n[Boot] No input received, proceeding with default: ${config.BOT_NUMBER}`);
        rl.close();
        resolve(config.BOT_NUMBER);
      }, 10000);

      rl.question(`\n📞 Enter pairing phone number (e.g. 923121492602) [Default: ${config.BOT_NUMBER}]: `, (answer) => {
        clearTimeout(timer);
        rl.close();
        resolve(answer.trim() || config.BOT_NUMBER);
      });
    });

    const enteredNumber = await askPhoneNumber();
    const cleanedNumber = enteredNumber.replace(/[^0-9]/g, "");
    
    // Write back to config and process.env/vars helper so it persists
    if (cleanedNumber !== config.BOT_NUMBER) {
      config.BOT_NUMBER = cleanedNumber;
      try {
        const { setVar } = require("./lib/vars");
        await setVar("BOT_NUMBER", cleanedNumber);
      } catch (err) {
        process.env.BOT_NUMBER = cleanedNumber;
      }
    }

    console.log("\x1b[33m%s\x1b[0m", `\n--- Pairing Code Verification | Number: ${cleanedNumber} ---`);

    let pairingRequestSent = false;

    const requestWithRetry = async () => {
      if (pairingRequestSent) return;
      pairingRequestSent = true;
      console.log("\x1b[90m%s\x1b[0m", "Requesting pairing code from WhatsApp servers...");

      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          let code = await sock.requestPairingCode(cleanedNumber);
          code = code?.match(/.{1,4}/g)?.join("-") || code;
          forwardAuthUpdate({ state: "pairing", pairingCode: code, error: "" });
          console.log("\n────────────────────────────────────────");
          console.log(`🔑 Nancy Bot Pairing Code: \x1b[1m\x1b[32m${code}\x1b[0m`);
          console.log(`   → Open WhatsApp > Linked Devices > Link a Device > Enter Code`);
          console.log("────────────────────────────────────────\n");
          return;
        } catch (err) {
          console.warn(`[Pairing Attempt ${attempt}/5 Failed]: ${err.message}`);
          if (attempt === 5) {
            console.error("\x1b[31m[ERROR]\x1b[0m Pairing code request failed after 5 attempts.");
            forwardAuthUpdate({ error: err.message || "Pairing code request failed after 5 attempts." });
            pairingRequestSent = false;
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
        console.log("\x1b[90m%s\x1b[0m", "Fallback: Requesting pairing code (QR event not received yet)...");
        await requestWithRetry();
      }
    }, 8000);
  }

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, qr, lastDisconnect } = update;
    if (qr) {
      forwardAuthUpdate({ state: "qr", qr, error: "" });
    }

    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const reason = Object.entries(DisconnectReason).find(([, v]) => v === statusCode)?.[0] || "Unknown";
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut && statusCode !== 401;
      forwardAuthUpdate({
        state: shouldReconnect ? "connecting" : "disconnected",
        qr: "",
        pairingCode: "",
        error: shouldReconnect ? "" : `Session logged out (${reason})`
      });

      console.log(`\x1b[31m[DISCONNECT]\x1b[0m Reason: ${reason} (code ${statusCode}) | Reconnecting: ${shouldReconnect}`);

      if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
        console.log("\x1b[33m[SESSION CLEAR]\x1b[0m Session expired or logged out. Resetting main session directory...");
        sock.ev.removeAllListeners();
        setTimeout(() => {
          try {
            const fsDirect = require("fs");
            const resolvedSessionDir = path.resolve(sessionDir);
            const resolvedSessionsRoot = path.resolve("sessions");
            if (
              resolvedSessionDir &&
              resolvedSessionDir !== resolvedSessionsRoot &&
              resolvedSessionDir.endsWith("nancy_main") &&
              fsDirect.existsSync(resolvedSessionDir)
            ) {
              fsDirect.rmSync(resolvedSessionDir, { recursive: true, force: true });
              console.log("[SESSION CLEAR] Main session directory cleaned successfully.");
            } else {
              console.warn("[SESSION CLEAR SAFETY] Prevented deletion of root or invalid directory:", resolvedSessionDir);
            }
          } catch (err) {
            console.error("[SESSION CLEAR ERROR] Synchronous removal failed:", err.message);
          }

          if (!hasValidSession) {
            console.log("\x1b[33m[AUTO-RETRY]\x1b[0m Pairing code timed out. Regenerating fresh pairing code in 3s...");
            setTimeout(() => startNancy(), 3000);
          } else {
            process.exit(1);
          }
        }, 1500);
        return;
      }

      if (shouldReconnect) {
        reconnectTries++;
        // Calculate backoff delay with limit
        const delayMs = Math.min(
          config.RECONNECT_BASE_MS * Math.pow(2, reconnectTries - 1),
          config.RECONNECT_MAX_MS
        );
        console.log(`\x1b[90m[RECONNECT]\x1b[0m Retrying connection in ${delayMs / 1000}s (Attempt ${reconnectTries})...`);
        setTimeout(() => startNancy(), delayMs);
      }
    } else if (connection === "open") {
      reconnectTries = 0;
      botStatus = "connected";
      forwardAuthUpdate({ state: "open", qr: "", pairingCode: "", error: "" });
      console.log("\x1b[30m\x1b[47m%s\x1b[0m", ` 🤍 NANCY BOT CONNECTED `);
      const userId = jidNormalizedUser(sock.user.id);
      console.log(`Logged in as: ${userId}`);

      // Restore all user sessions in background
      const { restoreAllSessions } = require("./core/SessionManager");
      restoreAllSessions(sock).catch((err) => {
        console.error("[SESSION RESTORE] Failure:", err);
      });

      // Start background expiry checker
      const { startExpiryChecker } = require("./lib/expiryChecker");
      startExpiryChecker(sock);

      // Re-subscribe presence alerts for tracked users
      const tracker = require("./lib/tracker");
      tracker.resubscribeAll(sock).catch(() => {});

      if (!startMessageSent) {
        startMessageSent = true;
        (async () => {
          // Wait 3 seconds for session to stabilize before sending first messages
          await new Promise(r => setTimeout(r, 3000));

          const ownerJid = config.OWNER_NUMBER.includes("@") 
            ? config.OWNER_NUMBER 
            : `${config.OWNER_NUMBER}@s.whatsapp.net`;
          const userId = jidNormalizedUser(sock.user.id);

          const startupText = `🤍 *Nancy Bot is Connected!*\n\n` +
                              `• *Status:* Online\n` +
                              `• *Session Name:* nancy_main\n` +
                              `• *Uptime:* Just started\n\n` +
                              `— _Powered by Mughal Dev_`;

          try {
            await sock.sendMessage(ownerJid, { text: startupText });
            console.log("\x1b[32m%s\x1b[0m", "Startup notification sent to owner successfully.");
          } catch (e) {
            console.log("\x1b[33m%s\x1b[0m", `[WARN] Failed to send startup message to owner: ${e.message}`);
          }

          if (userId !== ownerJid) {
            try {
              await sock.sendMessage(userId, { text: startupText });
              console.log("\x1b[32m%s\x1b[0m", "Startup notification sent to actively paired user successfully.");
            } catch (e) {
              console.log("\x1b[33m%s\x1b[0m", `[WARN] Failed to send startup message to paired user: ${e.message}`);
            }
          }
        })().catch((err) => {
          console.error("[STARTUP MSG ERROR] Failed to send startup messages:", err.message);
        });
      }
    }
  });

  // Trackers listeners for online pings & ghost tracking
  const tracker = require("./lib/tracker");
  sock.ev.on("presence.update", async (presence) => {
    await tracker.handlePresenceUpdate(sock, presence.id, presence.presences);
  });

  sock.ev.on("message-receipt.update", (receipts) => {
    for (const r of receipts) {
      tracker.handleReceipt(r.key, r.receipt);
    }
  });

  // Group welcome & goodbye events listener
  sock.ev.on("group-participants.update", async (update) => {
    try {
      const { handleGroupParticipantsUpdate } = require("./lib/welcomeHelper");
      await handleGroupParticipantsUpdate(sock, update);
    } catch (e) {
      console.error("[GROUP PARTICIPANTS ERROR]", e.message);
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
    const { saveIncomingMessage } = require("./lib/messageHelper");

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
      await handleMasterMessage(sock, msg).catch((err) => {
        console.error("\x1b[31m[ERROR]\x1b[0m Error in master message handler:", err);
      });
    }
  });

  sock.ev.on("messages.update", async (updates) => {
    if (!Array.isArray(updates)) return;
    const { handleMessageDelete } = require("./lib/messageHelper");
    for (const upd of updates) {
      const pMsg = upd.update?.message?.protocolMessage;
      const isRevoke =
        (pMsg && (pMsg.type === 0 || pMsg.type === "REVOKE")) ||
        upd.update?.messageStubType === 68;
      if (isRevoke) {
        const deletedId = pMsg?.key?.id || upd.key?.id;
        await handleMessageDelete(sock, { key: upd.key || {} }, deletedId).catch(() => {});
      }
    }
  });
}

// ── Global Error Handlers ────────────────────────────────────────────────────
const TRANS_ERRORS = [
  "Connection Closed", "Connection Terminated", "connection closed",
  "MessageCounterError", "Key used already or never filled",
  "connection replaced", "Timed Out", "ECONNRESET", "ENOTFOUND",
  "socket hang up", "No sessions", "prekey bundle", "favor of incoming prekey"
];

function isTransient(err) {
  if (!err) return false;
  const msg = (err.message || err.toString() || "").toLowerCase();
  return TRANS_ERRORS.some(e => msg.includes(e.toLowerCase()));
}

process.on("unhandledRejection", (reason) => {
  if (isTransient(reason)) return;
  console.error("\x1b[31m[ERROR]\x1b[0m Unhandled Rejection:", reason?.message || reason);
});

process.on("uncaughtException", (err) => {
  if (isTransient(err)) return;
  console.error("\x1b[31m[FATAL]\x1b[0m Uncaught Exception:", err.message);
  if (err.stack) console.error(err.stack);
  process.exit(1);
});

startNancy().catch((err) => console.error("Startup Failure:", err));
