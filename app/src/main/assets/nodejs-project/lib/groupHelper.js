// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Robust Group Permissions & Identification Helper
//  Provides unified participant matching supporting:
//  - Traditional phone JIDs (@s.whatsapp.net)
//  - Multi-device IDs (:1, :2, etc.)
//  - WhatsApp LIDs (@lid)
//  - Bare phone numbers
// ─────────────────────────────────────────────────────────────────────────────

const { jidNormalizedUser, jidDecode } = require("@whiskeysockets/baileys");

/**
 * Collects all candidate identifiers representing the bot instance.
 * @param {import("@whiskeysockets/baileys").WASocket} sock 
 * @param {object} [config] 
 * @returns {Set<string>}
 */
function getBotIdentifiers(sock, config = {}) {
  const ids = new Set();
  const cfg = config.BOT_NUMBER ? config : require("../config");

  const add = (val) => {
    if (!val) return;
    const str = String(val).trim();
    if (!str) return;
    ids.add(str);
    try {
      const norm = jidNormalizedUser(str);
      if (norm) ids.add(norm);
    } catch {}
    try {
      const dec = jidDecode(str);
      if (dec?.user) ids.add(dec.user);
    } catch {}
    const digits = str.replace(/[^0-9]/g, "");
    if (digits.length >= 7) {
      ids.add(digits);
      ids.add(`${digits}@s.whatsapp.net`);
    }
  };

  add(sock?.user?.id);
  add(sock?.user?.lid);
  add(sock?.authState?.creds?.me?.id);
  add(sock?.authState?.creds?.me?.lid);
  add(sock?.phone);
  add(cfg?.BOT_NUMBER);
  add(cfg?.OWNER_NUMBER);

  return ids;
}

/**
 * Checks if a participant matches a set of candidate identifiers.
 * @param {object} p Participant object from groupMetadata
 * @param {Set<string>} candidateSet 
 * @returns {boolean}
 */
function matchesCandidate(p, candidateSet) {
  if (!p || !candidateSet) return false;
  const toCheck = [];
  if (p.id) toCheck.push(p.id);
  if (p.jid) toCheck.push(p.jid);
  if (p.lid) toCheck.push(p.lid);
  if (p.phoneNumber) toCheck.push(p.phoneNumber);

  for (const item of toCheck) {
    if (candidateSet.has(item)) return true;
    try {
      const norm = jidNormalizedUser(item);
      if (candidateSet.has(norm)) return true;
    } catch {}
    try {
      const dec = jidDecode(item);
      if (dec?.user && candidateSet.has(dec.user)) return true;
    } catch {}
    const digits = String(item).replace(/[^0-9]/g, "");
    if (digits.length >= 7 && candidateSet.has(digits)) return true;
  }
  return false;
}

/**
 * Finds a specific participant in group participants array.
 * @param {Array<object>} participants 
 * @param {string} targetJidOrUser 
 * @param {import("@whiskeysockets/baileys").WASocket} [sock] 
 * @returns {object|undefined}
 */
function findParticipant(participants, targetJidOrUser, sock = null) {
  if (!Array.isArray(participants) || !targetJidOrUser) return undefined;

  const targetSet = new Set();
  const rawTarget = String(targetJidOrUser).trim();
  targetSet.add(rawTarget);
  try {
    const norm = jidNormalizedUser(rawTarget);
    if (norm) targetSet.add(norm);
  } catch {}
  try {
    const dec = jidDecode(rawTarget);
    if (dec?.user) targetSet.add(dec.user);
  } catch {}
  const digits = rawTarget.replace(/[^0-9]/g, "");
  if (digits.length >= 7) {
    targetSet.add(digits);
    targetSet.add(`${digits}@s.whatsapp.net`);
  }

  return participants.find(p => matchesCandidate(p, targetSet));
}

/**
 * Finds the bot's participant entry in group participants array.
 * @param {Array<object>} participants 
 * @param {import("@whiskeysockets/baileys").WASocket} sock 
 * @param {object} [config] 
 * @returns {object|undefined}
 */
function getBotParticipant(participants, sock, config = {}) {
  if (!Array.isArray(participants) || !sock) return undefined;
  const botIds = getBotIdentifiers(sock, config);
  return participants.find(p => matchesCandidate(p, botIds));
}

/**
 * Checks whether the bot is an admin in the group.
 * @param {import("@whiskeysockets/baileys").WASocket} sock 
 * @param {object|Array} groupMetadataOrParticipants 
 * @returns {boolean}
 */
function isBotAdmin(sock, groupMetadataOrParticipants) {
  const participants = Array.isArray(groupMetadataOrParticipants)
    ? groupMetadataOrParticipants
    : groupMetadataOrParticipants?.participants;

  if (!participants) return false;
  const botP = getBotParticipant(participants, sock);
  return botP?.admin === "admin" || botP?.admin === "superadmin";
}

/**
 * Evaluates full group permissions for a command or message.
 * @param {import("@whiskeysockets/baileys").WASocket} sock 
 * @param {object} m Message context
 * @param {object} [config] 
 * @returns {Promise<{
 *   groupMetadata: object,
 *   isBotAdmin: boolean,
 *   isAdmin: boolean,
 *   isOwner: boolean,
 *   senderJid: string,
 *   botParticipant: object|undefined,
 *   userParticipant: object|undefined
 * }>}
 */
async function checkGroupPerms(sock, m, config = {}) {
  const cfg = config.OWNER_NUMBER ? config : require("../config");
  const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
  const raw = m.raw || m;

  let groupMetadata;
  try {
    groupMetadata = await sock.groupMetadata(from);
  } catch (err) {
    throw new Error(`Failed to fetch group metadata: ${err.message}`);
  }

  const participants = groupMetadata.participants || [];

  // 1. Resolve Bot admin status
  const botParticipant = getBotParticipant(participants, sock, cfg);
  const botIsAdmin = botParticipant?.admin === "admin" || botParticipant?.admin === "superadmin";

  // 2. Resolve Sender admin status
  const senderJid = m.sender || raw.key?.participant || m.key?.participant || from;
  const userParticipant = findParticipant(participants, senderJid, sock);
  const userIsAdmin = userParticipant?.admin === "admin" || userParticipant?.admin === "superadmin";

  // 3. Resolve Owner status
  const ownerDigits = String(cfg.OWNER_NUMBER || "").replace(/[^0-9]/g, "");
  const senderDigits = String(senderJid).replace(/[^0-9]/g, "");
  const isOwner = raw.key?.fromMe || m.fromMe || (ownerDigits && senderDigits.endsWith(ownerDigits));

  return {
    groupMetadata,
    isBotAdmin: botIsAdmin,
    isAdmin: isOwner || userIsAdmin,
    isOwner,
    senderJid,
    botParticipant,
    userParticipant
  };
}

module.exports = {
  getBotIdentifiers,
  matchesCandidate,
  findParticipant,
  getBotParticipant,
  isBotAdmin,
  checkGroupPerms
};
