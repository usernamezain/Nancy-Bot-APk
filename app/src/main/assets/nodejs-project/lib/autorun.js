// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — AutoRun Task Scheduler
//  Enables scheduled and recurring automated command execution.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

const dataPath = path.join(__dirname, "..", "data", "autoruns.json");

let sock_ref = null;
let pollInterval = null;

// Parse human readable time duration (e.g. 10m, 1h, 1h30m, 45s)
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

function loadData() {
  try {
    return fs.readJsonSync(dataPath);
  } catch {
    return [];
  }
}

function saveData(data) {
  try {
    fs.ensureDirSync(path.dirname(dataPath));
    fs.writeJsonSync(dataPath, data, { spaces: 2 });
  } catch (err) {
    console.error("[autorun] Error saving tasks:", err.message);
  }
}

function setSock(sock) {
  sock_ref = sock;
}

async function executeCommand(chatJid, fullCmd, sock) {
  const config = require("../config");
  const { plugins } = require("../core/PluginLoader");
  const prefix = config.PREFIX || ".";

  let cmdText = fullCmd.trim();
  let isPrefixed = cmdText.startsWith(prefix);
  if (isPrefixed) {
    cmdText = cmdText.slice(prefix.length).trim();
  }

  const parts = cmdText.split(/\s+/);
  const command = parts[0]?.toLowerCase();
  const args = parts.slice(1);

  const plugin = plugins.get(command);

  if (plugin && typeof plugin.execute === "function") {
    const mockMsg = {
      chatId: chatJid,
      sender: sock.user?.id ? jidNormalizedUser(sock.user.id) : chatJid,
      isGroup: chatJid.endsWith("@g.us"),
      isNewsletter: chatJid.endsWith("@newsletter"),
      fromMe: true,
      isBotAdmin: true,
      isSessionOwner: true,
      prefix: prefix,
      raw: {
        key: {
          remoteJid: chatJid,
          fromMe: true,
          id: `AUTORUN_${Date.now()}`
        },
        message: {
          conversation: fullCmd
        }
      }
    };
    await plugin.execute(sock, mockMsg, args, config, null, {});
  } else {
    // Send plain message if not a recognized plugin
    await sock.sendMessage(chatJid, { text: fullCmd });
  }
}

function startPoller() {
  if (pollInterval) return;
  pollInterval = setInterval(async () => {
    if (!sock_ref) return;

    const now = Date.now();
    const tasks = loadData();
    let changed = false;

    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (now < task.nextRunAt) continue;

      const commands = task.commands || [task.command];

      for (let ci = 0; ci < commands.length; ci++) {
        const cmd = commands[ci].trim();
        try {
          console.log(`[autorun] Executing task [${task.id}]: "${cmd}"`);
          await executeCommand(task.chatJid, cmd, sock_ref);
        } catch (e) {
          console.error(`[autorun] Execution failed for "${cmd}":`, e.message);
          await sock_ref.sendMessage(task.chatJid, {
            text: `⚡ *[AutoRun Error]*\nStep ${ci + 1}/${commands.length}: \`${cmd}\`\n_${e.message}_`
          }).catch(() => {});
          break;
        }

        if (ci < commands.length - 1) {
          await new Promise(r => setTimeout(r, 1000));
        }
      }

      if (task.repeat) {
        tasks[i].nextRunAt = now + task.intervalMs;
        tasks[i].runCount = (tasks[i].runCount || 0) + 1;
        tasks[i].lastRanAt = new Date(now).toISOString();
      } else {
        tasks.splice(i, 1);
      }
      changed = true;
    }

    if (changed) saveData(tasks);
  }, 10000);
}

function addTask(task) {
  const tasks = loadData();
  tasks.push(task);
  saveData(tasks);
}

function removeTask(id) {
  const tasks = loadData();
  const filtered = tasks.filter(t => t.id !== id);
  if (filtered.length === tasks.length) return false;
  saveData(filtered);
  return true;
}

function listTasks() {
  return loadData();
}

function clearAll() {
  saveData([]);
}

module.exports = {
  parseTime,
  formatMs,
  setSock,
  startPoller,
  addTask,
  removeTask,
  listTasks,
  clearAll,
  executeCommand
};
