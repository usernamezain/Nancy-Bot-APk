// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Translate
//  Multi-language translation using Google Translate API (100+ languages).
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

const LANG_MAP = {
  af: "Afrikaans", sq: "Albanian", am: "Amharic", ar: "Arabic", hy: "Armenian",
  az: "Azerbaijani", eu: "Basque", be: "Belarusian", bn: "Bengali", bs: "Bosnian",
  bg: "Bulgarian", ca: "Catalan", ceb: "Cebuano", ny: "Chichewa", zh: "Chinese",
  co: "Corsican", hr: "Croatian", cs: "Czech", da: "Danish", nl: "Dutch",
  en: "English", eo: "Esperanto", et: "Estonian", tl: "Filipino", fi: "Finnish",
  fr: "French", fy: "Frisian", gl: "Galician", ka: "Georgian", de: "German",
  el: "Greek", gu: "Gujarati", ht: "Haitian Creole", ha: "Hausa", haw: "Hawaiian",
  iw: "Hebrew", hi: "Hindi", hmn: "Hmong", hu: "Hungarian", is: "Icelandic",
  ig: "Igbo", id: "Indonesian", ga: "Irish", it: "Italian", ja: "Japanese",
  jw: "Javanese", kn: "Kannada", kk: "Kazakh", km: "Khmer", ko: "Korean",
  ku: "Kurdish", ky: "Kyrgyz", lo: "Lao", la: "Latin", lv: "Latvian",
  lt: "Lithuanian", lb: "Luxembourgish", mk: "Macedonian", mg: "Malagasy", ms: "Malay",
  ml: "Malayalam", mt: "Maltese", mi: "Maori", mr: "Marathi", mn: "Mongolian",
  my: "Myanmar", ne: "Nepali", no: "Norwegian", ps: "Pashto", fa: "Persian",
  pl: "Polish", pt: "Portuguese", pa: "Punjabi", ro: "Romanian", ru: "Russian",
  sm: "Samoan", gd: "Scots Gaelic", sr: "Serbian", st: "Sesotho", sn: "Shona",
  sd: "Sindhi", si: "Sinhala", sk: "Slovak", sl: "Slovenian", so: "Somali",
  es: "Spanish", su: "Sundanese", sw: "Swahili", sv: "Swedish", tg: "Tajik",
  ta: "Tamil", te: "Telugu", th: "Thai", tr: "Turkish", uk: "Ukrainian",
  ur: "Urdu", uz: "Uzbek", vi: "Vietnamese", cy: "Welsh", xh: "Xhosa",
  yi: "Yiddish", yo: "Yoruba", zu: "Zulu"
};

module.exports = {
  name: "translate",
  aliases: ["tr"],
  category: "utility",
  description: "Translate text or quoted message to 100+ languages.",
  usage: ".tr [lang] [text] or reply to a message with .tr [lang]",
  example: ".tr ur Good morning | .tr es Hello how are you",

  async execute(sock, msg, args, config) {
    const from = msg.chatId || msg.raw?.key?.remoteJid || msg.key?.remoteJid;
    const raw = msg.raw || msg;

    let targetLang = "en";
    let textToTranslate = "";

    // Check quoted message
    const quotedMsg =
      msg.quoted ||
      msg.raw?.message?.extendedTextMessage?.contextInfo?.quotedMessage;

    const quotedText =
      quotedMsg?.conversation ||
      quotedMsg?.extendedTextMessage?.text ||
      quotedMsg?.imageMessage?.caption ||
      quotedMsg?.videoMessage?.caption;

    if (quotedText) {
      if (args.length > 0 && LANG_MAP[args[0]?.toLowerCase()]) {
        targetLang = args[0].toLowerCase();
      } else if (args.length > 0) {
        targetLang = args[0].toLowerCase();
      } else {
        targetLang = "ur"; // Default to Urdu for quotes if not specified
      }
      textToTranslate = quotedText;
    } else {
      if (args.length === 0) {
        return sock.sendMessage(from, {
          text: [
            "🌐 *Nancy Translator*",
            "",
            "*Usage:*",
            "• `.tr <lang> <text>` — translate text to target language",
            "• `.tr <lang>` (reply to message) — translate quoted message",
            "",
            "*Common Languages:*",
            "`ur` (Urdu), `en` (English), `ar` (Arabic), `hi` (Hindi), `es` (Spanish), `fr` (French), `de` (German), `zh` (Chinese), `ru` (Russian), `tr` (Turkish)",
            "",
            "*Examples:*",
            "  `.tr ur Good morning, hope you have a great day.`",
            "  `.tr es How much does this cost?`"
          ].join("\n")
        }, { quoted: raw });
      }

      const possibleLang = args[0]?.toLowerCase();
      if (LANG_MAP[possibleLang]) {
        targetLang = possibleLang;
        textToTranslate = args.slice(1).join(" ").trim();
      } else {
        targetLang = "en";
        textToTranslate = args.join(" ").trim();
      }
    }

    if (!textToTranslate) {
      return sock.sendMessage(from, {
        text: "❌ Please provide text to translate or reply to a message."
      }, { quoted: raw });
    }

    await sock.sendMessage(from, { react: { text: "⏳", key: raw.key } });

    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(textToTranslate)}`;
      const { data } = await axios.get(url, { timeout: 15000 });

      if (!data || !data[0]) {
        throw new Error("Invalid response received from translation service.");
      }

      const translated = data[0].map(item => item[0]).join("");
      const sourceLangCode = data[2] || "auto";
      const sourceLang = LANG_MAP[sourceLangCode] || sourceLangCode.toUpperCase();
      const targetLangName = LANG_MAP[targetLang] || targetLang.toUpperCase();

      const responseText = [
        "🌐 *TRANSLATION*",
        "",
        `🔤 *From:* ${sourceLang} (\`${sourceLangCode}\`)`,
        `🎯 *To:* ${targetLangName} (\`${targetLang}\`)`,
        "",
        "📝 *Result:*",
        translated,
        "",
        `— _Powered by ${config.POWERED_BY || "Mughal Dev"}_`
      ].join("\n");

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text: responseText }, { quoted: raw });
    } catch (err) {
      console.error("[translate] Error:", err.message);
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, {
        text: `❌ *Translation failed:* ${err.message}`
      }, { quoted: raw });
    }
  }
};
