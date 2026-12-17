// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — System Diagnostics and Health Profiler (.sysinfo)
//  Queries system memory, CPU load, process uptime, and disk allocation.
//  Owner only.
//  Commands: .sysinfo, .status, .system
// ─────────────────────────────────────────────────────────────────────────────

const os = require("os");
const { execSync } = require("child_process");

module.exports = {
  name: "sysinfo",
  aliases: ["status", "system"],
  category: "developer",
  description: "Displays system resources, CPU load, RAM allocation, and disk space details.",
  usage: ".sysinfo",
  example: ".sysinfo",
  ownerOnly: true,

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    // 1. Calculate Uptime
    const processUptime = process.uptime();
    const osUptime = os.uptime();

    const formatDuration = (sec) => {
      const d = Math.floor(sec / (3600 * 24));
      const h = Math.floor((sec % (3600 * 24)) / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = Math.floor(sec % 60);
      return `${d > 0 ? `${d}d ` : ""}${h > 0 ? `${h}h ` : ""}${m > 0 ? `${m}m ` : ""}${s}s`;
    };

    // 2. RAM and Memory usage
    const totalMem = (os.totalmem() / 1024 / 1024 / 1024).toFixed(2);
    const freeMem = (os.freemem() / 1024 / 1024 / 1024).toFixed(2);
    const usedMem = (totalMem - freeMem).toFixed(2);

    const memoryUsage = process.memoryUsage();
    const heapUsed = (memoryUsage.heapUsed / 1024 / 1024).toFixed(2);
    const heapTotal = (memoryUsage.heapTotal / 1024 / 1024).toFixed(2);
    const rss = (memoryUsage.rss / 1024 / 1024).toFixed(2);

    // 3. CPU Load
    const cpuCores = os.cpus();
    const loadAvg = os.loadavg(); // Returns load averages [1, 5, 15] mins
    const cpuModel = cpuCores[0]?.model || "Unknown CPU";

    // 4. Disk Space (Windows check)
    let diskInfo = "";
    try {
      const stdout = execSync("wmic logicaldisk get caption,freespace,size", { encoding: "utf8", timeout: 5000 });
      const lines = stdout.split(/\r?\n/).filter(line => line.trim() !== "");
      if (lines.length > 1) {
        lines.slice(1).forEach(line => {
          const cols = line.trim().split(/\s+/);
          if (cols.length >= 3) {
            const drive = cols[0];
            const freeBytes = parseInt(cols[1], 10);
            const totalBytes = parseInt(cols[2], 10);
            if (!isNaN(freeBytes) && !isNaN(totalBytes)) {
              const free = (freeBytes / 1024 / 1024 / 1024).toFixed(2);
              const total = (totalBytes / 1024 / 1024 / 1024).toFixed(2);
              const percentUsed = (((total - free) / total) * 100).toFixed(0);
              diskInfo += `  • *Drive ${drive}* Free: ${free} GB / Total: ${total} GB _(${percentUsed}% Used)_\n`;
            }
          }
        });
      }
    } catch {
      // Fallback for Linux or failed wmic queries
      try {
        const stdout = execSync("df -h /", { encoding: "utf8", timeout: 5000 });
        const lines = stdout.split("\n");
        if (lines[1]) {
          diskInfo = `  • *Root /:* ${lines[1].trim().replace(/\s+/g, " ")}\n`;
        }
      } catch {
        diskInfo = "  • *Disk Info:* N/A (Failed to read disk space)\n";
      }
    }

    const sysText =
      `⚙️ *NANCY SYSTEM DIAGNOSTICS* ⚙️\n\n` +
      `💻 *Host System Info:*\n` +
      `  • *OS Platform:* ${os.type()} (${os.arch()})\n` +
      `  • *CPU Model:* ${cpuModel} (${cpuCores.length} Cores)\n` +
      `  • *CPU Load Avg (1/5/15m):* ${loadAvg.map(l => l.toFixed(2)).join(", ") || "N/A"}\n\n` +
      `⏱️ *Uptimes:*\n` +
      `  • *Bot Runtime:* ${formatDuration(processUptime)}\n` +
      `  • *Server Uptime:* ${formatDuration(osUptime)}\n\n` +
      `🧠 *RAM & Memory Metrics:*\n` +
      `  • *Server RAM:* ${usedMem} GB / ${totalMem} GB used\n` +
      `  • *Node RSS (Resident Size):* ${rss} MB\n` +
      `  • *Node Heap Allocation:* ${heapUsed} MB / ${heapTotal} MB\n\n` +
      `💾 *Disk Space Allocation:*\n` +
      `${diskInfo || "  • N/A\n"}\n` +
      `— _Nancy Bot Admin Dashboard_`;

    await sock.sendMessage(from, { text: sysText }, { quoted: raw });
  }
};
