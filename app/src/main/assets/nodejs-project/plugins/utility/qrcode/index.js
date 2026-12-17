// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — QR Code Suite
//  Generates QR Code images locally for text, URLs, emails, phone numbers,
//  SMS, Skype IDs, and vCard business cards. Also decodes QR code images.
//  Commands: .qrcode, .qr, .readqr, .decodeqr
// ─────────────────────────────────────────────────────────────────────────────

const QRCode = require("qrcode");
const axios = require("axios");
const FormData = require("form-data");
const fs = require("fs-extra");
const path = require("path");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");

module.exports = [
  {
    name: "qrcode",
    aliases: ["qr"],
    category: "utility",
    description: "Generate different types of QR codes or decode them.",
    usage: ".qrcode <text|url|email|phone|sms|skype|card|decode> [args]",
    example: ".qrcode url https://google.com",

    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;
      const subcommand = args[0]?.toLowerCase();

      const react = async (emoji) => {
        await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
      };

      if (!subcommand) {
        const usageText = 
          `🧾 *Nancy Bot — QR Code Suite*\n\n` +
          `Generate or decode QR codes with the following subcommands:\n\n` +
          `• *.qrcode text <text>* — Encodes plain text\n` +
          `• *.qrcode url <url>* — Encodes website links\n` +
          `• *.qrcode email <email> [subject] [body]* — Email QR\n` +
          `• *.qrcode phone <number>* — Direct call QR\n` +
          `• *.qrcode sms <number> [message]* — SMS sender QR\n` +
          `• *.qrcode skype <username>* — Skype chat QR\n` +
          `• *.qrcode card <firstname> <lastname> <email> [company] [phone]* — Business Card\n` +
          `• *.qrcode decode* — Decode QR image (Reply to a QR image)\n\n` +
          `_Example:_ \`.qrcode url https://google.com\`\n` +
          `_Alias:_ \`.qr url ...\``;
        return sock.sendMessage(from, { text: usageText }, { quoted: raw });
      }

      // Check if they want to decode a replied image
      if (subcommand === "decode") {
        return handleQRDecode(sock, m, from, raw, react);
      }

      // Generate QR Code logic
      let qrText = "";
      let label = "";

      switch (subcommand) {
        case "text": {
          qrText = args.slice(1).join(" ").trim();
          if (!qrText) return sock.sendMessage(from, { text: "❌ Please provide the text to encode.\n*Example:* `.qr text Hello World`" }, { quoted: raw });
          label = "Text QR Code";
          break;
        }

        case "url": {
          qrText = args[1]?.trim();
          if (!qrText) return sock.sendMessage(from, { text: "❌ Please provide the URL to encode.\n*Example:* `.qr url https://google.com`" }, { quoted: raw });
          if (!/^https?:\/\//i.test(qrText)) {
            qrText = "https://" + qrText;
          }
          label = "Website Link QR Code";
          break;
        }

        case "phone": {
          const num = args[1]?.replace(/[^0-9+]/g, "");
          if (!num) return sock.sendMessage(from, { text: "❌ Please provide the phone number.\n*Example:* `.qr phone +923124030056`" }, { quoted: raw });
          qrText = `tel:${num}`;
          label = `Phone Call QR (${num})`;
          break;
        }

        case "email": {
          const email = args[1]?.trim();
          if (!email || !email.includes("@")) {
            return sock.sendMessage(from, { text: "❌ Please provide a valid email ID.\n*Example:* `.qr email info@domain.com \"Subject Here\" \"Message Body Here\"`" }, { quoted: raw });
          }
          const subject = args[2] || "";
          const body = args[3] || "";
          qrText = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
          label = `Email QR (${email})`;
          break;
        }

        case "sms": {
          const num = args[1]?.replace(/[^0-9+]/g, "");
          if (!num) return sock.sendMessage(from, { text: "❌ Please provide the phone number.\n*Example:* `.qr sms +923124030056 \"Hello nancy\"`" }, { quoted: raw });
          const message = args.slice(2).join(" ").trim() || "";
          qrText = `SMSTO:${num}:${message}`;
          label = `SMS Messenger QR (${num})`;
          break;
        }

        case "skype": {
          const username = args[1]?.trim();
          if (!username) return sock.sendMessage(from, { text: "❌ Please provide a Skype username.\n*Example:* `.qr skype live:zain_ali`" }, { quoted: raw });
          qrText = `skype:${username}?chat`;
          label = `Skype Contact QR (${username})`;
          break;
        }

        case "card": {
          const firstname = args[1]?.trim();
          const lastname = args[2]?.trim();
          const email = args[3]?.trim();
          if (!firstname || !lastname || !email) {
            const cardHelp = 
              `⚠️ *Usage:* \`.qr card <firstname> <lastname> <email> [company] [phone]\`\n\n` +
              `*Example:* \`.qr card Zain Mughal zain@domain.com "Mughal Dev" +923124030056\``;
            return sock.sendMessage(from, { text: cardHelp }, { quoted: raw });
          }

          const company = args[4]?.trim() || "";
          const phone = args[5]?.trim() || "";

          // Generate vCard format v3.0
          qrText = 
            `BEGIN:VCARD\n` +
            `VERSION:3.0\n` +
            `N:${lastname};${firstname};;;\n` +
            `FN:${firstname} ${lastname}\n` +
            (company ? `ORG:${company}\n` : "") +
            (phone ? `TEL;TYPE=CELL,VOICE:${phone}\n` : "") +
            `EMAIL;TYPE=PREF,INTERNET:${email}\n` +
            `END:VCARD`;
          label = `Business Card vCard QR (${firstname} ${lastname})`;
          break;
        }

        default:
          return sock.sendMessage(from, { text: "❌ Unknown QR Code subcommand. Type `.qrcode` to view the usage menu." }, { quoted: raw });
      }

      await react("⏳");
      try {
        const qrBufferDataUrl = await QRCode.toDataURL(qrText, {
          errorCorrectionLevel: "H",
          margin: 4,
          scale: 8
        });

        const buffer = Buffer.from(qrBufferDataUrl.split(",")[1], "base64");
        await react("✅");

        await sock.sendMessage(from, {
          image: buffer,
          caption: `✅ *QR Code Generated Successfully!*\n\n📌 *Type:* ${label}\n📝 *Encoded Content:* \`${qrText.slice(0, 100)}${qrText.length > 100 ? "..." : ""}\``
        }, { quoted: raw });

      } catch (err) {
        console.error("QR Code Generation Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: "❌ Failed to generate QR Code image." }, { quoted: raw });
      }
    }
  },
  {
    name: "readqr",
    aliases: ["decodeqr", "qrread"],
    category: "utility",
    description: "Decode QR code from a replied image.",
    usage: "Reply to an image with .readqr",
    example: ".readqr",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid;
      const raw = m.raw || m;
      const react = async (emoji) => {
        await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
      };
      return handleQRDecode(sock, m, from, raw, react);
    }
  }
];

