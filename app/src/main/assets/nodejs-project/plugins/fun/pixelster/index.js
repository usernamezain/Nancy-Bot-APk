// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — PixelSter AI Generation Suite
//  Text-to-Image (Flux Dev), Image-to-Image (Flux Kontext), and Image-to-Video.
//  Powered by PixelSter free REST API.
//  Commands: .tti, .pti, .ptv
// ─────────────────────────────────────────────────────────────────────────────

const { fetchBuffer } = require("../../../lib/utils");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const makki = require("../../../lib/makki");

// ── Text-to-Image Plugin (.tti) ──────────────────────────────────────────────
const ttiPlugin = {
  name: "tti",
  aliases: ["generate", "paint", "fluxdev", "draw"],
  category: "fun",
  description: "Generate high-quality AI images from a text description (Flux Dev).",
  usage: ".tti <prompt> [--ratio <ratio>]",
  example: ".tti a cyberpunk city at night --ratio 16:9",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Parse ratio option
    let ratio = "1:1";
    const ratioIdx = args.findIndex(arg => arg === "--ratio" || arg === "-r");
    if (ratioIdx !== -1 && args[ratioIdx + 1]) {
      ratio = args[ratioIdx + 1].trim();
      args.splice(ratioIdx, 2);
    }

    const prompt = args.join(" ").trim();
    if (!prompt) {
      const helpText =
        `🎨 *PixelSter Text-to-Image AI (.tti)*\n\n` +
        `Describe anything in text and Flux Dev will generate a high-quality image in seconds!\n\n` +
        `*Usage:* \`.tti <prompt> [--ratio <ratio>]\`\n` +
        `*Example:* \`.tti a cute small cat on a velvet cushion --ratio 16:9\`\n\n` +
        `*Supported Aspect Ratios:*\n` +
        `\`1:1\` (Square), \`16:9\` (Landscape), \`9:16\` (Portrait/TikTok), \`4:3\`, \`3:4\`, \`2:1\`, \`1:2\`, \`3:2\`, \`2:3\`, \`4:5\`, \`5:4\`\n\n` +
        `— _Nancy Bot Platform | Powered by Mughal Dev_`;
      return sock.sendMessage(from, { text: helpText }, { quoted: raw });
    }

    // Supported ratios validation
    const validRatios = ["1:1", "16:9", "9:16", "4:3", "3:4", "2:1", "1:2", "3:2", "2:3", "4:5", "5:4"];
    if (!validRatios.includes(ratio)) {
      ratio = "1:1"; // Fallback to square
    }

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: `🎨 *Generating image using Flux Dev: "${prompt}"...*` }, { quoted: raw });

    try {
      const payload = { prompt, ratio };
      const res = await makki.makeRequest("/tti", "POST", payload);

      if (!res || !res.success || !res.imageUrl) {
        throw new Error(res?.error || "Invalid response format returned from API.");
      }

      await react("🎨");
      await sock.sendMessage(from, { text: `📥 *Downloading generated image buffer...*`, edit: loading.key });

      const imageBuffer = await fetchBuffer(res.imageUrl, { timeout: 35000 });
      if (!imageBuffer || imageBuffer.length < 1000) {
        throw new Error("Downloaded image buffer is empty or corrupted.");
      }

      const captionText =
        `🎨 *AI Generated Image (Flux Dev)*\n\n` +
        `• *Prompt:* _${prompt}_\n` +
        `• *Ratio:* ${ratio}\n\n` +
        `— _Nancy Bot | PixelSter AI_`;

      await react("✅");
      await sock.sendMessage(from, {
        image: imageBuffer,
        caption: captionText
      }, { quoted: raw });

      await sock.sendMessage(from, { delete: loading.key }).catch(() => {});

    } catch (err) {
      console.error("[tti] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Image generation failed: ${err.message}`, edit: loading.key });
    }
  }
};

