// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Reminder
//  Set time-based reminders and notifications directly in WhatsApp.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");

const dataPath = path.join(__dirname, "../../../data/reminders.json");
let sock_ref = null;
let pollInterval = null;

function parseTime(str) {
  if (!str) return 0;
  let ms = 0;
  const d = str.match(/(\d+)d/i);
  const h = str.match(/(\d+)h/i);
  const m = str.match(/(\d+)m/i);
  const s = str.match(/(\d+)s/i);
  if (d) ms += parseInt(d[1], 10) * 86400000;
  if (h) ms += parseInt(h[1], 10) * 3600000;
  if (m) ms += parseInt(m[1], 10) * 60000;
  if (s) ms += parseInt(s[1], 10) * 1000;
  return ms;
}

function formatMs(ms) {
  if (ms <= 0) return "0s";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  let out = "";
  if (d) out += `${d}d `;
  if (h) out += `${h}h `;
  if (m) out += `${m}m `;
  if (s || !out) out += `${s}s`;
  return out.trim();
}

function loadReminders() {
  try {
    return fs.readJsonSync(dataPath);
  } catch {
    return [];
  }
}

function saveReminders(data) {
  try {
    fs.ensureDirSync(path.dirname(dataPath));
    fs.writeJsonSync(dataPath, data, { spaces: 2 });
  } catch (err) {
    console.error("[reminder] Error saving reminders:", err.message);
  }
}

function startPoller() {
  if (pollInterval) return;
  pollInterval = setInterval(async () => {
    if (!sock_ref) return;
    const now = Date.now();
    const reminders = loadReminders();
    const remaining = [];

    for (const r of reminders) {
      if (now >= r.triggerAt) {
        try {
          const mentionTag = r.sender ? `@${r.sender.split("@")[0]}` : "";
          await sock_ref.sendMessage(r.targetJid, {
            text: [
              "⏰ *REMINDER NOTIFICATION!*",
              "",
              mentionTag ? `👤 ${mentionTag}` : "",
              `📝 *Note:* ${r.message}`,
              "",
              `_Scheduled at: ${new Date(r.createdAt).toLocaleTimeString()}_`
            ].filter(Boolean).join("\n"),
            mentions: r.sender ? [r.sender] : []
          });
        } catch (e) {
          console.error("[reminder] Failed to deliver notification:", e.message);
        }
      } else {
        remaining.push(r);
      }
    }

    if (remaining.length !== reminders.length) {
      saveReminders(remaining);
    }
  }, 10000);
}

module.exports = {
  name: "reminder",
  aliases: ["remind", "remindme", "timer"],
  category: "utility",
  description: "Set timed reminders and alerts directly on WhatsApp.",
  ownerOnly: false,
  groupOnly: false,
  privateOnly: false,
  usage: ".reminder <time> <message> | .reminder list | .reminder cancel <id>",
  example: ".reminder 30m Buy grocery items",

  async execute(sock, msg, args, config) {
    const from = msg.chatId || msg.raw?.key?.remoteJid || msg.key?.remoteJid;
    const raw = msg.raw || msg;
    const sender = msg.sender || (msg.isGroup ? msg.raw?.key?.participant : from);

    sock_ref = sock;
    startPoller();

    const sub = args[0]?.toLowerCase();

    // ── .reminder list ────────────────────────────────────────────────────────
    if (sub === "list" || sub === "all") {
      const reminders = loadReminders();
      const myReminders = reminders.filter(r => r.targetJid === from || r.sender === sender);
      if (!myReminders.length) {
        return sock.sendMessage(from, { text: "⏰ *No active reminders scheduled for this chat.*" }, { quoted: raw });
      }
      const now = Date.now();
      const lines = ["⏰ *Active Reminders:*", ""];
      myReminders.forEach((r, i) => {
        const left = r.triggerAt - now;
        const leftStr = left > 0 ? formatMs(left) : "Due now";
        lines.push(`*${i + 1}.* ⏳ *${leftStr}* left`);
        lines.push(`   📝 ${r.message}`);
        lines.push(`   🆔 ID: \`${r.id}\``);
        lines.push("");
      });
      return sock.sendMessage(from, { text: lines.join("\n") }, { quoted: raw });
    }

    // ── .reminder cancel <id> ─────────────────────────────────────────────────
    if (sub === "cancel" || sub === "del" || sub === "remove") {
      const id = args[1]?.toUpperCase();
      if (!id) {
        return sock.sendMessage(from, {
          text: "⚠️ *Usage:* `.reminder cancel <id>`\n_Use `.reminder list` to view active IDs._"
        }, { quoted: raw });
      }
      const reminders = loadReminders();
      const filtered = reminders.filter(r => r.id !== id);
      if (filtered.length === reminders.length) {
        return sock.sendMessage(from, { text: `❌ Reminder not found with ID: \`${id}\`` }, { quoted: raw });
      }
      saveReminders(filtered);
      return sock.sendMessage(from, { text: `✅ *Reminder cancelled successfully:* \`${id}\`` }, { quoted: raw });
    }

    // ── .reminder <time> <message> ────────────────────────────────────────────
    const timeStr = args[0];
    const message = args.slice(1).join(" ").trim();
    const delayMs = parseTime(timeStr);

    if (!timeStr || delayMs <= 0 || !message) {
      return sock.sendMessage(from, {
        text: [
          "⏰ *Nancy Reminder System*",
          "",
          "*Usage:* `.reminder <time> <message>`",
          "",
          "*Time formats:*",
          "  `10m` = 10 minutes",
          "  `1h` = 1 hour",
          "  `1h30m` = 1 hour 30 minutes",
          "  `45s` = 45 seconds",
          "",
          "*Examples:*",
          "  `.reminder 15m Check the server build`",
          "  `.reminder 2h Team standup call`",
          "",
          "• `.reminder list` — show active reminders",
          "• `.reminder cancel <id>` — delete a reminder"
        ].join("\n")
      }, { quoted: raw });
    }

    const id = Date.now().toString(36).toUpperCase();
    const reminder = {
      id,
      sender,
      targetJid: from,
      message,
      triggerAt: Date.now() + delayMs,
      createdAt: Date.now()
    };

    const reminders = loadReminders();
    reminders.push(reminder);
    saveReminders(reminders);

    await sock.sendMessage(from, {
      text: [
        "✅ *Reminder Set!*",
        "",
        `📝 *Task:* ${message}`,
        `⏳ *Due in:* ${formatMs(delayMs)}`,
        `🆔 *Reminder ID:* \`${id}\``,
        "",
        `_Cancel anytime with \`.reminder cancel ${id}\`_`
      ].join("\n")
    }, { quoted: raw });
  }
};
