// ─────────────────────────────────────────────────────────
//  Nancy Bot — Dynamic + Static Configuration Bridge
//  Reads botName, prefix, ownerNumber, autoRead, antiDelete
//  and .env variables dynamically with zero restart required.
// ─────────────────────────────────────────────────────────

require('dotenv').config();
const { getDynamicConfig } = require('./lib/runtimeConfig');

const config = {
    // ── Bot Identity (live getters from config.json + process.env) ──
    get BOT_NAME() { return getDynamicConfig().botName || process.env.BOT_NAME || 'Nancy-Bot'; },
    get BOT_NUMBER() { return process.env.BOT_NUMBER || '923121492602'; },
    set BOT_NUMBER(val) { process.env.BOT_NUMBER = String(val || ''); },
    get OWNER_NUMBER() { return getDynamicConfig().ownerNumber || process.env.OWNER_NUMBER || '923121492602'; },

    // ── Bot Behavior ─────────────────────────────────────
    get PREFIX() { return getDynamicConfig().prefix || process.env.PREFIX || process.env.BOT_PREFIX || '.'; },
    get AUTO_READ() { return Boolean(getDynamicConfig().autoRead); },
    get ANTI_DELETE() { return Boolean(getDynamicConfig().antiDelete); },
    get POWERED_BY() { return process.env.POWERED_BY || 'Mughal Dev'; },
    get THUMBNAIL_URL() { return process.env.THUMBNAIL_URL || ''; },

    // ── Welcome Message ───────────────────────────────────
    get WELCOME_MESSAGE() { return process.env.WELCOME_MESSAGE || 'Nancy Working Tyype .help to Conitnue.. Devil Sire'; },

    // ── API Keys (live getters from process.env) ─────────
    get OPENROUTER_API_KEY() { return process.env.OPENROUTER_API_KEY || ''; },
    get OPENAI_API_KEY() { return process.env.OPENAI_API_KEY || ''; },
    get GIFTED_API_KEY() { return process.env.GIFTED_API_KEY || 'gifted'; },
    get GIFTED_API_BASE() { return process.env.GIFTED_API_BASE || 'https://api.gifted.co.ke'; },
    get GEMINI_API_KEY() { return process.env.GEMINI_API_KEY || ''; },
    get GROQ_API_KEY() { return process.env.GROQ_API_KEY || ''; },
    get SMVD_KEY() { return process.env.SMVD_KEY || ''; },
    get SESSION_ID() { return process.env.SESSION_ID || ''; },

    // ── Session Config ───────────────────────────────────
    NANCY_SESSION_DIR: 'sessions/nancy_main',
    USER_SESSIONS_DIR: 'sessions',
    USER_DATABASES_DIR: 'databases',
    MASTER_DB_PATH: 'databases/master.db',

    // ── Expiry Defaults ──────────────────────────────────
    DEFAULT_EXPIRY_DAYS: 30,

    // ── Reconnect Config (exponential backoff) ───────────
    RECONNECT_BASE_MS: 2000,
    RECONNECT_MAX_MS: 60000,
    RECONNECT_MAX_TRIES: 10,
};

module.exports = config;