// ── Image-to-Image Plugin (.pti) ──────────────────────────────────────────────
const ptiPlugin = {
  name: "pti",
  aliases: ["img2img", "transform"],
  category: "fun",
  description: "Transform an uploaded photo with a text prompt (Flux Kontext Dev).",
  usage: "Reply to a photo with .pti <prompt> [--ratio <ratio>]",
  example: "Reply to photo with .pti make it anime style --ratio 1:1",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Extract target message content (either quoted or current message)
    const ephem = raw.message?.ephemeralMessage
      ? raw.message.ephemeralMessage.message
      : raw.message;

    const contextInfo =
      ephem?.extendedTextMessage?.contextInfo ||
      ephem?.imageMessage?.contextInfo ||
      ephem?.videoMessage?.contextInfo;

    const quotedMsg = contextInfo?.quotedMessage;
    const activeMsg = quotedMsg || ephem;

    const targetMsg =
      activeMsg?.viewOnceMessageV2?.message ||
      activeMsg?.viewOnceMessage?.message ||
      activeMsg;

    const hasImage = targetMsg?.imageMessage;
    if (!hasImage) {
      const helpText =
        `🖼️ *PixelSter Image-to-Image AI (.pti)*\n\n` +
        `Upload/send a photo (or reply to one) and describe how to transform it using Flux Kontext Dev!\n\n` +
        `*Usage:* Reply to a photo with \`.pti <prompt> [--ratio <ratio>]\`\n` +
        `*Example:* Reply to a photo with \`.pti transform into watercolor sketch --ratio 4:5\`\n\n` +
        `*Supported Aspect Ratios:*\n` +
        `\`1:1\`, \`16:9\`, \`9:16\`, \`4:3\`, \`3:4\`, \`2:1\`, \`1:2\`, \`3:2\`, \`2:3\`, \`4:5\`, \`5:4\`\n\n` +
        `— _Nancy Bot Platform | Powered by Mughal Dev_`;
      return sock.sendMessage(from, { text: helpText }, { quoted: raw });
    }

    // Parse ratio option
    let ratio = "1:1";
    const ratioIdx = args.findIndex(arg => arg === "--ratio" || arg === "-r");
    if (ratioIdx !== -1 && args[ratioIdx + 1]) {
      ratio = args[ratioIdx + 1].trim();
      args.splice(ratioIdx, 2);
    }

    const prompt = args.join(" ").trim();
    if (!prompt) {
      return sock.sendMessage(from, { text: "⚠️ Please specify a transformation prompt.\nExample: Reply to photo with \`.pti make it cyberpunk style\`" }, { quoted: raw });
    }

    const validRatios = ["1:1", "16:9", "9:16", "4:3", "3:4", "2:1", "1:2", "3:2", "2:3", "4:5", "5:4"];
    if (!validRatios.includes(ratio)) {
      ratio = "1:1";
    }

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: "🖼️ *Downloading source photo and preparing base64 payload...*" }, { quoted: raw });

    try {
      // Download the image content
      const mediaContent = targetMsg.imageMessage;
      const stream = await downloadContentFromMessage(mediaContent, "image");
      let buffer = Buffer.from([]);
      for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
      }

      if (!buffer || buffer.length === 0) {
        throw new Error("Failed to download source image screenshot.");
      }

      await sock.sendMessage(from, { text: `🎨 *Transforming image via Flux Kontext Dev: "${prompt}"...*`, edit: loading.key });

      const rawBase64 = buffer.toString("base64");
      const payload = {
        prompt,
        ratio,
        imageBase64: rawBase64
      };

      const res = await makki.makeRequest("/pti", "POST", payload);
      if (!res || !res.success || !res.imageUrl) {
        throw new Error(res?.error || "Invalid response format returned from API.");
      }

      await sock.sendMessage(from, { text: `📥 *Downloading transformed image buffer...*`, edit: loading.key });

      const transformedBuffer = await fetchBuffer(res.imageUrl, { timeout: 35000 });
      if (!transformedBuffer || transformedBuffer.length < 1000) {
        throw new Error("Downloaded image buffer is empty or corrupted.");
      }

      const captionText =
        `🖼️ *AI Transformed Image (Flux Kontext Dev)*\n\n` +
        `• *Prompt:* _${prompt}_\n` +
        `• *Ratio:* ${ratio}\n\n` +
        `— _Nancy Bot | PixelSter AI_`;

      await react("✅");
      await sock.sendMessage(from, {
        image: transformedBuffer,
        caption: captionText
      }, { quoted: raw });

      await sock.sendMessage(from, { delete: loading.key }).catch(() => {});

    } catch (err) {
      console.error("[pti] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Image transformation failed: ${err.message}`, edit: loading.key });
    }
  }
};

