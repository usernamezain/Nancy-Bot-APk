// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — AutoRun Scheduler
//  Schedule bot commands and messages to execute automatically at intervals.
// ─────────────────────────────────────────────────────────────────────────────

const crypto = require("crypto");
const autorunLib = require("../../../lib/autorun");

const MIN_INTERVAL_MS = 60000; // 1 minute minimum

module.exports = {
  name: "autorun",
  aliases: ["autotask", "cronjob"],
  category: "owner",
  description: "Schedule bot commands to run automatically at set intervals.",
  ownerOnly: true,
  groupOnly: false,
  privateOnly: false,
  usage: ".autorun add <time> <cmd> [--repeat] [--in <chat>] | .autorun list | .autorun cancel <id> | .autorun clear",
  example: ".autorun add 30m .weather Lahore --repeat",

  async execute(sock, msg, args, config) {
    const from = msg.chatId || msg.raw?.key?.remoteJid || msg.key?.remoteJid;
    const raw = msg.raw || msg;

    // Ensure socket reference and polling loop are active
    autorunLib.setSock(sock);
    autorunLib.startPoller();

    const action = args[0]?.toLowerCase();

    // ── .autorun list ─────────────────────────────────────────────────────────
    if (action === "list" || action === "ls") {
      const tasks = autorunLib.listTasks();
      if (!tasks.length) {
        return sock.sendMessage(from, {
          text: "⚡ *No AutoRun tasks currently scheduled.*\n\n_Use `.autorun add <time> <command>` to schedule one._"
        }, { quoted: raw });
      }

      const now = Date.now();
      const lines = ["⚡ *Nancy AutoRun Scheduled Tasks:*", ""];
      tasks.forEach((t, i) => {
        const left = t.nextRunAt - now;
        const leftStr = left > 0 ? autorunLib.formatMs(left) : "Running soon...";
        const cmds = t.commands || [t.command];
        lines.push(`*${i + 1}.* ⏰ In *${leftStr}*`);
        lines.push(`   🔢 Commands: ${cmds.map(c => `\`${c}\``).join(", ")}`);
        lines.push(`   🔁 Repeat: ${t.repeat ? `every ${autorunLib.formatMs(t.intervalMs)}` : "One-time"}`);
        lines.push(`   📍 Chat: \`${t.chatJid}\``);
        if (t.runCount) lines.push(`   ✅ Executed: ${t.runCount} time(s)`);
        lines.push(`   🆔 ID: \`${t.id}\``);
        lines.push("");
      });
      return sock.sendMessage(from, { text: lines.join("\n") }, { quoted: raw });
    }

    // ── .autorun cancel <id> ──────────────────────────────────────────────────
    if (action === "cancel" || action === "del" || action === "remove") {
      const id = args[1];
      if (!id) {
        return sock.sendMessage(from, {
          text: "⚠️ *Usage:* `.autorun cancel <id>`\n_Use `.autorun list` to view task IDs._"
        }, { quoted: raw });
      }
      const removed = autorunLib.removeTask(id);
      return sock.sendMessage(from, {
        text: removed
          ? `✅ *AutoRun task cancelled:* \`${id}\``
          : `❌ Task not found with ID: \`${id}\``
      }, { quoted: raw });
    }

    // ── .autorun clear ────────────────────────────────────────────────────────
    if (action === "clear" || action === "clearall") {
      autorunLib.clearAll();
      return sock.sendMessage(from, {
        text: "🗑️ *All AutoRun tasks have been cleared!*"
      }, { quoted: raw });
    }

    // ── .autorun add <time> <commands> [--repeat] [--in <chat>] ───────────────
    if (action === "add" || action === "set" || action === "new") {
      let taskArgs = args.slice(1);

      const repeat = taskArgs.includes("--repeat");
      taskArgs = taskArgs.filter(a => a !== "--repeat");

      let targetChat = from;
      const inIdx = taskArgs.indexOf("--in");
      if (inIdx !== -1 && taskArgs[inIdx + 1]) {
        targetChat = taskArgs[inIdx + 1];
        taskArgs.splice(inIdx, 2);
      }

      const timeStr = taskArgs[0];
      const rawCommands = taskArgs.slice(1).join(" ");
      const commands = rawCommands
        .split(",")
        .map(c => c.trim())
        .filter(Boolean);

      if (!timeStr || commands.length === 0) {
        return sock.sendMessage(from, {
          text: [
            "⚡ *AutoRun Task Setup*",
            "",
            "*Single command:*",
            "  `.autorun add 10m .ping`",
            "",
            "*Command sequence:*",
            "  `.autorun add 1h .weather Lahore, .quote`",
            "",
            "*Recurring interval:*",
            "  `.autorun add 30m .ping --repeat`",
            "",
            "*Target specific chat:*",
            "  `.autorun add 2h .quote --in 120363...@g.us --repeat`",
            "",
            "• `.autorun list` — view active tasks",
            "• `.autorun cancel <id>` — remove a task",
            "• `.autorun clear` — clear all tasks"
          ].join("\n")
        }, { quoted: raw });
      }

      const intervalMs = autorunLib.parseTime(timeStr);
      if (intervalMs <= 0) {
        return sock.sendMessage(from, {
          text: `❌ Invalid duration: \`${timeStr}\`\n\nExamples: \`10m\`, \`1h\`, \`1h30m\`, \`45s\``
        }, { quoted: raw });
      }

      if (repeat && intervalMs < MIN_INTERVAL_MS) {
        return sock.sendMessage(from, {
          text: "⚠️ Minimum recurring interval is *1 minute* to prevent spam."
        }, { quoted: raw });
      }

      const taskId = crypto.randomBytes(4).toString("hex");
      const nextRunAt = Date.now() + intervalMs;

      autorunLib.addTask({
        id: taskId,
        chatJid: targetChat,
        commands,
        intervalMs,
        nextRunAt,
        repeat,
        createdAt: new Date().toISOString(),
        runCount: 0
      });

      return sock.sendMessage(from, {
        text: [
          "✅ *AutoRun Task Scheduled!*",
          "",
          `⏰ *First run in:* ${autorunLib.formatMs(intervalMs)}`,
          `🔁 *Mode:* ${repeat ? `Repeats every ${autorunLib.formatMs(intervalMs)}` : "One-time"}`,
          `🔢 *Commands:* ${commands.map(c => `\`${c}\``).join(", ")}`,
          `📍 *Target Chat:* \`${targetChat}\``,
          `🆔 *Task ID:* \`${taskId}\``
        ].join("\n")
      }, { quoted: raw });
    }

    // ── Help default ──────────────────────────────────────────────────────────
    return sock.sendMessage(from, {
      text: [
        "⚡ *Nancy AutoRun Scheduler*",
        "",
        "• `.autorun add <time> <cmd> [--repeat] [--in <chat>]`",
        "• `.autorun list` — show scheduled tasks",
        "• `.autorun cancel <id>` — delete a task",
        "• `.autorun clear` — remove all tasks",
        "",
        "_Example:_ `.autorun add 1h .weather Lahore --repeat`"
      ].join("\n")
    }, { quoted: raw });
  }
};
