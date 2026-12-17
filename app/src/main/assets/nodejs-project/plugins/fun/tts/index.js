// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — AI Text-to-Speech (TTS) Plugin
//  Uses AHM7xMakki API (580+ voices, premium quality) with fallback engines.
//  Commands: .tts, .speech, .speak, .voice, .say
//  Usage:
//    .tts <text>                      → speak text (default: Brian Multilingual)
//    .tts <text> --voice <name|index> → pick a voice from the 580+ catalog
//    .tts <text> --pitch <val>        → adjust pitch (default: 1.0)
//    .tts <text> --rate <val>         → adjust speed rate (default: 1.0)
//    .tts <text> --lang <lang>        → use Google TTS with language code
//    .tts voices                      → list popular voices & search guide
//    .tts voices <query>              → search the 580+ voice catalog
//    .tts langs                       → list supported Google TTS languages
// ─────────────────────────────────────────────────────────────────────────────

const axios = require('axios');
const makki = require('../../../lib/makki');

// ── Fallback Voice Catalogues (for when Makki API is unreachable) ──────────────
const TIKTOK_VOICES = {
  'ghostface':       { id: 'en_us_ghostface',       label: '👻 Ghostface',        lang: 'en' },
  'chewbacca':       { id: 'en_us_c3po',            label: '🤖 C3PO',             lang: 'en' },
  'stitch':          { id: 'en_us_stitch',           label: '👾 Stitch',           lang: 'en' },
  'narrator':        { id: 'en_male_narration',      label: '🎙️ Narrator (Male)',   lang: 'en' },
  'emotional':       { id: 'en_female_emotional',    label: '💝 Emotional (Female)',lang: 'en' },
  'andy':            { id: 'en_male_funny',          label: '😂 Andy (Funny)',      lang: 'en' },
  'calm':            { id: 'en_male_calmly',         label: '😌 Calm (Male)',       lang: 'en' },
  'serious':         { id: 'en_male_matter_of_fact', label: '📋 Serious (Male)',    lang: 'en' },
  'sunshine':        { id: 'en_female_ht_f08_halloween', label: '🎃 Halloween',    lang: 'en' },
  'metro':           { id: 'en_male_m03_lobby',      label: '🏢 Metro (Male)',      lang: 'en' },
  'aria':            { id: 'en_us_001',              label: '💁 Aria (Female)',     lang: 'en' },
  'joey':            { id: 'en_us_006',              label: '🧑 Joey (Male)',       lang: 'en' },
  'professor':       { id: 'en_male_wizard',         label: '🧙 Professor (Male)', lang: 'en' },
  'uk':              { id: 'en_uk_001',              label: '🇬🇧 British (Female)', lang: 'en' },
  'uk-male':         { id: 'en_uk_003',              label: '🇬🇧 British (Male)',   lang: 'en' },
  'aussie':          { id: 'en_au_001',              label: '🇦🇺 Australian',       lang: 'en' },
  'french':          { id: 'fr_001',                 label: '🇫🇷 French (Male)',    lang: 'fr' },
  'french-f':        { id: 'fr_002',                 label: '🇫🇷 French (Female)',  lang: 'fr' },
  'german':          { id: 'de_001',                 label: '🇩🇪 German (Female)',  lang: 'de' },
  'german-m':        { id: 'de_002',                 label: '🇩🇪 German (Male)',    lang: 'de' },
  'spanish':         { id: 'es_002',                 label: '🇪🇸 Spanish (Male)',   lang: 'es' },
  'spanish-mx':      { id: 'es_mx_002',              label: '🇲🇽 Mexican Spanish', lang: 'es' },
  'portuguese':      { id: 'pt_001',                 label: '🇧🇷 Portuguese',       lang: 'pt' },
  'brazilian':       { id: 'pt_br_001',              label: '🇧🇷 Brazilian',        lang: 'pt' },
  'italian':         { id: 'it_male_m18',            label: '🇮🇹 Italian (Male)',   lang: 'it' },
  'korean':          { id: 'kr_001',                 label: '🇰🇷 Korean (Female)', lang: 'ko' },
  'korean-m':        { id: 'kr_002',                 label: '🇰🇷 Korean (Male)',    lang: 'ko' },
  'japanese':        { id: 'jp_001',                 label: '🇯🇵 Japanese',         lang: 'ja' },
  'japanese-f':      { id: 'jp_006',                 label: '🇯🇵 Japanese (Female)',lang: 'ja' },
  'indonesian':      { id: 'id_001',                 label: '🇮🇩 Indonesian',       lang: 'id' },
};

