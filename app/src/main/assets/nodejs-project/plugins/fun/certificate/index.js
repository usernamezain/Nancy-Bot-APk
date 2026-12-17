// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Certificate Generator Plugin (.certificate)
//  Generate professional certificates instantly. Powered by CertSter API.
//  Commands: .certificate, .cert, .makecert, .generatecert
//  Usage:
//    .cert Name | Date | Signature | Details | TemplateID | [Format]
// ─────────────────────────────────────────────────────────────────────────────

const makki = require("../../../lib/makki");

const TEMPLATES = {
  1: "🎓 Modern",
  2: "🌑 Dark Background",
  3: "🌿 Green",
  4: "📋 Classic",
  5: "🔴 Red and Yellow",
  6: "✨ Golden Elegant",
  7: "🔵 Blue Simple",
  8: "🏆 Golden and Green"
};

module.exports = {
  name: "certificate",
  aliases: ["cert", "makecert", "generatecert"],
  category: "fun",
  description: "Generate professional certificates instantly (PDF/JPG/PNG).",
  usage: ".cert Name | Date | Signature | Details | TemplateID | [Format]",
  example: ".cert John Doe | 01/01/2026 | CEO Jane Smith | For outstanding leadership in AI research. | 6 | png",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // ── Helper: Parse args using pipe '|' delimiter ──
    const rawText = args.join(" ");
    const parts = rawText.split("|").map(p => p.trim());

    // ── Show Help: If no args or categories list requested ──
    if (args.length === 0 || parts[0].toLowerCase() === "templates" || parts[0].toLowerCase() === "help") {
      let templatesList = "";
      Object.entries(TEMPLATES).forEach(([id, name]) => {
        templatesList += `• *ID ${id}* → ${name}\n`;
      });

      const helpText =
        `🏆 *PROFESSIONAL CERTIFICATE GENERATOR*\n\n` +
        `Create and send beautiful personalized certificates on the fly.\n\n` +
        `*Usage:*\n` +
        `\`.cert Name | Date | Signature | Details | TemplateID | [Format]\`\n\n` +
        `*Parameters:*\n` +
        `1. *Name:* Recipient's full name\n` +
        `2. *Date:* Date shown on certificate\n` +
        `3. *Signature:* Signing authority name\n` +
        `4. *Details:* Reason for the certificate\n` +
        `5. *TemplateID:* Number 1 to 8\n` +
        `6. *Format:* \`pdf\` (default), \`jpg\`, or \`png\`\n\n` +
        `*Templates Available:*\n` +
        `${templatesList}\n` +
        `*Example:*\n` +
        `\`.cert Muhammad Makki | 23/06/2026 | Dr. John Smith | Awarded for outstanding development achievements. | 6 | png\`\n\n` +
        `— _Nancy Bot Platform | Powered by Mughal Dev_`;
      return sock.sendMessage(from, { text: helpText }, { quoted: raw });
    }

    // Validate parameters count
    if (parts.length < 5) {
      return sock.sendMessage(from, {
        text: `⚠️ *Missing Parameters:* You must provide at least 5 pipe-separated parameters.\n\n` +
              `*Required:* \`Name | Date | Signature | Details | TemplateID\`\n` +
              `*Example:* \`.cert Jane Doe | 01/01/2026 | CEO Jane | Awarded for excellence. | 1\``
      }, { quoted: raw });
    }

    const [name, date, signature, details, rawTemplateId, rawFormat] = parts;
    const templateId = parseInt(rawTemplateId, 10);
    const format = rawFormat?.toLowerCase() === "png" ? "png" : (rawFormat?.toLowerCase() === "jpg" ? "jpg" : "pdf");

    // Validate Template ID
    if (isNaN(templateId) || templateId < 1 || templateId > 8) {
      return sock.sendMessage(from, {
        text: `❌ *Invalid Template ID:* \`${rawTemplateId}\`\nTemplate ID must be a number between *1 and 8*.\nType \`.cert templates\` to view names.`
      }, { quoted: raw });
    }

    await react("⏳");
    const loadingMsg = await sock.sendMessage(from, {
      text: `🏆 *Generating certificate for "${name}"...*\n_Template: ${TEMPLATES[templateId] || "Custom"} | Format: ${format.toUpperCase()}_`
    }, { quoted: raw });

    try {
      const payload = {
        name,
        date,
        signature,
        details,
        templateId,
        format
      };

      const certBuffer = await makki.makeRequest("/certificate", "POST", payload, {
        responseType: "arraybuffer"
      });

      if (!certBuffer || certBuffer.length < 1000) {
        throw new Error("API returned empty or invalid file stream.");
      }

      await react("🏆");

      const templateName = TEMPLATES[templateId].replace(/[^a-zA-Z0-9]/g, "").trim();
      const safeFilename = `Certificate_${name.replace(/[^a-zA-Z0-9]/g, "_")}_${templateName}-NancyBot.${format}`;

      if (format === "pdf") {
        await sock.sendMessage(from, {
          document: certBuffer,
          mimetype: "application/pdf",
          fileName: safeFilename,
          caption: `🎓 *Nancy Certificate Generator*\n\nRecipient: *${name}*\nDate: *${date}*\nAuthority: *${signature}*`
        }, { quoted: raw });
      } else {
        // Image format: Send as normal image
        await sock.sendMessage(from, {
          image: certBuffer,
          caption: `🏆 *Nancy Certificate Generator*\n\nRecipient: *${name}*\nDate: *${date}*\nAuthority: *${signature}*`
        }, { quoted: raw });
      }

      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
      await react("✅");

    } catch (err) {
      console.error("[Certificate Generator] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, {
        text: `❌ *Failed to generate certificate:*\n\n_${err.message}_\n\n*Tip:* Double check your parameter formatting and try again.`,
        edit: loadingMsg.key
      });
    }
  }
};
