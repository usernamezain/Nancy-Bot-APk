'use strict';

const fs = require('fs');
const path = require('path');

const SECRET_KEY_REGEX = /(KEY|TOKEN|SECRET|PASSWORD|SESSION|COOKIE|API)/i;
const VALID_KEY_REGEX = /^[A-Z0-9_]{1,64}$/;

const CORE_KEYS = new Set([
  'PREFIX',
  'BOT_PREFIX',
  'BOT_NAME',
  'BOT_NUMBER',
  'OWNER_NUMBER',
  'MODE',
  'AUTO_READ',
  'ANTI_DELETE',
  'POWERED_BY',
  'THUMBNAIL_URL',
  'WELCOME_MESSAGE',
  'SESSION_ID'
]);

const CRITICAL_KEYS = new Set([
  'OWNER_NUMBER',
  'BOT_NAME',
  'PREFIX',
  'BOT_PREFIX',
  'BOT_NUMBER',
  'SESSION_ID'
]);

const KNOWN_NANCY_ENV_KEYS = [
  'BOT_NAME',
  'PREFIX',
  'OWNER_NUMBER',
  'BOT_NUMBER',
  'MODE',
  'AUTO_READ',
  'ANTI_DELETE',
  'SESSION_ID',
  'POWERED_BY',
  'WELCOME_MESSAGE',
  'THUMBNAIL_URL',
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'OPENROUTER_API_KEY',
  'GROQ_API_KEY',
  'GIFTED_API_KEY',
  'GIFTED_API_BASE',
  'SMVD_KEY',
  'AHM7XMAKKI_API_BASE'
];

function isSecretKey(key) {
  return SECRET_KEY_REGEX.test(String(key || ''));
}

function isCriticalKey(key) {
  return CRITICAL_KEYS.has(String(key || '').toUpperCase());
}

function classifyVar(key, value) {
  const k = String(key || '').toUpperCase();
  if (isSecretKey(k)) return 'SECRET';
  const v = String(value || '').trim().toLowerCase();
  if (v === 'true' || v === 'false') return 'BOOLEAN';
  if (CORE_KEYS.has(k)) return 'CORE';
  return 'CUSTOM';
}

function maskLogValue(key, value) {
  return isSecretKey(key) ? '*** (masked)' : String(value || '');
}

function maskDisplayValue(key, value) {
  return isSecretKey(key) ? '••••••••' : String(value || '');
}

function normalizeKey(rawKey) {
  const upper = String(rawKey || '').trim().toUpperCase();
  if (!VALID_KEY_REGEX.test(upper)) {
    throw new Error(`Invalid variable key "${rawKey}". Use uppercase A-Z, 0-9, and _ only.`);
  }
  return upper;
}

function sanitizeSingleLineValue(rawVal) {
  return String(rawVal == null ? '' : rawVal).replace(/[\r\n]+/g, ' ');
}

