// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Expiry Checker
//  Monitors expiration dates of users, warns them, and kills expired sessions.
// ─────────────────────────────────────────────────────────────────────────────

const { Op } = require("./db/master");
const path = require("path");
const fs = require("fs-extra");

const config = require("../config");
const { User } = require("./db/master");
const { getUserDb } = require("./db/userDb");
const SessionManager = require("../core/SessionManager");

let currentMainSock = null;

/**
 * Runs the expiry checker task
 */
async function checkExpirations() {
  if (!currentMainSock) return;
  console.log("\x1b[90m%s\x1b[0m", "[EXPIRY] Running background expiry check...");

  try {
    const now = new Date();

    // 1. Process Expired Users
    const expiredUsers = await User.findAll({
      where: {
        status: "active",
        expiresAt: {
          [Op.lt]: now,
        },
      },
    });

    for (const user of expiredUsers) {
      console.log(`[EXPIRY] User ${user.phone} has expired. Terminating session.`);

      // Disconnect socket session
      await SessionManager.stopSession(user.phone);

      // Clean session credentials
      const sessionDir = path.join(path.resolve(config.USER_SESSIONS_DIR), user.phone);
      await fs.remove(sessionDir).catch(() => {});

      // Mark status as pending so they must request approval again
      user.status = "pending";
      await user.save();

      // Notify User
      const userJid = `${user.phone}@s.whatsapp.net`;
      await currentMainSock.sendMessage(userJid, {
        text: `⚠️ *Nancy Bot — Access Expired*\n\nYour Nancy subscription has expired. Your private session has been terminated.\nContact the owner to renew your access.\n\n— _Powered by Mughal Dev_`
      }).catch(() => {});

      // Notify Owner
      const ownerJid = config.OWNER_NUMBER.includes("@")
        ? config.OWNER_NUMBER
        : `${config.OWNER_NUMBER}@s.whatsapp.net`;
      await currentMainSock.sendMessage(ownerJid, {
        text: `⏳ *Nancy Expiry Alert*\n\nUser @${user.phone} has expired and their session has been disconnected.`,
        mentions: [userJid]
      }).catch(() => {});
    }

    // 2. Process Expiry Warnings (3 days remaining)
    const threeDaysFromNow = new Date();
    threeDaysFromNow.setDate(threeDaysFromNow.getDate() + 3);

    const warningUsers = await User.findAll({
      where: {
        status: "active",
        expiresAt: {
          [Op.between]: [now, threeDaysFromNow],
        },
      },
    });

    for (const user of warningUsers) {
      try {
        const { UserSetting } = await getUserDb(user.phone);
        const warningSent = await UserSetting.findByPk("expiry_warning_sent");

        if (!warningSent || warningSent.value !== "true") {
          const userJid = `${user.phone}@s.whatsapp.net`;
          const remainingDays = Math.ceil((new Date(user.expiresAt) - now) / (1000 * 60 * 60 * 24));

          await currentMainSock.sendMessage(userJid, {
            text: `⚠️ *Nancy Bot — Expiration Warning*\n\nYour access to Nancy Bot will expire in *${remainingDays} days* (${new Date(user.expiresAt).toLocaleDateString()}).\nContact the owner to extend your subscription to avoid service interruption.\n\n— _Powered by Mughal Dev_`
          }).catch(() => {});

          await UserSetting.upsert({ key: "expiry_warning_sent", value: "true" });
          console.log(`[EXPIRY] Sent 3-day warning notice to ${user.phone}`);
        }
      } catch (err) {
        console.error(`[EXPIRY] Failed to process warning check for ${user.phone}:`, err.message);
      }
    }

  } catch (err) {
    console.error("[EXPIRY] Error running expiry checking loop:", err);
  }
}

/**
 * Starts the scheduling check loop (every 6 hours)
 * @param {import("@whiskeysockets/baileys").WASocket} mainSock 
 */
function startExpiryChecker(mainSock) {
  currentMainSock = mainSock;

  if (global.expiryIntervalRegistered) {
    // Already running the check interval, just execute once for the new socket
    checkExpirations();
    return;
  }
  global.expiryIntervalRegistered = true;

  // Execute check on boot
  checkExpirations();

  // Set interval to execute every 6 hours
  setInterval(() => {
    checkExpirations();
  }, 6 * 60 * 60 * 1000);
}

module.exports = {
  startExpiryChecker,
  checkExpirations,
};
