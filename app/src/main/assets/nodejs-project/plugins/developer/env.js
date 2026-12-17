// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Environment Config Editor (.env)
//  Backed by lib/envManager.js with secret masking and atomic .env.bak backups.
// ─────────────────────────────────────────────────────────────────────────────

const path = require("path");
const envManager = require("../../lib/envManager");

module.exports = {
  name: "env",
  aliases: ["environment", "config", "var", "setvar", "getvar", "delvar"],
  category: "developer",
  description: "Read, write, or delete environment variables in the local .env file.",
  usage: ".env [KEY=VALUE | get <key> | set <key> <value>]",
  example: ".env PREFIX=!",
  ownerOnly: true,

  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const projectDir = path.resolve(__dirname, "../..");

    try {
      if (args.length === 0) {
        const snap = envManager.getEnvSnapshot(projectDir);
        const lines = [`⚙️ *Nancy-Bot Live .env (${snap.entries.length} vars)*`, ""];
        snap.entries.forEach((e) => {
          const valDisplay = e.isSecret
            ? (e.value ? "••••••••" : "(empty)")
            : (e.value || "(empty)");
          lines.push(`• \`${e.key}\` = \`${valDisplay}\``);
        });
        return sock.sendMessage(from, { text: lines.join("\n") }, { quoted: raw });
      }

      const joined = args.join(" ").trim();
      if (joined.includes("=")) {
        const idx = joined.indexOf("=");
        const key = joined.slice(0, idx).trim();
        const val = joined.slice(idx + 1).trim();
        const { entry } = envManager.setEnvVar(projectDir, key, val);
        console.log(`[ENV] UPDATED ${entry.key}=${envManager.maskLogValue(entry.key, entry.value)}`);
        const safeVal = entry.isSecret ? "•••••••• (masked)" : entry.value;
        return sock.sendMessage(from, {
          text: `✅ Updated \`${entry.key}\` = \`${safeVal}\``
        }, { quoted: raw });
      }

      const action = args[0].toLowerCase();
      if (action === "get" && args[1]) {
        const key = envManager.normalizeKey(args[1]);
        const snap = envManager.getEnvSnapshot(projectDir);
        const found = snap.entries.find((e) => e.key === key);
        const val = found ? found.value : process.env[key];
        if (val === undefined) {
          return sock.sendMessage(from, { text: `❌ Key \`${key}\` is not defined.` }, { quoted: raw });
        }
        const safeVal = envManager.isSecretKey(key) ? "•••••••• (masked)" : val;
        return sock.sendMessage(from, { text: `🔑 \`${key}\` = \`${safeVal}\`` }, { quoted: raw });
      }

      if (action === "set" && args[1]) {
        const key = args[1];
        const val = args.slice(2).join(" ").trim();
        const { entry } = envManager.setEnvVar(projectDir, key, val);
        console.log(`[ENV] UPDATED ${entry.key}=${envManager.maskLogValue(entry.key, entry.value)}`);
        const safeVal = entry.isSecret ? "•••••••• (masked)" : entry.value;
        return sock.sendMessage(from, { text: `✅ Updated \`${entry.key}\` = \`${safeVal}\`` }, { quoted: raw });
      }

      const key = envManager.normalizeKey(args[0]);
      const snap = envManager.getEnvSnapshot(projectDir);
      const found = snap.entries.find((e) => e.key === key);
      const val = found ? found.value : process.env[key];
      const safeVal = envManager.isSecretKey(key) ? "•••••••• (masked)" : (val || "(empty)");
      return sock.sendMessage(from, { text: `🔑 \`${key}\` = \`${safeVal}\`` }, { quoted: raw });
    } catch (err) {
      return sock.sendMessage(from, { text: `❌ Error editing .env: ${err.message}` }, { quoted: raw });
    }
  }
};
