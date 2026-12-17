const { getVars, setVar, delVar } = require("../../../lib/vars");

module.exports = [
  {
    name: "setvar",
    aliases: ["set", "addvar"],
    category: "owner",
    description: "Set or update an environment/bot variable.",
    usage: ".setvar KEY=VALUE",
    ownerOnly: true,
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const input = args.join(" ");

      if (!input.includes("=")) {
        return sock.sendMessage(from, { text: "❌ Invalid format. Use: `.setvar KEY=VALUE`" }, { quoted: raw });
      }

      const [key, ...valueArr] = input.split("=");
      const value = valueArr.join("=");

      try {
        await setVar(key.trim(), value.trim());
        await sock.sendMessage(from, { text: `✅ *Variable Set:*\n\n🔑 *Key:* ${key.toUpperCase()}\n📝 *Value:* ${value}` }, { quoted: raw });
      } catch (e) {
        await sock.sendMessage(from, { text: "❌ Failed to set variable." }, { quoted: raw });
      }
    }
  },
  {
    name: "getvar",
    aliases: ["get"],
    category: "owner",
    description: "Get the value of a specific variable.",
    usage: ".getvar KEY",
    ownerOnly: true,
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const key = args[0]?.toUpperCase();

      if (!key) return sock.sendMessage(from, { text: "❌ Please provide a key." }, { quoted: raw });

      const vars = await getVars();
      const value = vars[key];

      if (!value) {
        return sock.sendMessage(from, { text: `❌ Variable *${key}* not found.` }, { quoted: raw });
      }

      await sock.sendMessage(from, { text: `📊 *Variable Found:*\n\n🔑 *Key:* ${key}\n📝 *Value:* ${value}` }, { quoted: raw });
    }
  },
  {
    name: "delvar",
    aliases: ["removevar", "deletevar"],
    category: "owner",
    description: "Delete an environment/bot variable.",
    usage: ".delvar KEY",
    ownerOnly: true,
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const key = args[0]?.toUpperCase();

      if (!key) return sock.sendMessage(from, { text: "❌ Please provide a key." }, { quoted: raw });

      try {
        await delVar(key);
        await sock.sendMessage(from, { text: `✅ Variable *${key}* deleted successfully from DB and .env.` }, { quoted: raw });
      } catch (e) {
        await sock.sendMessage(from, { text: "❌ Failed to delete variable." }, { quoted: raw });
      }
    }
  },
  {
    name: "listvar",
    aliases: ["allvars", "vars"],
    category: "owner",
    description: "List all active bot variables.",
    usage: ".listvar",
    ownerOnly: true,
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const vars = await getVars();
      let text = `*乂 BOT VARIABLES 乂*\n\n`;
      
      Object.keys(vars).forEach(key => {
        const val = vars[key] || "";
        const displayVal = val.length > 15 ? val.substring(0, 7) + "********" : val;
        text += `• *${key}:* ${displayVal}\n`;
      });

      await sock.sendMessage(from, { text: text.trim() }, { quoted: raw });
    }
  }
];
