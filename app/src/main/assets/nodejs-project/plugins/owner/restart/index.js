// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Process Restart
//  Terminates process to let PM2 or docker system managers auto-restart.
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  name: "restart",
  aliases: ["reboot"],
  category: "owner",
  description: "Restarts the bot process (requires PM2 process manager).",
  usage: ".restart",
  example: ".restart",

  ownerOnly: true, // Only owner JID can trigger
  groupOnly: false,
  privateOnly: false,

  async execute(sock, msg, args, config, db, settings) {
    const { chatId, raw } = msg;

    await sock.sendMessage(chatId, { react: { text: "♻️", key: raw.key } });

    await sock.sendMessage(chatId, {
      text: `♻️ *Nancy Bot is restarting...*\nSession connections will reconnect in a few seconds.\n\n— _Powered by Mughal Dev_`
    }, { quoted: raw });

    console.log(`[PROCESS] Restart command received from owner. Terminating process for restart...`);
    
    // Allow time for message write callback before exit
    setTimeout(() => {
      process.exit(0);
    }, 1500);
  }
};
