// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Info (.info)
//  Shows detailed information about the bot creator, ecosystems, and apps.
//  Commands: .info, .developer, .about
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  name: "info",
  aliases: ["developer", "about"],
  category: "utility",
  description: "Displays bot developer profile, github, and ecosystem projects.",
  usage: ".info",
  example: ".info",

  async execute(sock, msg, args, config) {
    const { chatId } = msg;

    await sock.sendMessage(chatId, { react: { text: "✨", key: msg.raw.key } }).catch(() => {});

    const text = 
      `✨ *ᴡʜᴀᴛsᴀᴘᴘ ᴍᴅ ʙᴏᴛ sᴛᴀᴛᴜs* ✨\n\n` +
      `👤 *Created By:* Zain Ali Mughal\n` +
      `🚀 *Role:* Full Stack & Creative Web Developer | AI Engineer\n` +
      `   _Building immersive WebGL experiences and robust backend_\n` +
      `   _architectures to power the next generation of web applications._\n\n` +
      `💻 *GitHub:* https://github.com/usernamezain\n` +
      `🔗 *LinkedIn:* https://www.linkedin.com/in/zainali-mughal/\n\n` +
      `📦 *My Ecosystem:*\n` +
      `🛠️ *e-git-zain (npm)*\n` +
      `   _An automated Git workflow CLI designed to streamline local repository management._\n` +
      `   _Speeds up daily developer workflows with instant, structured commit and push logic._\n\n` +
      `⚡ *Zest App:* (https://zest-soon.vercel.app/)\n` +
      `   _Supercharge your keyboard and completely eliminate system context switching._\n\n` +
      `📢 *Official Channel:*\n` +
      `👉 https://whatsapp.com/channel/0029VbBUVv35fM5eAnXw3w2D\n\n` +
      `✨ *Join for more exclusive drops!*`;

    await sock.sendMessage(chatId, { text }, { quoted: msg.raw });
  }
};