// Helper function to decode QR code images
async function handleQRDecode(sock, m, from, raw, react) {
  const quoted = m.quoted;
  if (!quoted?.message?.imageMessage) {
    return await sock.sendMessage(
      from,
      { text: "🧾 *QR Code Decoder*\n\n📌 Reply to an image containing a QR code using:\n• \`.readqr\`\n• \`.qrcode decode\`" },
      { quoted: raw }
    );
  }

  await react("🔍");
  const progressMsg = await sock.sendMessage(from, { text: "📥 Downloading image and decoding QR code..." }, { quoted: raw });

  let tempFile = "";
  try {
    const stream = await downloadContentFromMessage(quoted.message.imageMessage, "image");
    let buffer = Buffer.from([]);
    for await (const chunk of stream) {
      buffer = Buffer.concat([buffer, chunk]);
    }

    const tempDir = path.resolve(__dirname, "../../../temp");
    await fs.ensureDir(tempDir);
    tempFile = path.join(tempDir, `qr_read_${Date.now()}.png`);
    await fs.writeFile(tempFile, buffer);

    const form = new FormData();
    form.append("apikey", "guru");
    form.append("image", fs.createReadStream(tempFile));

    const res = await axios.post("https://discardapi.dpdns.org/api/tools/readqr", form, {
      headers: form.getHeaders(),
      timeout: 45000
    });

    await fs.remove(tempFile).catch(() => {});

    if (!res?.data?.status || !res.data.result) {
      throw new Error(res?.data?.message || "Failed to decode QR code contents.");
    }

    await react("✅");
    await sock.sendMessage(from, {
      text: `✅ *QR Code Decoded Successfully!*\n\n📄 *Decoded Contents:*\n\`\`\`\n${res.data.result}\n\`\`\``,
      edit: progressMsg.key
    });

  } catch (err) {
    console.error("QR Decode Error:", err.message);
    if (tempFile) {
      await fs.remove(tempFile).catch(() => {});
    }
    await react("❌");
    await sock.sendMessage(from, {
      text: `❌ *Decode Failed:* ${err.message || "Failed to read QR code from the replied image."}`,
      edit: progressMsg.key
    });
  }
}
