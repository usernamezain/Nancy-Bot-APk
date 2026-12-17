// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — ToPDF
//  Converts an image or text document to a clean PDF file using PDFKit.
// ─────────────────────────────────────────────────────────────────────────────

const PDFDocument = require("pdfkit");
const sharp = require("sharp");
const { downloadMedia } = require("../../../lib/utils");

module.exports = {
  name: "topdf",
  aliases: ["img2pdf", "image2pdf"],
  category: "media",
  description: "Convert an image or reply to a photo into a high-quality PDF document.",
  usage: ".topdf (reply to an image, or send image with caption .topdf)",
  example: ".topdf (with image)",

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
        text: "⚠️ *Usage:* Reply to an image with `.topdf` or send an image with caption `.topdf`."
      }, { quoted: raw });
    }

    await sock.sendMessage(from, { react: { text: "⏳", key: raw.key } });

    try {
      const imgBuffer = await downloadMedia(imageMsg, "image");
      if (!imgBuffer || imgBuffer.length === 0) {
        throw new Error("Could not download image from message.");
      }

      // Convert image to PNG/JPEG format via sharp for reliable PDFKit embedding
      const processed = await sharp(imgBuffer).png().toBuffer();
      const metadata = await sharp(processed).metadata();

      const width = metadata.width || 600;
      const height = metadata.height || 800;

      // Create PDF matching exact image dimensions
      const doc = new PDFDocument({
        size: [width, height],
        margin: 0
      });

      const chunks = [];
      doc.on("data", chunk => chunks.push(chunk));

      const pdfPromise = new Promise((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
      });

      doc.image(processed, 0, 0, { width, height });
      doc.end();

      const pdfBuffer = await pdfPromise;
      const fileName = `Nancy_${Date.now()}.pdf`;

      await sock.sendMessage(from, {
        document: pdfBuffer,
        mimetype: "application/pdf",
        fileName: fileName,
        caption: `📄 *PDF Generated Successfully!*\n• Size: ${(pdfBuffer.length / 1024).toFixed(1)} KB\n— _Powered by ${config.POWERED_BY || "Mughal Dev"}_`
      }, { quoted: raw });

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
    } catch (err) {
      console.error("[topdf] Error:", err.message);
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, {
        text: `❌ *Failed to convert image to PDF:* ${err.message}`
      }, { quoted: raw });
    }
  }
};