// ── Image-to-Video Plugin (.ptv) ──────────────────────────────────────────────
const ptvPlugin = {
  name: "ptv",
  aliases: ["animate", "img2vid", "motion"],
  category: "fun",
  description: "Animate a still photo into a looping video (AI Motion Synthesis).",
  usage: "Reply to a photo with .ptv <prompt> [--duration <secs>] [--ratio <ratio>]",
  example: "Reply to photo with .ptv make the character wave naturally --duration 10",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Extract target message content (either quoted or current message)
    const ephem = raw.message?.ephemeralMessage
      ? raw.message.ephemeralMessage.message
      : raw.message;

    const contextInfo =
      ephem?.extendedTextMessage?.contextInfo ||
      ephem?.imageMessage?.contextInfo ||
      ephem?.videoMessage?.contextInfo;

    const quotedMsg = contextInfo?.quotedMessage;
    const activeMsg = quotedMsg || ephem;

    const targetMsg =
      activeMsg?.viewOnceMessageV2?.message ||
      activeMsg?.viewOnceMessage?.message ||
      activeMsg;

    const hasImage = targetMsg?.imageMessage;
    if (!hasImage) {
      const helpText =
        `🎬 *PixelSter Image-to-Video AI (.ptv)*\n\n` +
        `Upload/send a photo (or reply to one) and bring it to life as an animated video clip!\n\n` +
        `*Usage:* Reply to a photo with \`.ptv <prompt> [--duration <secs>] [--ratio <ratio>]\`\n` +
        `*Example:* Reply to a photo with \`.ptv make character walk naturally --duration 10 --ratio 16:9\`\n\n` +
        `*Supported Aspect Ratios:*\n` +
        `\`auto\` (matches source), \`9:16\` (TikTok/Shorts), \`16:9\` (Landscape)\n\n` +
        `— _Nancy Bot Platform | Powered by Mughal Dev_`;
      return sock.sendMessage(from, { text: helpText }, { quoted: raw });
    }

    // Parse ratio option
    let ratio = "auto";
    const ratioIdx = args.findIndex(arg => arg === "--ratio" || arg === "-r");
    if (ratioIdx !== -1 && args[ratioIdx + 1]) {
      ratio = args[ratioIdx + 1].trim();
      args.splice(ratioIdx, 2);
    }

    // Parse duration option
    let duration = 10;
    const durIdx = args.findIndex(arg => arg === "--duration" || arg === "-d");
    if (durIdx !== -1 && args[durIdx + 1]) {
      const parsedDur = parseInt(args[durIdx + 1], 10);
      if (!isNaN(parsedDur)) duration = parsedDur;
      args.splice(durIdx, 2);
    }

    const prompt = args.join(" ").trim();
    if (!prompt) {
      return sock.sendMessage(from, { text: "⚠️ Please specify animation motion details.\nExample: Reply to photo with \`.ptv animate waves crash on shore\`" }, { quoted: raw });
    }

    // Supported ratios validation for video
    const validRatios = ["auto", "9:16", "16:9"];
    if (!validRatios.includes(ratio)) {
      ratio = "auto";
    }

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: "🎬 *Downloading source photo and preparing base64 payload...*" }, { quoted: raw });

    try {
      // Download the image content
      const mediaContent = targetMsg.imageMessage;
      const stream = await downloadContentFromMessage(mediaContent, "image");
      let buffer = Buffer.from([]);
      for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
      }

      if (!buffer || buffer.length === 0) {
        throw new Error("Failed to download source image screenshot.");
      }

      await sock.sendMessage(from, { text: `🎬 *Animating image via AI Motion Synthesis: "${prompt}"...*`, edit: loading.key });

      const rawBase64 = buffer.toString("base64");
      const payload = {
        prompt,
        ratio,
        duration,
        imageBase64: rawBase64
      };

      const res = await makki.makeRequest("/ptv", "POST", payload);
      if (!res || !res.success || !res.videoUrl) {
        throw new Error(res?.error || "Invalid response format returned from API.");
      }

      await sock.sendMessage(from, { text: `📥 *Downloading animated video buffer...*`, edit: loading.key });

      const videoBuffer = await fetchBuffer(res.videoUrl, { timeout: 45000 });
      if (!videoBuffer || videoBuffer.length < 1000) {
        throw new Error("Downloaded video buffer is empty or corrupted.");
      }

      const captionText =
        `🎬 *AI Generated Video (Motion Synthesis)*\n\n` +
        `• *Prompt:* _${prompt}_\n` +
        `• *Duration:* ${duration} seconds\n` +
        `• *Ratio:* ${ratio}\n\n` +
        `— _Nancy Bot | PixelSter AI_`;

      await react("✅");
      await sock.sendMessage(from, {
        video: videoBuffer,
        caption: captionText
      }, { quoted: raw });

      await sock.sendMessage(from, { delete: loading.key }).catch(() => {});

    } catch (err) {
      console.error("[ptv] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Video animation failed: ${err.message}`, edit: loading.key });
    }
  }
};