const GOOGLE_LANGS = {
  'en': '🇺🇸 English',
  'ur': '🇵🇰 Urdu',
  'ar': '🇸🇦 Arabic',
  'hi': '🇮🇳 Hindi',
  'fr': '🇫🇷 French',
  'de': '🇩🇪 German',
  'es': '🇪🇸 Spanish',
  'it': '🇮🇹 Italian',
  'ja': '🇯🇵 Japanese',
  'ko': '🇰🇷 Korean',
  'pt': '🇧🇷 Portuguese',
  'ru': '🇷🇺 Russian',
  'tr': '🇹🇷 Turkish',
  'nl': '🇳🇱 Dutch',
  'pl': '🇵🇱 Polish',
  'id': '🇮🇩 Indonesian',
  'zh-CN': '🇨🇳 Chinese (Simplified)',
  'zh-TW': '🇹🇼 Chinese (Traditional)',
  'th': '🇹🇭 Thai',
  'vi': '🇻🇳 Vietnamese',
  'bn': '🇧🇩 Bengali',
  'fa': '🇮🇷 Persian',
  'pa': '🇵🇰 Punjabi',
  'sw': '🌍 Swahili',
};

const TIKTOK_TTS_API = 'https://tiktok-tts.weilnet.workers.dev/api/generation';
const GOOGLE_TTS_BASE = 'https://translate.google.com/translate_tts';

// ── Helpers ──────────────────────────────────────────────────────────────────

function splitText(text, maxLen = 200) {
  const words = text.split(' ');
  const chunks = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxLen) {
      if (current) chunks.push(current.trim());
      current = word;
    } else {
      current = (current + ' ' + word).trim();
    }
  }
  if (current) chunks.push(current.trim());
  return chunks;
}

async function ttsViaTikTok(text, voiceId) {
  const chunks = splitText(text, 200);
  const buffers = [];
  for (const chunk of chunks) {
    const resp = await axios.post(TIKTOK_TTS_API, {
      text: chunk,
      voice: voiceId
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'NancyBot/1.0' }
    });
    if (!resp.data?.success || !resp.data?.data) {
      throw new Error(`TikTok TTS chunk failed: ${JSON.stringify(resp.data)}`);
    }
    buffers.push(Buffer.from(resp.data.data, 'base64'));
  }
  return Buffer.concat(buffers);
}

async function ttsViaGoogle(text, lang = 'en') {
  const chunks = splitText(text, 200);
  const buffers = [];
  for (const chunk of chunks) {
    const url = `${GOOGLE_TTS_BASE}?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(chunk)}`;
    const resp = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 15000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; GoogleBot/2.1)',
        'Referer': 'https://translate.google.com',
        'Accept': 'audio/mpeg, */*'
      }
    });
    if (resp.status !== 200 || !resp.data || resp.data.length < 100) {
      throw new Error(`Google TTS failed for lang=${lang}`);
    }
    buffers.push(Buffer.from(resp.data));
  }
  return Buffer.concat(buffers);
}

function parseArgs(args) {
  const flags = {
    pitch: 1.0,
    rate: 1.0
  };
  const textParts = [];
  let i = 0;
  while (i < args.length) {
    if (args[i] === '--voice' && args[i + 1]) {
      flags.voice = args[++i];
    } else if (args[i] === '--lang' && args[i + 1]) {
      flags.lang = args[++i].toLowerCase();
    } else if (args[i] === '--pitch' && args[i + 1]) {
      const p = parseFloat(args[++i]);
      if (!isNaN(p)) flags.pitch = p;
    } else if (args[i] === '--rate' && args[i + 1]) {
      const r = parseFloat(args[++i]);
      if (!isNaN(r)) flags.rate = r;
    } else {
      textParts.push(args[i]);
    }
    i++;
  }
  return { text: textParts.join(' '), flags };
}

