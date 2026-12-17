const axios = require("axios");
const { getUserDb } = require("../../lib/db/userDb");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const { askAI } = require("../../lib/ai");

// ── Shared Helper: React to Messages ──────────────────────────────────────────
async function react(sock, from, emoji, rawKey) {
  await sock.sendMessage(from, { react: { text: emoji, key: rawKey } }).catch(() => {});
}

// ── Shared Helper: Google Translate to Urdu ───────────────────────────────────
async function translateToUrdu(text) {
  try {
    const { data } = await axios.get(`https://translate.googleapis.com/translate_a/single`, {
      params: {
        client: "gtx",
        sl: "auto",
        tl: "ur",
        dt: "t",
        q: text
      },
      timeout: 10000
    });
    if (data && data[0]) {
      return data[0].map(s => s[0]).join("");
    }
  } catch (err) {
    console.error("[Translation Error]:", err.message);
  }
  return null;
}

module.exports = [
  // 1. Nancy Conversational AI Agent (Supports .ai, .chat, .ask, and auto-reply when tagged in groups/chats)
  {
    name: "ai",
    aliases: ["chat", "ask", "bot", "nancy", "chatgpt", "gpt"],
    category: "ai",
    description: "Talk to Nancy AI Agent. Answers questions, writes code, chats, and replies when tagged in groups.",
    usage: ".ai <question> (or tag @Nancy in any group chat)",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();
      if (!query) {
        return sock.sendMessage(from, {
          text: "👋 *Hey! I'm Nancy AI.* How can I help you today?\n\n*Usage:* `.ai <your question or message>`\n*Example:* `.ai write a professional leave email`"
        }, { quoted: raw });
      }

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "🤖 *Nancy is thinking...*" }, { quoted: raw });

      try {
        const { text } = await askAI(query);
        await react(sock, from, "🤖", raw.key);
        await sock.sendMessage(from, { text }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    },

    // ── Background monitor hook: Replies when tagged (@bot) or quoted in WhatsApp chats ──
    async monitor(sock, m) {
      if (!m || !m.key) return;
      if (m.key.fromMe) return;

      const from = m.key.remoteJid;
      if (!from || from.endsWith("@newsletter")) return;

      const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : null;
      if (!botJid) return;

      const botNumber = botJid.split("@")[0];
      const ephem = m.message?.ephemeralMessage ? m.message.ephemeralMessage.message : m.message;
      const contextInfo =
        ephem?.extendedTextMessage?.contextInfo ||
        ephem?.imageMessage?.contextInfo ||
        ephem?.videoMessage?.contextInfo ||
        ephem?.audioMessage?.contextInfo ||
        ephem?.documentMessage?.contextInfo;

      // 1. Check if bot is mentioned/tagged
      const mentionedJids = (contextInfo?.mentionedJid || []).map(jidNormalizedUser);
      const isBotMentioned = mentionedJids.includes(botJid);

      // 2. Check if user is replying to a message from the bot
      const quotedParticipant = contextInfo?.participant;
      const isReplyingToBot = quotedParticipant && jidNormalizedUser(quotedParticipant) === botJid;

      if (!isBotMentioned && !isReplyingToBot) return;

      const rawText =
        ephem?.conversation ||
        ephem?.extendedTextMessage?.text ||
        ephem?.imageMessage?.caption ||
        ephem?.videoMessage?.caption ||
        "";

      let cleanPrompt = rawText.replace(new RegExp(`@${botNumber}`, "g"), "").trim();
      const rawKey = m.key;

      if (!cleanPrompt) {
        return await sock.sendMessage(from, {
          text: `👋 *Hey! I'm Nancy AI.* How can I help you today?\nAsk me any question or type \`.help\` for commands!`
        }, { quoted: { key: rawKey, message: m.message } });
      }

      await sock.sendPresenceUpdate("composing", from).catch(() => {});
      await react(sock, from, "🤖", rawKey);

      try {
        const { text } = await askAI(cleanPrompt);
        await sock.sendMessage(from, {
          text: text
        }, { quoted: { key: rawKey, message: m.message } });
      } catch (err) {
        console.error("[AI Monitor] Tag response error:", err.message);
      }
    }
  },

  // 2. GPT-4o
  {
    name: "gpt4o",
    aliases: ["4o"],
    category: "ai",
    description: "Ask GPT-4o any question.",
    usage: ".gpt4o <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();
      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "🧠 *GPT-4o is thinking...*" }, { quoted: raw });

      try {
        const { text } = await askAI(query);
        await react(sock, from, "🧠", raw.key);
        await sock.sendMessage(from, { text }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 3. GPT-4o-Mini
  {
    name: "gpt4omini",
    aliases: ["mini"],
    category: "ai",
    description: "Ask GPT-4o-mini any question.",
    usage: ".gpt4omini <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();
      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "⚡ *GPT-4o-Mini is processing...*" }, { quoted: raw });

      try {
        const { text } = await askAI(query);
        await react(sock, from, "⚡", raw.key);
        await sock.sendMessage(from, { text }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 4. Gemini
  {
    name: "gemini",
    aliases: ["gemini3"],
    category: "ai",
    description: "Ask Gemini any question.",
    usage: ".gemini <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();
      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "♊ *Gemini is computing...*" }, { quoted: raw });

      try {
        const { text } = await askAI(query);
        await react(sock, from, "♊", raw.key);
        await sock.sendMessage(from, { text }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 5. Custom AI System Prompt
  {
    name: "customai",
    aliases: ["cai"],
    category: "ai",
    description: "Ask AI with custom instructions. Set with `.cai setprompt <text>`.",
    usage: ".customai [setprompt <text> | <prompt> | <query> | <query>]",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      
      const userPhone = jidNormalizedUser(sock.user.id).split("@")[0];
      const { VaultSetting } = await getUserDb(userPhone);

      const sub = args[0]?.toLowerCase();

      // Save prompt in DB
      if (sub === "setprompt") {
        const customPrompt = args.slice(1).join(" ").trim();
        if (!customPrompt) return sock.sendMessage(from, { text: "❌ Please provide a system prompt.\n*Usage:* `.cai setprompt You are a scientist...`" }, { quoted: raw });
        await VaultSetting.upsert({ key: "customSystemPrompt", value: customPrompt });
        return sock.sendMessage(from, { text: `✅ *System Prompt saved successfully!*\n\n📝 "${customPrompt}"` }, { quoted: raw });
      }

      const input = args.join(" ").trim();
      if (!input) return sock.sendMessage(from, { text: "❌ Please provide a query.\n*Usage:* `.cai You are a pirate | Hello` or `.cai Hello`" }, { quoted: raw });

      let prompt = "You are a pirate, Speak like a pirate.";
      let query = input;

      // Inline Prompt Parsing
      if (input.includes("|")) {
        const parts = input.split("|");
        prompt = parts[0].trim();
        query = parts.slice(1).join("|").trim();
      } else {
        // Fetch saved prompt from DB
        const saved = await VaultSetting.findByPk("customSystemPrompt");
        if (saved && saved.value) prompt = saved.value;
      }

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: `🎭 *Applying Persona:* "${prompt.slice(0, 30)}..."` }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const url = `https://api.gifted.co.ke/api/ai/custom?apikey=${apikey}&q=${encodeURIComponent(query)}&prompt=${encodeURIComponent(prompt)}`;
        
        const { data } = await axios.get(url);
        if (data.status !== 200 || !data.result) throw new Error(data.message || "Invalid API response");
        await react(sock, from, "🎭", raw.key);
        await sock.sendMessage(from, { text: data.result }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 6. YouTube Transcript Summarizer
  {
    name: "transcript",
    aliases: ["ytsum", "yttranscript"],
    category: "ai",
    description: "Fetch and transcribe YouTube video content.",
    usage: ".transcript <youtube_url>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const url = args[0];
      if (!url) return sock.sendMessage(from, { text: "❌ Please provide a YouTube link." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "📺 *Fetching and transcribing video, please wait...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/transcript?apikey=${apikey}&url=${encodeURIComponent(url)}`);
        if (data.status !== 200 || !data.result) throw new Error(data.message || "Failed to transcribe");
        
        await react(sock, from, "📝", raw.key);
        await sock.sendMessage(from, { text: `📝 *YouTube Transcript:*\n\n${data.result}` }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Transcription Failed:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 7. Flux Image Generator (DeepImg)
  {
    name: "deepimg",
    aliases: ["deepimage"],
    category: "ai",
    description: "Generate high-quality Flux AI images.",
    usage: ".deepimg <prompt>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const prompt = args.join(" ").trim();
      if (!prompt) return sock.sendMessage(from, { text: "❌ Please provide an image prompt." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "🎨 *Flux is painting...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/deepimg?apikey=${apikey}&prompt=${encodeURIComponent(prompt)}`);
        if (data.status !== 200 || !data.result) throw new Error(data.message || "Flux API error");

        await react(sock, from, "🎨", raw.key);
        await sock.sendMessage(from, { text: "📤 Uploading generated image...", edit: loading.key });

        await sock.sendMessage(from, {
          image: { url: data.result },
          caption: `🎨 *Flux Generated Image*\n\n📝 *Prompt:* ${prompt}\n\n— _Powered by ${config.BOT_NAME}_`
        }, { quoted: raw });

        await react(sock, from, "✅", raw.key);
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Flux Image generation failed:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 8. Islamic AI (MuslimAI) with Auto Urdu translation flag
  {
    name: "muslimai",
    aliases: ["mai", "islamicai"],
    category: "ai",
    description: "Islamic AI Assistant. Sourced from Quranic verses. Suffix '--urdu' or 'urdu' to translate.",
    usage: ".muslimai <query> [--urdu]",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      
      let input = args.join(" ").trim();
      if (!input) return sock.sendMessage(from, { text: "❌ Please ask a question." }, { quoted: raw });

      let urduMode = false;
      if (input.toLowerCase().includes("--urdu") || input.toLowerCase().endsWith(" urdu") || input.toLowerCase().startsWith("urdu ")) {
        urduMode = true;
        input = input.replace(/--urdu/gi, "").replace(/\burdu\b/gi, "").trim();
      }

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "🕌 *Consulting Islamic knowledge sources...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/muslimai?apikey=${apikey}&q=${encodeURIComponent(input)}`);
        
        if (data.status !== 200 || !data.result) throw new Error("API responded with an error");

        const resultObj = data.result;
        const answer = resultObj.answer || "";
        const sources = resultObj.source || [];

        let text = `🕌 *Islamic AI Assistant*\n\n${answer}\n\n`;

        if (urduMode) {
          await sock.sendMessage(from, { text: "✍️ *Translating response to Urdu...*" }, { edit: loading.key });
          const urduTranslation = await translateToUrdu(answer);
          if (urduTranslation) {
            text += `── *Urdu Translation (اردو ترجمہ)* ──\n${urduTranslation}\n\n`;
          }
        }

        if (sources.length > 0) {
          text += `📚 *Quranic Sources & References:*\n`;
          sources.slice(0, 3).forEach((src, idx) => {
            text += `\n*${idx + 1}. Surah:* ${src.surah_title}\n`;
            text += `📖 *Context:* "${src.content.slice(0, 150)}..."\n`;
            if (src.surah_url) text += `🔗 ${src.surah_url}\n`;
          });
        }

        await react(sock, from, "🕌", raw.key);
        await sock.sendMessage(from, { text: text.trim() }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Islamic AI Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 9. MagicStudio (Direct Buffer Image Gen)
  {
    name: "magicstudio",
    aliases: ["magic"],
    category: "ai",
    description: "Generate images directly using Magic Studio.",
    usage: ".magicstudio <prompt>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const prompt = args.join(" ").trim();
      if (!prompt) return sock.sendMessage(from, { text: "❌ Please provide an image prompt." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "🪄 *Magic Studio is casting...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const url = `https://api.gifted.co.ke/api/ai/magicstudio?apikey=${apikey}&prompt=${encodeURIComponent(prompt)}`;
        
        // Fetch as arraybuffer because this returns a direct JPEG binary image
        const response = await axios.get(url, { responseType: "arraybuffer", timeout: 25000 });
        
        await react(sock, from, "🪄", raw.key);
        await sock.sendMessage(from, { text: "📤 Uploading JPEG photo...", edit: loading.key });

        await sock.sendMessage(from, {
          image: Buffer.from(response.data),
          caption: `🪄 *MagicStudio Generated Image*\n\n📝 *Prompt:* ${prompt}\n\n— _Powered by ${config.BOT_NAME}_`
        }, { quoted: raw });

        await react(sock, from, "✅", raw.key);
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *MagicStudio generation failed:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 10. FluxImg with Ratio
  {
    name: "fluximg",
    aliases: ["flux"],
    category: "ai",
    description: "Generate high quality AI images in 1:1 format.",
    usage: ".fluximg <prompt>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const prompt = args.join(" ").trim();
      if (!prompt) return sock.sendMessage(from, { text: "❌ Please provide an image prompt." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "⚡ *Flux ratios are compiling...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/fluximg?apikey=${apikey}&prompt=${encodeURIComponent(prompt)}&ratio=1:1`);
        if (data.status !== 200 || !data.result || !data.result.url) throw new Error("Flux ratios API returned empty");

        await react(sock, from, "⚡", raw.key);
        await sock.sendMessage(from, { text: "📤 Uploading Flux Image...", edit: loading.key });

        await sock.sendMessage(from, {
          image: { url: data.result.url },
          caption: `⚡ *Flux 1:1 Aspect Ratio*\n\n📝 *Prompt:* ${prompt}\n📅 *Time:* ${data.result.generated_at || "N/A"}\n\n— _Powered by ${config.BOT_NAME}_`
        }, { quoted: raw });

        await react(sock, from, "✅", raw.key);
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Flux Image failed:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 11. Txt2Img
  {
    name: "txt2img",
    aliases: ["t2i"],
    category: "ai",
    description: "Convert text prompts to photorealistic images.",
    usage: ".txt2img <prompt>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const prompt = args.join(" ").trim();
      if (!prompt) return sock.sendMessage(from, { text: "❌ Please provide an image prompt." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "🖼️ *Txt2Img is rendering...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/txt2img?apikey=${apikey}&prompt=${encodeURIComponent(prompt)}`);
        if (data.status !== 200 || !data.result || !data.result.url) throw new Error("Txt2Img API failed");

        await react(sock, from, "🖼️", raw.key);
        await sock.sendMessage(from, { text: "📤 Uploading Image...", edit: loading.key });

        await sock.sendMessage(from, {
          image: { url: data.result.url },
          caption: `🖼️ *Txt2Img Rendered Image*\n\n📝 *Prompt:* ${prompt}\n\n— _Powered by ${config.BOT_NAME}_`
        }, { quoted: raw });

        await react(sock, from, "✅", raw.key);
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Txt2Img failed:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 12. Overchat (Dynamic Model: deepseek, gpt4o, claude)
  {
    name: "overchat",
    aliases: ["oc"],
    category: "ai",
    description: "Ask multi-model AI. Models: deepseek, gpt4o, claude.",
    usage: ".overchat [model] <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;

      let model = "deepseek";
      let query = args.join(" ").trim();

      const possibleModels = ["deepseek", "gpt4o", "claude"];
      const arg0 = args[0]?.toLowerCase();
      if (possibleModels.includes(arg0)) {
        model = arg0;
        query = args.slice(1).join(" ").trim();
      }

      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question.\n*Usage:* `.overchat claude How is the weather?`" }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: `☁️ *Querying ${model.toUpperCase()} model...*` }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/overchat?apikey=${apikey}&q=${encodeURIComponent(query)}&model=${model}`);
        if (data.status !== 200 || !data.result) throw new Error(data.message || "Overchat API error");

        await react(sock, from, "☁️", raw.key);
        await sock.sendMessage(from, { text: `☁️ *[${model.toUpperCase()}]*\n\n${data.result}` }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Overchat failed:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 13. Deepseek (Helper shortcut to Nancy AI)
  {
    name: "deepseek",
    category: "ai",
    description: "Ask the Deepseek model.",
    usage: ".deepseek <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();
      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "🐋 *Deepseek is typing...*" }, { quoted: raw });

      try {
        const { text } = await askAI(query);
        await react(sock, from, "🐋", raw.key);
        await sock.sendMessage(from, { text }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 14. Claude (Helper shortcut to Nancy AI)
  {
    name: "claude",
    category: "ai",
    description: "Ask the Claude model.",
    usage: ".claude <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();
      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "🧡 *Claude is thinking...*" }, { quoted: raw });

      try {
        const { text } = await askAI(query);
        await react(sock, from, "🧡", raw.key);
        await sock.sendMessage(from, { text }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 15. Venice
  {
    name: "venice",
    aliases: ["ven"],
    category: "ai",
    description: "Ask Venice AI assistant.",
    usage: ".venice <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();
      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "⛵ *Venice AI is loading...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/venice?apikey=${apikey}&q=${encodeURIComponent(query)}`);
        if (data.status !== 200 || !data.result) throw new Error(data.message || "Venice API error");

        await react(sock, from, "⛵", raw.key);
        await sock.sendMessage(from, { text: data.result }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 16. Unlimited AI
  {
    name: "unlimitedai",
    aliases: ["unlimited"],
    category: "ai",
    description: "Ask Unlimited GPT-4 AI assistant.",
    usage: ".unlimitedai <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();
      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question." }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "♾️ *Unlimited AI is typing...*" }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/unlimitedai?apikey=${apikey}&q=${encodeURIComponent(query)}`);
        if (data.status !== 200 || !data.result) throw new Error(data.message || "Unlimited AI error");

        await react(sock, from, "♾️", raw.key);
        await sock.sendMessage(from, { text: data.result }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Error:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 17. Pollinations AI
  {
    name: "pollinations",
    aliases: ["polli", "pollin"],
    category: "ai",
    description: "Ask Pollinations AI. Models: openai, openai-fast, gpt-oss, gpt-oss-20b, ovh-reasoning.",
    usage: ".pollinations [model] <question>",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;

      let model = "openai";
      let query = args.join(" ").trim();

      const possibleModels = ["openai-fast", "openai", "gpt-oss", "gpt-oss-20b", "ovh-reasoning"];
      const arg0 = args[0]?.toLowerCase();
      if (possibleModels.includes(arg0)) {
        model = arg0;
        query = args.slice(1).join(" ").trim();
      }

      if (!query) return sock.sendMessage(from, { text: "❌ Please provide a question.\n*Usage:* `.poll gpt-oss Tell me a joke.`" }, { quoted: raw });

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: `🌻 *Querying Pollinations [${model}]...*` }, { quoted: raw });

      try {
        const apikey = config.GIFTED_API_KEY || "gifted";
        const { data } = await axios.get(`https://api.gifted.co.ke/api/ai/pollinations?apikey=${apikey}&q=${encodeURIComponent(query)}&model=${model}`);
        if (data.status !== 200 || !data.result) throw new Error(data.message || "Pollinations API error");

        await react(sock, from, "🌻", raw.key);
        await sock.sendMessage(from, { text: `🌻 *[POLLINATIONS — ${model.toUpperCase()}]*\n\n${data.result}` }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Pollinations failed:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  },

  // 19. Prompt Generator (Role, Context, Task, Example/Constraints)
  {
    name: "prompt",
    aliases: ["prompts", "genprompt", "vibeprompt"],
    category: "ai",
    description: "Generate production-grade AI & Vibe-Coding prompts using Role, Context, Task, and Example (RCTE).",
    usage: ".prompt <app/script idea or requirements>",
    example: ".prompt A Next.js SaaS app with Stripe subscription and Clerk auth",
    async execute(sock, m, args, config) {
      const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
      const raw = m.raw || m;
      const query = args.join(" ").trim();

      if (!query) {
        return sock.sendMessage(from, {
          text: `✨ *Nancy AI Prompt Generator (RCTE Framework)*\n\n` +
                `Transform any idea into a production-grade AI & Vibe-Coding prompt structured with:\n` +
                `• *Role:* Senior persona & specialization\n` +
                `• *Context:* Tech stack, architecture, dependencies\n` +
                `• *Task:* Step-by-step deliverable\n` +
                `• *Example & Constraints:* Coding standards, forbidden patterns, output expectations\n\n` +
                `*Usage:* \`${config.PREFIX}prompt <idea or requirements>\`\n` +
                `*Example:* \`${config.PREFIX}prompt Build a realtime chat app in React Native and Supabase\``
        }, { quoted: raw });
      }

      await react(sock, from, "⏳", raw.key);
      const loading = await sock.sendMessage(from, { text: "⚡ *Crafting production Vibe-Coding prompt...*" }, { quoted: raw });

      try {
        const metaPrompt = 
          `You are an elite Prompt Engineer and Principal Vibe-Coding Architect.\n` +
          `A developer wants a production-ready, copy-pasteable prompt for the following request:\n\n` +
          `User Request: "${query}"\n\n` +
          `Generate a comprehensive, world-class prompt tailored for modern AI coding assistants (Cursor, Windsurf, Claude 3.7 Sonnet, ChatGPT, GitHub Copilot).\n\n` +
          `You MUST structure your response strictly into these sections:\n\n` +
          `📋 *AI PROMPT SPECIFICATION*\n\n` +
          `🎭 *ROLE:*\n` +
          `(Define the precise expert persona, seniority, architectural mindset, and domain specialization.)\n\n` +
          `🌐 *CONTEXT:*\n` +
          `(Define project environment, chosen tech stack, dependencies, database, state management, and end goal.)\n\n` +
          `🎯 *TASK:*\n` +
          `(Detail step-by-step implementation tasks, folder structure, API endpoints, logic flows, and exact deliverables.)\n\n` +
          `💡 *EXAMPLE & CONSTRAINTS:*\n` +
          `(Provide code snippet example or output schema, error handling rules, forbidden anti-patterns, and strict TypeScript/linting constraints.)\n\n` +
          `🚀 *VIBE-CODING EXECUTION TIPS:*\n` +
          `(Provide 2-3 high-leverage tips for feeding this prompt into Cursor/Windsurf/Claude Code for maximum execution speed.)`;

        const { text, provider, blocked } = await askAI(metaPrompt);

        if (blocked) {
          await react(sock, from, "🛡️", raw.key);
          return sock.sendMessage(from, { text }, { quoted: raw });
        }

        await react(sock, from, "⚡", raw.key);
        const header = `🤖 *Vibe-Coding Prompt Generator* _[via ${provider || "Nancy AI"}]_\n\n`;
        await sock.sendMessage(from, { text: header + text }, { quoted: raw });
        await sock.sendMessage(from, { delete: loading.key }).catch(() => {});
      } catch (err) {
        await react(sock, from, "❌", raw.key);
        await sock.sendMessage(from, { text: `❌ *Prompt Generation Failed:* ${err.message}`, edit: loading.key }, { quoted: raw });
      }
    }
  }
];