// ── AI Menu Plugin (.pixelster) ─────────────────────────────────────────────
const aiMenuPlugin = {
  name: "pixelster",
  aliases: ["aimenu", "aigenerate", "pixelmenu"],
  category: "fun",
  description: "Display the PixelSter AI Generation Suite menu.",
  usage: ".pixelster",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const menuText =
      `*乂 PIXELSTER AI GENERATION SUITE 乂*\n` +
      `_Powered by PixelSter Free REST API_\n\n` +
      `🎨 *1. Text-to-Image (.tti)*\n` +
      `  › *Command:* \`.tti <prompt> [--ratio <ratio>]\`\n` +
      `  › *Desc:* Generate high-quality images from text via Flux Dev.\n` +
      `  › *Ratios:* \`1:1\`, \`16:9\`, \`9:16\`, \`4:3\`, \`3:4\`, \`2:1\`, \`1:2\`, \`3:2\`, \`2:3\`, \`4:5\`, \`5:4\`\n\n` +
      `🖼️ *2. Image-to-Image (.pti)*\n` +
      `  › *Command:* Reply to image with \`.pti <prompt> [--ratio <ratio>]\`\n` +
      `  › *Desc:* Transform/remix an existing image via Flux Kontext.\n` +
      `  › *Ratios:* Same as TTI.\n\n` +
      `🎬 *3. Image-to-Video (.ptv)*\n` +
      `  › *Command:* Reply to image with \`.ptv <prompt> [--duration <secs>] [--ratio <ratio>]\`\n` +
      `  › *Desc:* Animate a still photo into a looping video clip.\n` +
      `  › *Ratios:* \`auto\` (default), \`9:16\`, \`16:9\`\n` +
      `  › *Duration:* Up to 10 seconds.\n\n` +
      `💡 *Example:* \`.tti a cyberpunk neon cat --ratio 16:9\`\n\n` +
      `— _Nancy Bot Platform | Powered by Mughal Dev_`;

    await sock.sendMessage(from, { react: { text: "🎨", key: raw.key } }).catch(() => {});
    await sock.sendMessage(from, { text: menuText }, { quoted: raw });
  }
};

module.exports = [ttiPlugin, ptiPlugin, ptvPlugin, aiMenuPlugin];

