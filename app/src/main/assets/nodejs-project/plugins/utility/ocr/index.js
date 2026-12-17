// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — OCR (Optical Character Recognition)
//  Extract text from images, receipts, documents, or photos.
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const FormData = require("form-data");
const { downloadMedia } = require("../../../lib/utils");

module.exports = {
  name: "ocr",
  aliases: ["imagetotext", "readtext"],
  category: "utility",
  description: "Extract text from an image or photo.",
  usage: ".ocr (reply to an image, or send image with caption .ocr)",
  example: ".ocr (with image)",

  async execute(sock, msg, args, config) {
    const from = msg.chatId || msg.raw?.key?.remoteJid || msg.key?.remoteJid;
    const raw = msg.raw || msg;

    // Check quoted message or current message for an image
    const quotedMsg =
      msg.quoted ||
      msg.raw?.message?.extendedTextMessage?.contextInfo?.quotedMessage;

    const imageMsg =
      quotedMsg?.imageMessage ||
      msg.raw?.message?.imageMessage ||
      quotedMsg?.viewOnceMessageV2?.message?.imageMessage ||
      msg.raw?.message?.viewOnceMessageV2?.message?.imageMessage;

    if (!imageMsg) {
      return sock.sendMessage(from, {
        text: "⚠️ *Usage:* Reply to an image or photo with `.ocr` to extract its text."
      }, { quoted: raw });
    }

    await sock.sendMessage(from, { react: { text: "⏳", key: raw.key } });

    try {
      const imgBuffer = await downloadMedia(imageMsg, "image");
      if (!imgBuffer || imgBuffer.length === 0) {
        throw new Error("Could not download image from WhatsApp.");
      }

      const form = new FormData();
      form.append("apikey", config.OCR_API_KEY || "K88725835688957");
      form.append("file", imgBuffer, {
        filename: "image.png",
        contentType: "image/png"
      });
      form.append("language", args[0]?.toLowerCase() || "eng");
      form.append("scale", "true");
      form.append("isTable", "true");

      const response = await axios.post("https://api.ocr.space/parse/image", form, {
        headers: form.getHeaders(),
        timeout: 30000
      });

      const parsedResults = response.data?.ParsedResults;
      const extractedText = parsedResults?.[0]?.ParsedText?.trim();

      if (!extractedText) {
        await sock.sendMessage(from, { react: { text: "❓", key: raw.key } });
        return sock.sendMessage(from, {
          text: "🔍 *OCR Result:* No readable text was detected in this image."
        }, { quoted: raw });
      }

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, {
        text: [
          "📄 *EXTRACTED TEXT (OCR)*",
          "",
          extractedText,
          "",
          `— _Powered by ${config.POWERED_BY || "Mughal Dev"}_`
        ].join("\n")
      }, { quoted: raw });

    } catch (err) {
      console.error("[ocr] Error:", err.message);
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, {
        text: `❌ *OCR extraction failed:* ${err.message}`
      }, { quoted: raw });
    }
  }
};
