// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Media Storage Plugins
//  savefile, locallist, mediasend
//  Stores media on the bot server's local disk for retrieval later.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");

const mediaDir = path.join(process.cwd(), "media");

// ── Save File ─────────────────────────────────────────────────────────────
const saveFilePlugin = {
  name: "savefile",
  aliases: ["savemedia", "sv"],
  category: "media",
  description: "Save replied media to local media folder.",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const filename = args.join(" ");
    if (!filename) {
      return sock.sendMessage(from, {
        text: "❌ *Filename Required*\n\n*Usage:* Reply to a media message with `.savefile <name.ext>`\n*Example:* `.savefile cool_video.mp4`"
      }, { quoted: raw });
    }

    const ephem = raw.message?.ephemeralMessage ? raw.message.ephemeralMessage.message : raw.message;
    const quoted = ephem?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (!quoted) {
      return sock.sendMessage(from, { text: "❌ Please reply to an image, video, audio, or document to save it." }, { quoted: raw });
    }

    const mediaType = Object.keys(quoted)[0];
    const supportedTypes = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage"];
    if (!supportedTypes.includes(mediaType)) {
      return sock.sendMessage(from, { text: "❌ The replied message does not contain supported media." }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "📥 *Downloading Media...*" }, { quoted: raw });
    const frames = ["⏳ [■□□□□□□□□□] 10%", "📥 [■■■□□□□□□□] 30%", "📥 [■■■■■■□□□□] 60%", "💾 [■■■■■■■■■□] 90%", "✅ *Saved Successfully!*"];

    const animate = async () => {
      for (let i = 0; i < frames.length - 1; i++) {
        await new Promise(resolve => setTimeout(resolve, 400));
        await sock.sendMessage(from, { text: frames[i], edit: loadingMsg.key });
      }
    };
    animate();

    try {
      await sock.sendMessage(from, { react: { text: "📥", key: raw.key } });

      const typeKey = mediaType.replace("Message", "");
      const stream = await downloadContentFromMessage(quoted[mediaType], typeKey);
      let buffer = Buffer.from([]);
      for await (const chunk of stream) { buffer = Buffer.concat([buffer, chunk]); }

      const filePath = path.join(mediaDir, filename);
      await fs.ensureDir(mediaDir);
      fs.writeFileSync(filePath, buffer);

      const stats = fs.statSync(filePath);
      const size = (stats.size / 1024 / 1024).toFixed(2);

      await sock.sendMessage(from, { text: frames[frames.length - 1], edit: loadingMsg.key });
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, {
        text: `✅ *Media Saved!*\n\n📄 *Name:* ${filename}\n⚖️ *Size:* ${size} MB\n\n_Use .media to retrieve it later._`
      }, { quoted: raw });
    } catch (error) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to download and save the media.", edit: loadingMsg.key });
    }
  }
};

// ── List Local Files ──────────────────────────────────────────────────────
const listMediaPlugin = {
  name: "locallist",
  aliases: ["mediafiles", "listmedia"],
  category: "media",
  description: "List all locally saved media files.",
  async execute(sock, m) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const loadingMsg = await sock.sendMessage(from, { text: "📂 *Reading Media Directory...*" }, { quoted: raw });

    try {
      await fs.ensureDir(mediaDir);
      const files = fs.readdirSync(mediaDir);

      await sock.sendMessage(from, { text: "✅ *Directory Scanned!*", edit: loadingMsg.key });

      if (files.length === 0) {
        return sock.sendMessage(from, {
          text: "📂 *Media Folder Empty*\n\nUse `.savefile` while replying to media to save it here."
        }, { quoted: raw });
      }

      let listText = `*乂 LOCAL MEDIA FILES 乂*\n\n`;
      files.forEach((file, index) => {
        const stats = fs.statSync(path.join(mediaDir, file));
        const size = (stats.size / 1024 / 1024).toFixed(2);
        listText += `*${index + 1}.* 📄 ${file} _(${size} MB)_\n`;
      });
      listText += `\n*Usage:* \`.media <filename>\``;

      await sock.sendMessage(from, { text: listText }, { quoted: raw });
    } catch (error) {
      await sock.sendMessage(from, { text: "❌ Failed to read the media directory.", edit: loadingMsg.key });
    }
  }
};

// ── Send Local File ───────────────────────────────────────────────────────
const sendMediaPlugin = {
  name: "media",
  aliases: ["localfile", "getfile"],
  category: "media",
  description: "Send a saved file from the local media folder.",
  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const filename = args.join(" ");
    if (!filename) {
      return sock.sendMessage(from, {
        text: "❌ *Filename Required*\n\n*Usage:* `.media <filename>`\n*Example:* `.media myvideo.mp4`"
      }, { quoted: raw });
    }

    const filePath = path.join(mediaDir, filename);
    if (!fs.existsSync(filePath)) {
      return sock.sendMessage(from, {
        text: `❌ *File Not Found:* "${filename}"\n\nUse \`.locallist\` to see all available files.`
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "📤 *Preparing File for Upload...*" }, { quoted: raw });
    const frames = ["⏳ [■□□□□□□□□□] 10%", "⏳ [■■■□□□□□□□] 30%", "⏳ [■■■■■■□□□□] 60%", "⏳ [■■■■■■■■■□] 90%", "✅ *Uploading...*"];

    const animate = async () => {
      for (let i = 0; i < frames.length - 1; i++) {
        await new Promise(resolve => setTimeout(resolve, 300));
        await sock.sendMessage(from, { text: frames[i], edit: loadingMsg.key });
      }
    };
    animate();

    try {
      await sock.sendMessage(from, { react: { text: "📤", key: raw.key } });
      const ext = path.extname(filename).toLowerCase();
      const fileBuffer = fs.readFileSync(filePath);

      await sock.sendMessage(from, { text: frames[frames.length - 1], edit: loadingMsg.key });

      if ([".jpg", ".jpeg", ".png", ".webp"].includes(ext)) {
        await sock.sendMessage(from, { image: fileBuffer, caption: `📄 *File:* ${filename}` }, { quoted: raw });
      } else if ([".mp4", ".avi", ".mkv"].includes(ext)) {
        await sock.sendMessage(from, { video: fileBuffer, caption: `📄 *File:* ${filename}` }, { quoted: raw });
      } else if ([".mp3", ".ogg", ".wav", ".m4a"].includes(ext)) {
        await sock.sendMessage(from, { audio: fileBuffer, mimetype: "audio/mp4", ptt: false }, { quoted: raw });
      } else {
        await sock.sendMessage(from, { document: fileBuffer, fileName: filename, mimetype: "application/octet-stream" }, { quoted: raw });
      }

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
    } catch (error) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to send the file. It might be too large or corrupted." }, { quoted: raw });
    }
  }
};

module.exports = [saveFilePlugin, listMediaPlugin, sendMediaPlugin];
