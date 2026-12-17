// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Sticker Tools (.sticker, .circle, .crop)
//  Converts images, videos, and stickers into custom WhatsApp stickers.
//  Powered by wa-sticker-formatter.
//  Commands: .sticker, .circle, .crop, .s
// ─────────────────────────────────────────────────────────────────────────────

const { getCoreMessage, downloadMedia } = require("../../lib/utils");
const { Sticker, StickerTypes } = require("wa-sticker-formatter");

module.exports = {
  name: "sticker",
  aliases: ["s", "stiker", "circle", "crop"],
  category: "media",
  description: "Convert images/videos/stickers to high-quality stickers. Usage: Reply to media with .sticker [packName | authorName]",
  usage: ".sticker [pack | author] or .circle or .crop",
  example: ".sticker Nancy Pack | Mughal Dev",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // 1. Resolve media source (check self first, then quoted)
    let coreMsg = getCoreMessage(raw.message);
    let target = null;

    if (coreMsg && ["imageMessage", "videoMessage", "stickerMessage"].includes(coreMsg.type)) {
      target = coreMsg;
    } else if (m.quoted?.message) {
      const coreQuoted = getCoreMessage(m.quoted.message);
      if (coreQuoted && ["imageMessage", "videoMessage", "stickerMessage"].includes(coreQuoted.type)) {
        target = coreQuoted;
      }
    }

    if (!target) {
      return sock.sendMessage(from, {
        text: `⚠️ *Media Required*\n\nReply to an image, video, or sticker with:\n` +
              `• \`${config.PREFIX}sticker\` — Create a full sticker\n` +
              `• \`${config.PREFIX}circle\` — Create a circular sticker\n` +
              `• \`${config.PREFIX}crop\` — Create a cropped square sticker`
      }, { quoted: raw });
    }

    // 2. Parse command trigger and determine style
    const cmd = m.body.slice(config.PREFIX.length).trim().split(/ +/)[0].toLowerCase();
    let stickerType = StickerTypes.FULL;

    if (cmd === "circle" || args.includes("--circle") || args.includes("-circle")) {
      stickerType = StickerTypes.CIRCLE;
    } else if (cmd === "crop" || args.includes("--crop") || args.includes("-crop")) {
      stickerType = StickerTypes.CROPPED;
    } else if (args.includes("--rounded") || args.includes("-rounded")) {
      stickerType = StickerTypes.ROUNDED;
    }

    // Remove style flags from arguments
    const filteredArgs = args.filter(a => !a.startsWith("-"));

    // 3. Parse pack name & author metadata
    let packName = "Nancy Bot Stickers";
    let authorName = "Nancy Bot";
    if (filteredArgs.length > 0) {
      const fullArgs = filteredArgs.join(" ");
      if (fullArgs.includes("|")) {
        const parts = fullArgs.split("|");
        packName = parts[0].trim() || packName;
        authorName = parts[1].trim() || authorName;
      } else {
        packName = fullArgs.trim();
      }
    }

    // If it's a video, check if it might be too large/long
    if (target.type === "videoMessage") {
      const duration = target.content.seconds;
      if (duration && duration > 10) {
        return sock.sendMessage(from, { text: "⚠️ Video is too long. Please reply to a video that is shorter than 10 seconds to make an animated sticker." }, { quoted: raw });
      }
    }

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: "🎨 *Creating sticker, please wait...*" }, { quoted: raw });

    try {
      const typeKey = target.type.replace("Message", "");
      const buffer = await downloadMedia(target.content, typeKey);

      const sticker = new Sticker(buffer, {
        pack: packName,
        author: authorName,
        type: stickerType,
        categories: ["🤩", "🎉"],
        quality: 60
      });

      const stickerBuffer = await sticker.toBuffer();

      await react("✅");
      await sock.sendMessage(from, { sticker: stickerBuffer }, { quoted: raw });
      await sock.sendMessage(from, { delete: loading.key }).catch(() => {});

    } catch (err) {
      console.error("[sticker plugin] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Failed to create sticker: ${err.message}`, edit: loading.key });
    }
  }
};
