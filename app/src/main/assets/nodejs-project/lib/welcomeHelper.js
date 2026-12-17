// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Welcome & Goodbye Helper
//  Listens to group-participants.update and sends formatted greeting/farewell messages.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

const greetingsPath = path.join(process.cwd(), "data", "greetings.json");

const DEFAULT_WELCOME = "👋 Welcome @user to *{group}*!\n\n📌 *Group Description:*\n{desc}\n\n👥 *Member Count:* {count}\n\n_Enjoy your time with us!_";
const DEFAULT_GOODBYE = "👋 Goodbye @user from *{group}*. We wish you all the best!";

async function loadGreetings() {
  await fs.ensureDir(path.dirname(greetingsPath));
  if (fs.existsSync(greetingsPath)) {
    try {
      return await fs.readJson(greetingsPath);
    } catch {
      return {};
    }
  }
  return {};
}

async function saveGreetings(data) {
  await fs.ensureDir(path.dirname(greetingsPath));
  await fs.writeJson(greetingsPath, data, { spaces: 2 });
}

/**
 * Handle Baileys group-participants.update event
 * @param {import("@whiskeysockets/baileys").WASocket} sock
 * @param {{ id: string, participants: string[], action: 'add'|'remove'|'promote'|'demote' }} update
 */
async function handleGroupParticipantsUpdate(sock, update) {
  if (!update || !update.id || !Array.isArray(update.participants) || update.participants.length === 0) {
    return;
  }

  const { id: groupId, participants, action } = update;
  if (action !== "add" && action !== "remove") return;

  const allGreetings = await loadGreetings();
  const groupConfig = allGreetings[groupId];
  if (!groupConfig) return;

  const isWelcome = action === "add";
  const configEntry = isWelcome ? groupConfig.welcome : groupConfig.goodbye;

  if (!configEntry || !configEntry.enabled) return;

  let groupMetadata;
  try {
    groupMetadata = await sock.groupMetadata(groupId);
  } catch (err) {
    return;
  }

  const groupName = groupMetadata.subject || "the group";
  const groupDesc = groupMetadata.desc ? groupMetadata.desc.toString() : "No description provided.";
  const memberCount = groupMetadata.participants.length;
  const dateStr = new Date().toLocaleDateString();

  const template = configEntry.message || (isWelcome ? DEFAULT_WELCOME : DEFAULT_GOODBYE);

  for (const participant of participants) {
    const pJid = jidNormalizedUser(participant);
    const pNumber = pJid.split("@")[0];

    // Don't send welcome to the bot itself
    const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : null;
    if (pJid === botJid) continue;

    let formatted = template
      .replace(/@user/g, `@${pNumber}`)
      .replace(/\{user\}/g, `@${pNumber}`)
      .replace(/\{group\}/g, groupName)
      .replace(/\{desc\}/g, groupDesc)
      .replace(/\{count\}/g, memberCount.toString())
      .replace(/\{date\}/g, dateStr);

    try {
      await sock.sendMessage(groupId, {
        text: formatted,
        mentions: [pJid]
      });
    } catch (err) {
      console.error(`[Welcome/Goodbye Error]:`, err.message);
    }
  }
}

module.exports = {
  loadGreetings,
  saveGreetings,
  handleGroupParticipantsUpdate,
  DEFAULT_WELCOME,
  DEFAULT_GOODBYE
};
