const axios = require("axios");

module.exports = {
  name: "dailymotion",
  aliases: ["dm", "dmdl"],
  category: "downloader",
  description: "Download videos from Dailymotion.",
  usage: ".dailymotion <dailymotion_url>",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url) {
      return sock.sendMessage(from, { text: "❌ Please provide a Dailymotion URL." }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "🎬 *Fetching Dailymotion Video...*" }, { quoted: raw });
    
    try {
      const apikey = config.GIFTED_API_KEY || "gifted";
      const apiBase = config.GIFTED_API_BASE || "https://api.gifted.co.ke";
      const apiUrl = `${apiBase}/api/download/dailymotion?apikey=${apikey}&url=${encodeURIComponent(url)}`;
      
      const { data } = await axios.get(apiUrl, { timeout: 15000 });
      
      if (data.status !== 200 || !data.result) throw new Error("API responded with an error or invalid payload.");

      const result = data.result;
      if (!result.formats || result.formats.length === 0) {
        throw new Error("No downloadable video formats returned.");
      }

      // Sort formats to get the highest quality stream
      const bestFormat = result.formats.sort((a, b) => {
        const qA = parseInt(a.quality.split("-")[1]) || 0;
        const qB = parseInt(b.quality.split("-")[1]) || 0;
        return qB - qA;
      })[0];
      
      const caption = `✅ *Dailymotion Downloaded*\n\n📌 *Title:* ${result.title}\n🕒 *Duration:* ${result.duration}\n📊 *Quality:* ${bestFormat.quality}\n\n_Downloaded via ${config.BOT_NAME}_`;

      await react("🎬");
      await sock.sendMessage(from, { text: "✅ *Video Found!* Sending stream...", edit: loadingMsg.key });

      await sock.sendMessage(from, {
        video: { url: bestFormat.url },
        caption: caption
      }, { quoted: raw });

      await react("✅");
      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});

    } catch (e) {
      console.error("Dailymotion error:", e.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ *Download Failed:* ${e.message || "Could not fetch video."}`, edit: loadingMsg.key }, { quoted: raw });
    }
  }
};
