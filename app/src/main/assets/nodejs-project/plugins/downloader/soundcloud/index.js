// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — SoundCloud Downloader
//  Uses the local btch-downloader package and fetchBuffer to extract SoundCloud audio.
// ─────────────────────────────────────────────────────────────────────────────

const btch = require("btch-downloader");
const { fetchBuffer } = require("../../../lib/utils");

module.exports = {
  name: "soundcloud",
  aliases: ["scdl", "scdown"],
  category: "downloader",
  description: "Download audio tracks from SoundCloud.",
  usage: ".soundcloud <url>",
  example: ".soundcloud https://soundcloud.com/artist/track",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const url = args[0];

    if (!url) {
      return sock.sendMessage(from, { text: "❌ Please provide a SoundCloud URL.\n\n*Usage:* `.soundcloud <url>`" }, { quoted: raw });
    }

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, { text: "🟠 *Fetching SoundCloud audio...*" }, { quoted: raw });

    try {
      const scResult = await btch.soundcloud(url);
      if (!scResult || !scResult.status || !scResult.result) {
        throw new Error("No media results found for this track.");
      }

      const track = scResult.result;
      const downloadUrl = track.downloadMp3 || track.audio || track.url;
      const title = track.title || "SoundCloud Track";
      const thumbnail = track.thumbnail || "";

      if (!downloadUrl) {
        throw new Error("No download link returned.");
      }

      await sock.sendMessage(from, { text: `✅ *Track Found!* Downloading MP3: ${title}`, edit: loadingMsg.key });
      await react("🎵");

      const audioBuffer = await fetchBuffer(downloadUrl);

      await sock.sendMessage(from, {
        audio: audioBuffer,
        mimetype: "audio/mpeg",
        fileName: `${title}.mp3`,
        contextInfo: {
          externalAdReply: {
            title: title,
            body: "SoundCloud Audio",
            thumbnailUrl: thumbnail,
            sourceUrl: url,
            mediaType: 1,
            showAdAttribution: true
          }
        }
      }, { quoted: raw });

      await react("✅");

    } catch (e) {
      console.error("SoundCloud Downloader Error:", e.message);
      await react("❌");
      await sock.sendMessage(from, { text: "❌ Failed to download SoundCloud audio. Ensure the link is valid and public." }, { quoted: raw });
    }
  }
};
