// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Video-to-GIF Converter (.togif)
//  Converts a replied video into a muted, looping WhatsApp GIF/MP4.
//  Powered by fluent-ffmpeg.
//  Commands: .togif, .gif, .tovideo
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const crypto = require("crypto");
const ffmpeg = require("fluent-ffmpeg");
const ffmpegPath = require("ffmpeg-static");
const { getCoreMessage, downloadMedia } = require("../../lib/utils");

ffmpeg.setFfmpegPath(ffmpegPath);

module.exports = {
  name: "togif",
  aliases: ["gif", "tovideo"],
  category: "media",
  description: "Convert a replied video into a muted, looping GIF/MP4.",
  usage: ".togif",
  example: ".togif",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // 1. Resolve media source (check self first, then quoted)
    let coreMsg = getCoreMessage(raw.message);
    let target = null;

    if (coreMsg && coreMsg.type === "videoMessage") {
      target = coreMsg;
    } else if (m.quoted?.message) {
      const coreQuoted = getCoreMessage(m.quoted.message);
      if (coreQuoted && coreQuoted.type === "videoMessage") {
        target = coreQuoted;
      }
    }

    if (!target) {
      return sock.sendMessage(from, {
        text: `⚠️ *Video Required*\n\nPlease reply to a video message with \`${config.PREFIX}togif\` to convert it.`
      }, { quoted: raw });
    }

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: "🎬 *Converting video to GIF playback...*" }, { quoted: raw });

    const tempDir = path.join(process.cwd(), "temp");
    await fs.ensureDir(tempDir);

    const uuid = crypto.randomUUID();
    const inputPath = path.join(tempDir, `input_${uuid}.mp4`);
    const outputPath = path.join(tempDir, `output_${uuid}.mp4`);

    try {
      // 2. Download original video
      const buffer = await downloadMedia(target.content, "video");
      await fs.writeFile(inputPath, buffer);

      // 3. Process video using fluent-ffmpeg
      await new Promise((resolve, reject) => {
        ffmpeg(inputPath)
          .duration(10) // Limit to 10 seconds max
          .outputOptions([
            "-pix_fmt yuv420p",
            "-c:v libx264",
            "-an", // Mute audio completely
            "-movflags +faststart",
            "-filter:v crop=floor(iw/2)*2:floor(ih/2)*2" // Prevents x264 odd dimension errors
          ])
          .toFormat("mp4")
          .save(outputPath)
          .on("end", resolve)
          .on("error", reject);
      });

      const gifBuffer = await fs.readFile(outputPath);

      await react("✅");
      await sock.sendMessage(from, {
        video: gifBuffer,
        gifPlayback: true,
        caption: "🎬 *Converted to GIF Playback*"
      }, { quoted: raw });

      await sock.sendMessage(from, { delete: loading.key }).catch(() => {});

    } catch (err) {
      console.error("[togif plugin] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Failed to convert video to GIF: ${err.message}`, edit: loading.key });
    } finally {
      // Clean up files
      await fs.remove(inputPath).catch(() => {});
      await fs.remove(outputPath).catch(() => {});
    }
  }
};
