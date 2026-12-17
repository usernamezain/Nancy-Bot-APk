// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Remote Shell Executor (.sh)
//  Allows the owner to execute shell commands directly on the server host.
//  Owner only.
//  Commands: .sh, .exec, .shell
// ─────────────────────────────────────────────────────────────────────────────

const { exec } = require("child_process");

module.exports = {
  name: "sh",
  aliases: ["exec", "shell"],
  category: "developer",
  description: "Execute shell commands directly on the host server.",
  usage: ".sh <command>",
  example: ".sh pm2 status",
  ownerOnly: true,

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const command = args.join(" ").trim();
    if (!command) {
      return sock.sendMessage(from, { text: "⚠️ Please specify a command to execute.\nExample: `.sh pm2 status`" }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: `💻 *Executing shell command:*\n\`\`\`bash\n$ ${command}\n\`\`\`` }, { quoted: raw });

    exec(command, { timeout: 45000 }, async (err, stdout, stderr) => {
      if (err) {
        await react("❌");
        const errText =
          `❌ *Command Execution Error:*\n\n` +
          `\`\`\`\n${err.message}\n\`\`\`\n` +
          (stderr ? `*Stderr:*\n\`\`\`\n${stderr}\n\`\`\`` : "");
        return sock.sendMessage(from, { text: errText, edit: loading.key });
      }

      await react("✅");

      const output = stdout || stderr || "(No output returned)";
      const truncatedOutput = output.length > 4000 ? output.slice(0, 4000) + "\n... (truncated for length)" : output;

      const responseText =
        `💻 *Console Output:*\n` +
        `\`\`\`\n${truncatedOutput}\n\`\`\``;

      await sock.sendMessage(from, { text: responseText, edit: loading.key });
    });
  }
};
