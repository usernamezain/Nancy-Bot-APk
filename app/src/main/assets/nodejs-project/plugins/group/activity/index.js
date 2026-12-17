// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Group Activity Leaderboard & Ghost Member Finder
//  .active, .topmembers, .ghostlist, .inactives
// ─────────────────────────────────────────────────────────────────────────────

const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const { Message, sequelize } = require("../../../lib/db/master");

// Check admin
async function checkAdmin(sock, m, config) {
  const from = m.chatId || m.raw?.key?.remoteJid;
  const raw = m.raw || m;
  const groupMetadata = await sock.groupMetadata(from);

  const senderJid = jidNormalizedUser(m.sender || raw.key?.participant || from);
  const userParticipant = groupMetadata.participants.find(p => jidNormalizedUser(p.id) === senderJid);
  const isAdmin = userParticipant?.admin === "admin" || userParticipant?.admin === "superadmin";

  const ownerJid = jidNormalizedUser(
    config.OWNER_NUMBER.includes("@")
      ? config.OWNER_NUMBER
      : `${config.OWNER_NUMBER}@s.whatsapp.net`
  );
  const isOwner = raw.key?.fromMe || senderJid === ownerJid;

  return { isAdmin: isOwner || isAdmin, groupMetadata, senderJid };
}

module.exports = [
  // 1. Group Activity Leaderboard
  {
    name: "active",
    aliases: ["topmembers", "leaderboard"],
    category: "group",
    groupOnly: true,
    description: "Display the top 10 most active chatters in this group.",
    usage: ".active",

    async execute(sock, m, args) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      try {
        const topSenders = await Message.findAll({
          where: { chatId: from },
          attributes: [
            "sender",
            [sequelize.fn("COUNT", sequelize.col("msgId")), "messageCount"]
          ],
          group: ["sender"],
          order: [[sequelize.literal("messageCount"), "DESC"]],
          limit: 10,
          raw: true
        });

        if (!topSenders || topSenders.length === 0) {
          return sock.sendMessage(from, {
            text: "📊 *No messages logged for this group yet.* Start chatting to build the leaderboard!"
          }, { quoted: raw });
        }

        const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
        const mentions = [];

        let leaderboardText = `🏆 *GROUP ACTIVITY LEADERBOARD*\n` +
                              `_Top chatters in this group:_\n\n`;

        topSenders.forEach((entry, idx) => {
          const sJid = jidNormalizedUser(entry.sender);
          mentions.push(sJid);
          const icon = medals[idx] || "🎖️";
          const count = entry.messageCount;
          leaderboardText += `${icon} @${sJid.split("@")[0]} — *${count}* msgs\n`;
        });

        leaderboardText += `\n────────────────────────\n` +
                           `_Keep chatting to climb the ranks!_`;

        await sock.sendMessage(from, {
          text: leaderboardText,
          mentions
        }, { quoted: raw });

      } catch (err) {
        console.error("[Leaderboard Error]:", err.message);
        await sock.sendMessage(from, { text: `❌ Failed to fetch leaderboard: ${err.message}` }, { quoted: raw });
      }
    }
  },

  // 2. Ghost / Inactive Member Finder
  {
    name: "ghostlist",
    aliases: ["inactives"],
    category: "group",
    groupOnly: true,
    description: "Identify inactive/ghost members who have never spoken in the group logs. (Admins only)",
    usage: ".ghostlist",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;

      const perms = await checkAdmin(sock, m, config);
      if (!perms.isAdmin) {
        return sock.sendMessage(from, { text: "❌ *Access Denied:* Only group admins can view the ghost list." }, { quoted: raw });
      }

      await sock.sendMessage(from, { react: { text: "🔍", key: raw.key } }).catch(() => {});

      try {
        // Fetch all active senders recorded in this group
        const recordedSenders = await Message.findAll({
          where: { chatId: from },
          attributes: ["sender"],
          group: ["sender"],
          raw: true
        });

        const activeSet = new Set(recordedSenders.map(r => jidNormalizedUser(r.sender)));
        const allParticipants = perms.groupMetadata.participants;

        const ghostMembers = allParticipants.filter(p => {
          const pJid = jidNormalizedUser(p.id);
          // Ignore admins and the bot itself
          const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : "";
          if (pJid === botJid || p.admin) return false;
          return !activeSet.has(pJid);
        });

        if (ghostMembers.length === 0) {
          return sock.sendMessage(from, {
            text: "🎉 *No ghost members detected!* Every non-admin member has actively participated."
          }, { quoted: raw });
        }

        let ghostText = `👻 *GHOST / INACTIVE MEMBERS (${ghostMembers.length})*\n` +
                        `_Members with 0 messages in current logs:_\n\n`;

        // Display up to 50 members
        const displayList = ghostMembers.slice(0, 50);
        displayList.forEach((g, i) => {
          ghostText += `${i + 1}. +${g.id.split("@")[0]}\n`;
        });

        if (ghostMembers.length > 50) {
          ghostText += `\n_...and ${ghostMembers.length - 50} more members._\n`;
        }

        ghostText += `\n────────────────────────\n` +
                     `_Tip: Admins can use \`.kick @user\` to remove inactive numbers._`;

        await sock.sendMessage(from, { text: ghostText }, { quoted: raw });

      } catch (err) {
        console.error("[Ghostlist Error]:", err.message);
        await sock.sendMessage(from, { text: `❌ Failed to find ghost members: ${err.message}` }, { quoted: raw });
      }
    }
  }
];