module.exports = {
  name: 'tts',
  aliases: ['speech', 'speak', 'voice', 'say'],
  category: 'fun',
  description: 'Convert text to AI-generated speech. 580+ voices, full control over speed & pitch.',
  usage: '.tts <text> [--voice <index|name>] [--pitch <val>] [--rate <val>] [--lang <lang>]',
  example: '.tts Hello world --voice 2 --pitch 1.1 --rate 1.0',

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const react = async (emoji) =>
      sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});

    // ── Help: .tts (no args) ─────────────────────────────────────────────────
    if (args.length === 0) {
      const helpText =
        `*🎙️ AI TEXT-TO-SPEECH*\n\n` +
        `*Usage:*\n` +
        `• \`.tts <text>\` — Speak with default voice\n` +
        `• \`.tts <text> --voice <index|name>\` — Select voice (1-583 or name)\n` +
        `• \`.tts <text> --pitch <val>\` — Voice pitch (default: 1.0)\n` +
        `• \`.tts <text> --rate <val>\` — Voice speed rate (default: 1.0)\n` +
        `• \`.tts <text> --lang <code>\` — Use Google TTS (multilingual)\n` +
        `• \`.tts voices\` — Search voice catalog\n` +
        `• \`.tts voices <query>\` — Search catalog (e.g., \`.tts voices male\`)\n` +
        `• \`.tts langs\` — List Google TTS language codes\n\n` +
        `*Examples:*\n` +
        `\`.tts Hello there! --voice 2 --rate 0.9\`\n` +
        `\`.tts مرحبا يا نانسي --lang ar\`\n\n` +
        `_Default voice: Brian Multilingual (Index 3)_`;
      return sock.sendMessage(from, { text: helpText }, { quoted: raw });
    }

    // ── Voice Catalog Search: .tts voices [query] ─────────────────────────────
    if (args[0].toLowerCase() === 'voices') {
      await react('⏳');
      try {
        const voices = await makki.getVoices();
        const query = args.slice(1).join(' ').toLowerCase().trim();

        if (!query) {
          // Show popular/sample voices
          const sampleList = voices.slice(0, 15)
            .map(v => `• *[${v.index}]* \`${v.name}\` (${v.gender} | ${v.language} | ${v.country})`)
            .join('\n');
          const text =
            `*🎙️ PREMIUM AI VOICE CATALOG (580+ Voices)*\n\n` +
            `${sampleList}\n\n` +
            `_...and 560+ more voices!_\n\n` +
            `🔎 *To search voices:* \`.tts voices <query>\` (e.g., \`.tts voices female\`, \`.tts voices urdu\`, \`.tts voices spanish\`)`;
          await react('✅');
          return sock.sendMessage(from, { text }, { quoted: raw });
        } else {
          // Search catalog
          const matches = voices.filter(v => 
            v.name.toLowerCase().includes(query) ||
            v.language.toLowerCase().includes(query) ||
            v.country.toLowerCase().includes(query) ||
            v.gender.toLowerCase().includes(query)
          );

          if (matches.length === 0) {
            await react('❌');
            return sock.sendMessage(from, { text: `❌ No voices found matching \`${query}\`.` }, { quoted: raw });
          }

          const matchedList = matches.slice(0, 30)
            .map(v => `• *[${v.index}]* \`${v.name}\` (${v.gender} | ${v.language})`)
            .join('\n');
          const countStr = matches.length > 30 ? `Showing first 30 of ${matches.length} matches:` : `Found ${matches.length} matches:`;
          const text =
            `*🎙️ VOICE SEARCH RESULTS FOR: "${query}"*\n\n` +
            `_${countStr}_\n` +
            `${matchedList}\n\n` +
            `💡 *To use:* \`.tts <text> --voice <index>\` (e.g. \`.tts Hello --voice ${matches[0].index}\`)`;
          await react('✅');
          return sock.sendMessage(from, { text }, { quoted: raw });
        }
      } catch (err) {
        console.error('[TTS Voices] Error:', err.message);
        await react('❌');
        return sock.sendMessage(from, { text: `❌ Failed to fetch voice catalog: ${err.message}` }, { quoted: raw });
      }
    }

    // ── Language list ────────────────────────────────────────────────────────
    if (args[0].toLowerCase() === 'langs') {
      const langList = Object.entries(GOOGLE_LANGS)
        .map(([code, name]) => `• \`--lang ${code}\` → ${name}`)
        .join('\n');
      const text =
        `*🌍 GOOGLE TTS LANGUAGES*\n\n` +
        `${langList}\n\n` +
        `_Usage: \`.tts مرحبا --lang ar\`_`;
      return sock.sendMessage(from, { text }, { quoted: raw });
    }

    // ── Parse speech request ─────────────────────────────────────────────────
    const { text, flags } = parseArgs(args);

    if (!text || text.trim().length === 0) {
      return sock.sendMessage(from, {
        text: `❌ Please provide text to speak.\n\n*Usage:* \`.tts <text>\`\n*Example:* \`.tts Hello World --voice 2\``
      }, { quoted: raw });
    }

    if (text.length > 2000) {
      return sock.sendMessage(from, {
        text: `❌ Text too long! Maximum 2000 characters. Your text: ${text.length} chars.`
      }, { quoted: raw });
    }

    // ── Show loading status ──────────────────────────────────────────────────
    await react('🎙️');
    const loadingMsg = await sock.sendMessage(from, {
      text: `🎙️ *Generating AI speech...*\n_Processing ${text.length} characters_`
    }, { quoted: raw });

    let audioBuffer;
    let engineUsed = 'AHM7xMakki Premium AI';
    let voiceLabel = 'Brian Multilingual (Index 3)';

    try {
      // ── Path 1: --lang flag → use Google TTS ───────────────────────────────
      if (flags.lang) {
        const lang = flags.lang;
        if (!GOOGLE_LANGS[lang]) {
          await sock.sendMessage(from, {
            text: `❌ Unknown language code: \`${lang}\`\nSee \`.tts langs\` for the full list.`,
            edit: loadingMsg.key
          });
          return await react('❌');
        }
        await sock.sendMessage(from, {
          text: `🌍 *Generating ${GOOGLE_LANGS[lang]} speech...*`,
          edit: loadingMsg.key
        });
        audioBuffer = await ttsViaGoogle(text, lang);
        engineUsed = 'Google TTS';
        voiceLabel = `${GOOGLE_LANGS[lang]}`;

      // ── Path 2: Makki API ──────────────────────────────────────────────────
      } else {
        let selectedIndex = 3; // default: Brian Multilingual

        try {
          const voices = await makki.getVoices();
          
          if (flags.voice) {
            const vQuery = flags.voice.toLowerCase().trim();
            const indexNum = parseInt(vQuery, 10);
            
            if (!isNaN(indexNum)) {
              const found = voices.find(v => v.index === indexNum);
              if (found) {
                selectedIndex = found.index;
                voiceLabel = `${found.name} (Index ${found.index})`;
              }
            } else {
              // search by name
              const found = voices.find(v => v.name.toLowerCase().includes(vQuery));
              if (found) {
                selectedIndex = found.index;
                voiceLabel = `${found.name} (Index ${found.index})`;
              }
            }
          }

          await sock.sendMessage(from, {
            text: `🎙️ *Synthesizing using premium voice:* _${voiceLabel}_...`,
            edit: loadingMsg.key
          });

          audioBuffer = await makki.generateSpeech(text, selectedIndex, flags.pitch, flags.rate);

        } catch (err) {
          console.warn('[TTS] Makki API error, attempting fallback to TikTok TTS:', err.message);
          
          // Fallback to TikTok TTS
          let fallbackVoiceId = 'en_male_narration';
          let fallbackLabel = '🎙️ Narrator (Male)';
          
          if (flags.voice && TIKTOK_VOICES[flags.voice.toLowerCase()]) {
            const entry = TIKTOK_VOICES[flags.voice.toLowerCase()];
            fallbackVoiceId = entry.id;
            fallbackLabel = entry.label;
          }

          await sock.sendMessage(from, {
            text: `⚠️ *Makki API unavailable. Falling back to TikTok engine...*`,
            edit: loadingMsg.key
          });

          audioBuffer = await ttsViaTikTok(text, fallbackVoiceId);
          engineUsed = 'TikTok AI (Fallback)';
          voiceLabel = fallbackLabel;
        }
      }

      // ── Validate buffer ────────────────────────────────────────────────────
      if (!audioBuffer || audioBuffer.length < 200) {
        throw new Error('Audio buffer too small — generation may have failed.');
      }

      // ── Edit loading → success ─────────────────────────────────────────────
      await sock.sendMessage(from, {
        text: `✅ *Speech ready!* Sending audio...`,
        edit: loadingMsg.key
      });

      // ── Send audio ─────────────────────────────────────────────────────────
      await sock.sendMessage(from, {
        audio: audioBuffer,
        mimetype: 'audio/mpeg',
        ptt: false
      }, { quoted: raw });

      // ── Final reaction + info ──────────────────────────────────────────────
      await react('✅');
      await sock.sendMessage(from, {
        text:
          `🎙️ *TTS Complete*\n` +
          `🔊 *Voice:* ${voiceLabel}\n` +
          `⚙️ *Engine:* ${engineUsed}\n` +
          `📝 *Length:* ${text.length} chars\n\n` +
          `_Try \`.tts voices\` to search 580+ premium AI voices_`
      }, { quoted: raw });

      // Delete loading msg
      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});

    } catch (err) {
      console.error('[TTS] Error:', err.message);
      await react('❌');
      await sock.sendMessage(from, {
        text:
          `❌ *TTS Failed*\n\n` +
          `_${err.message}_\n\n` +
          `*Tips:*\n` +
          `• Try \`.tts ${text} --lang en\` for Google TTS\n` +
          `• Or list voices: \`.tts voices\``,
        edit: loadingMsg.key
      });
    }
  }
};