function unquoteEnvValue(rawVal) {
  const trimmed = String(rawVal || '').trim();
  if (trimmed.length >= 2) {
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function formatEnvLineValue(value) {
  const clean = sanitizeSingleLineValue(value);
  if (/^\s|\s$|#/.test(clean)) {
    return `"${clean.replace(/"/g, '\\"')}"`;
  }
  return clean;
}

function resolveProjectPaths(projectDir) {
  const base = path.resolve(projectDir || path.join(__dirname, '..'));
  return {
    base,
    envPath: path.join(base, '.env'),
    bakPath: path.join(base, '.env.bak'),
    configPath: path.join(base, 'config.json'),
    settingsPath: path.join(base, 'settings.json')
  };
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (_) {}
  return fallback;
}

function detectBotEnvKeys(projectDir) {
  const base = path.resolve(projectDir || path.join(__dirname, '..'));
  const detected = new Set(KNOWN_NANCY_ENV_KEYS);
  const scanDirs = [base, path.join(base, 'lib'), path.join(base, 'plugins'), path.join(base, 'handler'), path.join(base, 'core')];
  const regex = /process\.env\.([A-Z][A-Z0-9_]*)/g;

  for (const dir of scanDirs) {
    if (!fs.existsSync(dir)) continue;
    let items = [];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const item of items) {
      const full = path.join(dir, item.name);
      if (item.isFile() && item.name.endsWith('.js')) {
        try {
          const text = fs.readFileSync(full, 'utf8');
          let match;
          while ((match = regex.exec(text)) !== null) {
            const k = match[1];
            if (!['LOCALAPPDATA', 'PROGRAMFILES'].includes(k)) {
              detected.add(k);
            }
          }
        } catch (_) {}
      } else if (item.isDirectory() && item.name !== 'node_modules' && item.name !== 'vault' && item.name !== 'sessions') {
        try {
          for (const sub of fs.readdirSync(full, { withFileTypes: true })) {
            if (sub.isFile() && sub.name.endsWith('.js')) {
              const text = fs.readFileSync(path.join(full, sub.name), 'utf8');
              let match;
              while ((match = regex.exec(text)) !== null) {
                const k = match[1];
                if (!['LOCALAPPDATA', 'PROGRAMFILES'].includes(k)) {
                  detected.add(k);
                }
              }
            }
          }
        } catch (_) {}
      }
    }
  }
  return Array.from(detected);
}

function buildDefaultEnvText(projectDir) {
  const { configPath, settingsPath } = resolveProjectPaths(projectDir);
  const cfg = readJsonSafe(configPath, {});
  const settings = readJsonSafe(settingsPath, {});
  const defaults = {
    BOT_NAME: cfg.botName || process.env.BOT_NAME || 'Nancy-Bot',
    PREFIX: cfg.prefix || process.env.PREFIX || process.env.BOT_PREFIX || '.',
    OWNER_NUMBER: cfg.ownerNumber || process.env.OWNER_NUMBER || '923121492602',
    BOT_NUMBER: process.env.BOT_NUMBER || '923121492602',
    MODE: settings.open_mode ? 'public' : (process.env.MODE || 'private'),
    AUTO_READ: String(Boolean(cfg.autoRead)),
    ANTI_DELETE: String(Boolean(cfg.antiDelete)),
    SESSION_ID: process.env.SESSION_ID || '',
    POWERED_BY: process.env.POWERED_BY || 'Mughal Dev',
    WELCOME_MESSAGE: process.env.WELCOME_MESSAGE || 'Nancy Working Type .help to Continue..',
    THUMBNAIL_URL: process.env.THUMBNAIL_URL || '',
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
    OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || '',
    GROQ_API_KEY: process.env.GROQ_API_KEY || '',
    GIFTED_API_KEY: process.env.GIFTED_API_KEY || 'gifted',
    GIFTED_API_BASE: process.env.GIFTED_API_BASE || 'https://api.gifted.co.ke',
    SMVD_KEY: process.env.SMVD_KEY || ''
  };

  const lines = [
    '# ── Nancy-Bot Live Environment Configuration ──',
    '# Managed dynamically by BotEngine & WhatsApp owner commands',
    '',
    '# Core Identity & Behavior',
    `BOT_NAME=${formatEnvLineValue(defaults.BOT_NAME)}`,
    `PREFIX=${formatEnvLineValue(defaults.PREFIX)}`,
    `OWNER_NUMBER=${formatEnvLineValue(defaults.OWNER_NUMBER)}`,
    `BOT_NUMBER=${formatEnvLineValue(defaults.BOT_NUMBER)}`,
    `MODE=${formatEnvLineValue(defaults.MODE)}`,
    `AUTO_READ=${defaults.AUTO_READ}`,
    `ANTI_DELETE=${defaults.ANTI_DELETE}`,
    `SESSION_ID=${formatEnvLineValue(defaults.SESSION_ID)}`,
    `POWERED_BY=${formatEnvLineValue(defaults.POWERED_BY)}`,
    `WELCOME_MESSAGE=${formatEnvLineValue(defaults.WELCOME_MESSAGE)}`,
    `THUMBNAIL_URL=${formatEnvLineValue(defaults.THUMBNAIL_URL)}`,
    '',
    '# AI & API Keys',
    `GEMINI_API_KEY=${formatEnvLineValue(defaults.GEMINI_API_KEY)}`,
    `OPENAI_API_KEY=${formatEnvLineValue(defaults.OPENAI_API_KEY)}`,
    `OPENROUTER_API_KEY=${formatEnvLineValue(defaults.OPENROUTER_API_KEY)}`,
    `GROQ_API_KEY=${formatEnvLineValue(defaults.GROQ_API_KEY)}`,
    `GIFTED_API_KEY=${formatEnvLineValue(defaults.GIFTED_API_KEY)}`,
    `GIFTED_API_BASE=${formatEnvLineValue(defaults.GIFTED_API_BASE)}`,
    `SMVD_KEY=${formatEnvLineValue(defaults.SMVD_KEY)}`
  ];

  const allDetected = detectBotEnvKeys(projectDir);
  const extras = allDetected.filter((k) => !Object.prototype.hasOwnProperty.call(defaults, k) && k !== 'BOT_PREFIX');
  if (extras.length > 0) {
    lines.push('', '# Detected Plugin Variables');
    for (const key of extras) {
      lines.push(`${key}=${formatEnvLineValue(process.env[key] || '')}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

function ensureEnvFile(projectDir) {
  const { envPath } = resolveProjectPaths(projectDir);
  if (!fs.existsSync(envPath)) {
    fs.writeFileSync(envPath, buildDefaultEnvText(projectDir), 'utf8');
  }
  return envPath;
}

function parseRawEnv(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const ast = [];
  const entries = [];
  const issues = [];
  const seenKeys = new Map();

  lines.forEach((rawLine, idx) => {
    const lineNumber = idx + 1;
    const trimmed = rawLine.trim();
    if (!trimmed) {
      ast.push({ type: 'blank', raw: rawLine, lineNumber });
      return;
    }
    if (trimmed.startsWith('#')) {
      ast.push({ type: 'comment', raw: rawLine, lineNumber });
      return;
    }

    const eqIdx = rawLine.indexOf('=');
    if (eqIdx === -1) {
      issues.push({
        lineNumber,
        lineText: rawLine,
        message: 'Missing "=" separator (expected KEY=VALUE)'
      });
      ast.push({ type: 'invalid', raw: rawLine, lineNumber });
      return;
    }

    const rawKey = rawLine.slice(0, eqIdx).trim();
    const upperKey = rawKey.toUpperCase();
    if (!VALID_KEY_REGEX.test(upperKey)) {
      issues.push({
        lineNumber,
        lineText: rawLine,
        message: `Invalid key "${rawKey}" (allowed: A-Z, 0-9, _)`
      });
      ast.push({ type: 'invalid', raw: rawLine, lineNumber });
      return;
    }

    const val = unquoteEnvValue(rawLine.slice(eqIdx + 1));
    if (seenKeys.has(upperKey)) {
      issues.push({
        lineNumber,
        lineText: rawLine,
        message: `Duplicate key "${upperKey}" overrides line ${seenKeys.get(upperKey)}`
      });
    }
    seenKeys.set(upperKey, lineNumber);

    const entry = {
      key: upperKey,
      value: val,
      category: classifyVar(upperKey, val),
      isSecret: isSecretKey(upperKey),
      isCritical: isCriticalKey(upperKey),
      lineNumber
    };
    entries.push(entry);
    ast.push({ type: 'pair', key: upperKey, value: val, raw: rawLine, lineNumber });
  });

  return { ast, entries, issues };
}

function getEnvSnapshot(projectDir) {
  const { envPath, bakPath } = resolveProjectPaths(projectDir);
  ensureEnvFile(projectDir);
  const raw = fs.readFileSync(envPath, 'utf8');
  const parsed = parseRawEnv(raw);
  return {
    entries: parsed.entries,
    raw,
    issues: parsed.issues,
    hasBackup: fs.existsSync(bakPath),
    detectedKeys: detectBotEnvKeys(projectDir)
  };
}

function writeBackupIfPresent(envPath, bakPath) {
  if (fs.existsSync(envPath)) {
    fs.copyFileSync(envPath, bakPath);
  }
}

function writeAtomic(filePath, content) {
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function syncToRuntimeAndConfig(projectDir, entries, removedKeys = []) {
  const { configPath, settingsPath } = resolveProjectPaths(projectDir);
  const map = new Map();
  for (const e of entries) {
    map.set(e.key, e.value);
    process.env[e.key] = e.value;
    if (e.key === 'PREFIX') {
      process.env.BOT_PREFIX = e.value;
    }
  }
  for (const removed of removedKeys) {
    delete process.env[removed];
    if (removed === 'PREFIX') {
      delete process.env.BOT_PREFIX;
    }
  }

  // Sync overlapping keys to config.json immediately
  if (fs.existsSync(configPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      let changed = false;
      if (map.has('BOT_NAME') && map.get('BOT_NAME')) {
        cfg.botName = map.get('BOT_NAME');
        changed = true;
      }
      if (map.has('PREFIX') && map.get('PREFIX')) {
        cfg.prefix = map.get('PREFIX');
        changed = true;
      } else if (map.has('BOT_PREFIX') && map.get('BOT_PREFIX')) {
        cfg.prefix = map.get('BOT_PREFIX');
        changed = true;
      }
      if (map.has('OWNER_NUMBER') && map.get('OWNER_NUMBER')) {
        cfg.ownerNumber = map.get('OWNER_NUMBER');
        changed = true;
      }
      if (map.has('AUTO_READ')) {
        cfg.autoRead = String(map.get('AUTO_READ')).trim().toLowerCase() === 'true';
        changed = true;
      }
      if (map.has('ANTI_DELETE')) {
        cfg.antiDelete = String(map.get('ANTI_DELETE')).trim().toLowerCase() === 'true';
        changed = true;
      }
      if (changed) {
        writeAtomic(configPath, JSON.stringify(cfg, null, 2));
      }
    } catch (_) {}
  }

  // Sync MODE -> settings.json.open_mode
  if (map.has('MODE') && fs.existsSync(settingsPath)) {
    try {
      const modeVal = String(map.get('MODE')).trim().toLowerCase();
      if (modeVal === 'public' || modeVal === 'private') {
        const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
        settings.open_mode = modeVal === 'public';
        writeAtomic(settingsPath, JSON.stringify(settings, null, 4));
      }
    } catch (_) {}
  }
}

function setEnvVar(projectDir, rawKey, rawValue) {
  const key = normalizeKey(rawKey);
  const value = sanitizeSingleLineValue(rawValue);
  const { envPath, bakPath } = resolveProjectPaths(projectDir);
  ensureEnvFile(projectDir);

  const raw = fs.readFileSync(envPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  let found = false;
  const updatedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) return line;
    const existingKey = line.slice(0, eqIdx).trim().toUpperCase();
    if (existingKey === key) {
      found = true;
      return `${key}=${formatEnvLineValue(value)}`;
    }
    return line;
  });

  if (!found) {
    if (updatedLines.length > 0 && updatedLines[updatedLines.length - 1].trim() === '') {
      updatedLines[updatedLines.length - 1] = `${key}=${formatEnvLineValue(value)}`;
    } else {
      updatedLines.push(`${key}=${formatEnvLineValue(value)}`);
    }
  }

  const nextRaw = updatedLines.join('\n').replace(/\n*$/, '\n');
  writeBackupIfPresent(envPath, bakPath);
  writeAtomic(envPath, nextRaw);

  const parsed = parseRawEnv(nextRaw);
  syncToRuntimeAndConfig(projectDir, parsed.entries);
  const updatedEntry = parsed.entries.find((e) => e.key === key);
  return {
    snapshot: {
      entries: parsed.entries,
      raw: nextRaw,
      issues: parsed.issues,
      hasBackup: fs.existsSync(bakPath),
      detectedKeys: detectBotEnvKeys(projectDir)
    },
    entry: updatedEntry
  };
}

function deleteEnvVar(projectDir, rawKey) {
  const key = normalizeKey(rawKey);
  const { envPath, bakPath } = resolveProjectPaths(projectDir);
  ensureEnvFile(projectDir);

  const raw = fs.readFileSync(envPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  let existed = false;
  const filteredLines = lines.filter((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return true;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) return true;
    const existingKey = line.slice(0, eqIdx).trim().toUpperCase();
    if (existingKey === key) {
      existed = true;
      return false;
    }
    return true;
  });

  const nextRaw = filteredLines.join('\n').replace(/\n*$/, '\n');
  if (existed) {
    writeBackupIfPresent(envPath, bakPath);
    writeAtomic(envPath, nextRaw);
  }

  const parsed = parseRawEnv(nextRaw);
  syncToRuntimeAndConfig(projectDir, parsed.entries, [key]);
  return {
    existed,
    snapshot: {
      entries: parsed.entries,
      raw: nextRaw,
      issues: parsed.issues,
      hasBackup: fs.existsSync(bakPath),
      detectedKeys: detectBotEnvKeys(projectDir)
    }
  };
}

function saveRawEnv(projectDir, rawText) {
  const { envPath, bakPath } = resolveProjectPaths(projectDir);
  ensureEnvFile(projectDir);

  const prev = parseRawEnv(fs.readFileSync(envPath, 'utf8'));
  const normalizedRaw = String(rawText || '').replace(/\r\n/g, '\n').replace(/\n*$/, '\n');
  const parsed = parseRawEnv(normalizedRaw);
  const hardErrors = parsed.issues.filter((iss) => !iss.message.startsWith('Duplicate key'));
  if (hardErrors.length > 0) {
    const first = hardErrors[0];
    const err = new Error(`Line ${first.lineNumber}: ${first.message}`);
    err.issues = parsed.issues;
    throw err;
  }

  const nextKeys = new Set(parsed.entries.map((e) => e.key));
  const removedKeys = prev.entries.map((e) => e.key).filter((k) => !nextKeys.has(k));

  writeBackupIfPresent(envPath, bakPath);
  writeAtomic(envPath, normalizedRaw);
  syncToRuntimeAndConfig(projectDir, parsed.entries, removedKeys);

  return {
    entries: parsed.entries,
    raw: normalizedRaw,
    issues: parsed.issues,
    hasBackup: fs.existsSync(bakPath),
    detectedKeys: detectBotEnvKeys(projectDir)
  };
}

function restoreEnvBackup(projectDir) {
  const { envPath, bakPath } = resolveProjectPaths(projectDir);
  if (!fs.existsSync(bakPath)) {
    throw new Error('No .env.bak backup found.');
  }
  const bakText = fs.readFileSync(bakPath, 'utf8');
  const prev = fs.existsSync(envPath) ? parseRawEnv(fs.readFileSync(envPath, 'utf8')) : { entries: [] };
  const next = parseRawEnv(bakText);
  const nextKeys = new Set(next.entries.map((e) => e.key));
  const removedKeys = prev.entries.map((e) => e.key).filter((k) => !nextKeys.has(k));

  writeAtomic(envPath, bakText);
  syncToRuntimeAndConfig(projectDir, next.entries, removedKeys);

  return {
    entries: next.entries,
    raw: bakText,
    issues: next.issues,
    hasBackup: fs.existsSync(bakPath),
    detectedKeys: detectBotEnvKeys(projectDir)
  };
}

function syncConfigJsonToEnv(projectDir, cfg) {
  if (!cfg) return;
  const { envPath } = resolveProjectPaths(projectDir);
  if (!fs.existsSync(envPath)) return;
  if (cfg.botName) setEnvVarNoBackup(projectDir, 'BOT_NAME', cfg.botName);
  if (cfg.prefix) setEnvVarNoBackup(projectDir, 'PREFIX', cfg.prefix);
  if (cfg.ownerNumber) setEnvVarNoBackup(projectDir, 'OWNER_NUMBER', cfg.ownerNumber);
  if (typeof cfg.autoRead === 'boolean') setEnvVarNoBackup(projectDir, 'AUTO_READ', String(cfg.autoRead));
  if (typeof cfg.antiDelete === 'boolean') setEnvVarNoBackup(projectDir, 'ANTI_DELETE', String(cfg.antiDelete));
}

function setEnvVarNoBackup(projectDir, key, value) {
  const { envPath } = resolveProjectPaths(projectDir);
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  let found = false;
  const nextLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) return line;
    if (line.slice(0, eqIdx).trim().toUpperCase() === key) {
      found = true;
      return `${key}=${formatEnvLineValue(value)}`;
    }
    return line;
  });
  if (!found) nextLines.push(`${key}=${formatEnvLineValue(value)}`);
  writeAtomic(envPath, nextLines.join('\n').replace(/\n*$/, '\n'));
  process.env[key] = String(value);
  if (key === 'PREFIX') process.env.BOT_PREFIX = String(value);
}

module.exports = {
  isSecretKey,
  isCriticalKey,
  classifyVar,
  maskLogValue,
  maskDisplayValue,
  normalizeKey,
  parseRawEnv,
  ensureEnvFile,
  getEnvSnapshot,
  setEnvVar,
  deleteEnvVar,
  saveRawEnv,
  restoreEnvBackup,
  syncConfigJsonToEnv,
  detectBotEnvKeys
};
