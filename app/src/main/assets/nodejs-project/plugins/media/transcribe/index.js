// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT PLUGIN — Audio Transcriber (Speech-to-Text)
//  Converts WhatsApp voice notes and audio messages to text using Whisper / Groq / AI.
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const FormData = require("form-data");
const { downloadMedia } = require("../../../lib/utils");

module.exports = {
  name: "transcribe",
  aliases: ["voice2text", "audio2text", "stt"],
  category: "media",
  description: "Transcribe WhatsApp voice notes and audio messages into text.",
  usage: ".transcribe (reply to any voice note or audio file)",
  example: ".transcribe (reply to voice note)",

  async execute(sock, msg, args, config) {
    const from = msg.chatId || msg.raw?.key?.remoteJid || msg.key?.remoteJid;
    const raw = msg.raw || msg;

    // Check quoted message or current message for an audio/voice note
    const quotedMsg =
      msg.quoted ||
      msg.raw?.message?.extendedTextMessage?.contextInfo?.quotedMessage;

    const audioMsg =
      quotedMsg?.audioMessage ||
      msg.raw?.message?.audioMessage ||
      quotedMsg?.viewOnceMessageV2?.message?.audioMessage ||
      msg.raw?.message?.viewOnceMessageV2?.message?.audioMessage;

    if (!audioMsg) {
      return sock.sendMessage(from, {
        text: "⚠️ *Usage:* Reply to any WhatsApp voice note or audio message with `.transcribe`."
      }, { quoted: raw });
    }

    await sock.sendMessage(from, { react: { text: "⏳", key: raw.key } });

    try {
      const audioBuffer = await downloadMedia(audioMsg, "audio");
      if (!audioBuffer || audioBuffer.length === 0) {
        throw new Error("Could not download audio from WhatsApp.");
      }

      const groqKey = process.env.GROQ_API_KEY || config.GROQ_API_KEY;
      const openRouterKey = process.env.OPENROUTER_API_KEY || config.OPENROUTER_API_KEY;
      const geminiKey = process.env.GEMINI_API_KEY || config.GEMINI_API_KEY;

      let transcription = null;
      let modelUsed = "Whisper";

      // 1. Try Groq Whisper (Ultra-fast, high accuracy)
      if (groqKey) {
        try {
          const form = new FormData();
          form.append("file", audioBuffer, {
            filename: "audio.ogg",
            contentType: "audio/ogg"
          });
          form.append("model", "whisper-large-v3");
          form.append("response_format", "json");

          const response = await axios.post("https://api.groq.com/openai/v1/audio/transcriptions", form, {
            headers: {
              ...form.getHeaders(),
              Authorization: `Bearer ${groqKey}`
            },
            timeout: 45000
          });

          transcription = response.data?.text?.trim();
          modelUsed = "Groq Whisper Large v3";
        } catch (e) {
          console.warn("[transcribe] Groq Whisper failed:", e.message);
        }
      }

      // 2. Fallback to Gemini Multimodal Audio if GEMINI_API_KEY is present
      if (!transcription && geminiKey) {
        try {
          const base64Audio = audioBuffer.toString("base64");
          const mimeType = audioMsg.mimetype || "audio/ogg";
          const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiKey}`;

          const payload = {
            contents: [{
              parts: [
                { text: "Generate an accurate, verbatim transcript of this audio. Return ONLY the transcription with no intro or outro comments." },
                {
                  inline_data: {
                    mime_type: mimeType.split(";")[0],
                    data: base64Audio
                  }
                }
              ]
            }]
          };

          const response = await axios.post(geminiUrl, payload, { timeout: 45000 });
          transcription = response.data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          modelUsed = "Gemini 1.5 Flash Audio";
        } catch (e) {
          console.warn("[transcribe] Gemini audio failed:", e.message);
        }
      }

      // 3. Fallback to OpenRouter if OPENROUTER_API_KEY is present
      if (!transcription && openRouterKey) {
        try {
          const base64Audio = audioBuffer.toString("base64");
          const mimeType = (audioMsg.mimetype || "audio/ogg").split(";")[0];
          const response = await axios.post("https://openrouter.ai/api/v1/chat/completions", {
            model: "google/gemini-flash-1.5",
            messages: [{
              role: "user",
              content: [
                { type: "text", text: "Please transcribe this audio verbatim. Output only the transcribed text." },
                {
                  type: "image_url",
                  image_url: {
                    url: `data:${mimeType};base64,${base64Audio}`
                  }
                }
              ]
            }]
          }, {
            headers: {
              Authorization: `Bearer ${openRouterKey}`,
              "Content-Type": "application/json"
            },
            timeout: 45000
          });

          transcription = response.data?.choices?.[0]?.message?.content?.trim();
          modelUsed = "OpenRouter Gemini Audio";
        } catch (e) {
          console.warn("[transcribe] OpenRouter audio failed:", e.message);
        }
      }

      if (!transcription) {
        await sock.sendMessage(from, { react: { text: "⚠️", key: raw.key } });
        return sock.sendMessage(from, {
          text: [
            "⚠️ *Audio Transcription Setup Required*",
            "",
            "To enable free ultra-fast voice note transcription, add a free API key to `.env`:",
            "",
            "• `GROQ_API_KEY=your_key_here` (Recommended: Free Whisper at console.groq.com)",
            "• OR `GEMINI_API_KEY=your_key_here` (Free at aistudio.google.com)",
            "• OR `OPENROUTER_API_KEY=your_key_here` (openrouter.ai)",
            "",
            "_Once added, restart Nancy and voice notes will transcribe automatically!_"
          ].join("\n")
        }, { quoted: raw });
      }

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, {
        text: [
          "🎙️ *AUDIO TRANSCRIPTION*",
          "",
          `📝 *Transcript:*`,
          transcription,
          "",
          `⚙️ _Engine: ${modelUsed}_`,
          `— _Powered by ${config.POWERED_BY || "Mughal Dev"}_`
        ].join("\n")
      }, { quoted: raw });

    } catch (err) {
      console.error("[transcribe] Error:", err.message);
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, {
        text: `❌ *Transcription failed:* ${err.message}`
      }, { quoted: raw });
    }
  }
};
