'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const VAULT_DIR = path.join(ROOT_DIR, 'vault');
const INDEX_PATH = path.join(VAULT_DIR, 'index.json');
const NOTES_SYNC_PATH = path.join(VAULT_DIR, 'notes_sync.json');
const KEY_PATH = path.join(VAULT_DIR, '.node_vault.key');

const BUCKET_DIRS = {
  view_once: path.join(VAULT_DIR, 'view_once'),
  deleted: path.join(VAULT_DIR, 'deleted'),
  saved_media: path.join(VAULT_DIR, 'saved_media'),
  notes: path.join(VAULT_DIR, 'notes')
};

function ensureVaultLayout() {
  fs.mkdirSync(VAULT_DIR, { recursive: true });
  const nomediaPath = path.join(VAULT_DIR, '.nomedia');
  if (!fs.existsSync(nomediaPath)) {
    fs.writeFileSync(nomediaPath, '', 'utf8');
  }
  for (const dir of Object.values(BUCKET_DIRS)) {
    fs.mkdirSync(dir, { recursive: true });
    const subNomedia = path.join(dir, '.nomedia');
    if (!fs.existsSync(subNomedia)) {
      fs.writeFileSync(subNomedia, '', 'utf8');
    }
  }
}

function getOrCreateNodeVaultKey() {
  ensureVaultLayout();
  if (fs.existsSync(KEY_PATH)) {
    return Buffer.from(fs.readFileSync(KEY_PATH, 'utf8').trim(), 'hex');
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_PATH, key.toString('hex'), { mode: 0o600 });
  return key;
}

function encryptNodeGcm(plainBuffer) {
  const key = getOrCreateNodeVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Format: [IV (12B) | ciphertext | GCM tag (16B)] matches javax.crypto AES/GCM/NoPadding
  return Buffer.concat([iv, enc, tag]);
}

function readJsonArray(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (_) {}
  return [];
}

function writeJsonArray(filePath, arr) {
  ensureVaultLayout();
  fs.writeFileSync(filePath, JSON.stringify(arr, null, 2), 'utf8');
}

function postToLocalBridge(endpoint, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3000,
        path: endpoint,
        method: 'POST',
        timeout: 4000,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        }
      },
      (res) => {
        let out = '';
        res.on('data', (c) => (out += c));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(out));
            } catch {
              resolve({ ok: true });
            }
          } else {
            reject(new Error(`Bridge HTTP ${res.statusCode}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Bridge timeout'));
    });
    req.write(body);
    req.end();
  });
}

function getLocalBridge(endpoint) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port: 3000,
        path: endpoint,
        timeout: 3000
      },
      (res) => {
        let out = '';
        res.on('data', (c) => (out += c));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(out));
            } catch (e) {
              reject(e);
            }
          } else {
            reject(new Error(`Bridge HTTP ${res.statusCode}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Bridge timeout')));
  });
}

/**
 * Ingest any captured View-Once, Deleted message, Saved Media, or Note into the Encrypted Vault.
 */
async function ingestVaultItem(payload) {
  ensureVaultLayout();
  const normalized = {
    id: payload.id || crypto.randomUUID(),
    bucket: payload.bucket || 'saved_media',
    mediaType: payload.mediaType || 'text',
    sender: payload.sender || '',
    senderName: payload.senderName || '',
    deletedBy: payload.deletedBy || '',
    chatId: payload.chatId || '',
    chatName: payload.chatName || '',
    title: payload.title || '',
    caption: payload.caption || '',
    text: payload.text || '',
    quotedText: payload.quotedText || '',
    fileName: payload.fileName || '',
    mimeType: payload.mimeType || '',
    timestamp: payload.timestamp || Date.now(),
    dataBase64: payload.dataBase64 || ''
  };

  try {
    return await postToLocalBridge('/api/vault/ingest', normalized);
  } catch (_) {
    // Fallback offline AES-256-GCM encryption directly inside vault/
    const bucketKey = BUCKET_DIRS[normalized.bucket] ? normalized.bucket : 'saved_media';
    let targetDir = BUCKET_DIRS[bucketKey];
    if (bucketKey === 'saved_media' && normalized.mediaType && normalized.mediaType !== 'text') {
      targetDir = path.join(targetDir, normalized.mediaType);
      fs.mkdirSync(targetDir, { recursive: true });
    }

    let encryptedPath = '';
    let plainSize = 0;
    const rawBuf = normalized.dataBase64
      ? Buffer.from(normalized.dataBase64, 'base64')
      : Buffer.from(normalized.text || normalized.caption || '', 'utf8');

    if (rawBuf.length > 0) {
      plainSize = rawBuf.length;
      const encBuf = encryptNodeGcm(rawBuf);
      const outPath = path.join(targetDir, `${normalized.id}.enc`);
      fs.writeFileSync(outPath, encBuf);
      encryptedPath = path.relative(VAULT_DIR, outPath);
    }

    const meta = {
      id: normalized.id,
      bucket: bucketKey,
      mediaType: normalized.mediaType,
      sender: normalized.sender,
      senderName: normalized.senderName,
      deletedBy: normalized.deletedBy,
      chatId: normalized.chatId,
      chatName: normalized.chatName,
      title: normalized.title,
      caption: normalized.caption,
      text: normalized.text,
      quotedText: normalized.quotedText,
      fileName: normalized.fileName,
      mimeType: normalized.mimeType,
      timestamp: normalized.timestamp,
      encryptedRelPath: encryptedPath,
      encScheme: 'node-gcm',
      sizeBytes: plainSize
    };

    const index = readJsonArray(INDEX_PATH);
    index.unshift(meta);
    writeJsonArray(INDEX_PATH, index);
    return { ok: true, item: meta };
  }
}

async function syncNoteFromChat({ id, title, content, sender, chatId, chatName, tags }) {
  ensureVaultLayout();
  const cleanTitle = String(title || '').trim();
  const cleanContent = String(content || '').trim();
  const entry = {
    id: id || crypto.randomUUID(),
    title: cleanTitle || 'Saved Message',
    content: cleanContent,
    sender: sender || '',
    chatId: chatId || '',
    chatName: chatName || '',
    tags: Array.isArray(tags) ? tags : ['whatsapp'],
    updatedAt: Date.now()
  };

  const syncList = readJsonArray(NOTES_SYNC_PATH).filter(
    (n) => (n.title || '').toLowerCase() !== entry.title.toLowerCase()
  );
  syncList.unshift(entry);
  writeJsonArray(NOTES_SYNC_PATH, syncList);

  return ingestVaultItem({
    id: entry.id,
    bucket: 'notes',
    mediaType: 'note',
    title: entry.title,
    text: entry.content,
    sender: entry.sender,
    chatId: entry.chatId,
    chatName: entry.chatName,
    timestamp: entry.updatedAt
  });
}

async function listNotes() {
  try {
    const res = await getLocalBridge('/api/vault/notes');
    if (Array.isArray(res.notes)) return res.notes;
  } catch (_) {}
  return readJsonArray(NOTES_SYNC_PATH);
}

async function getNote(title) {
  const list = await listNotes();
  const q = String(title || '').trim().toLowerCase();
  return list.find((n) => (n.title || '').toLowerCase() === q) || null;
}

async function deleteNote(title) {
  const q = String(title || '').trim().toLowerCase();
  const current = readJsonArray(NOTES_SYNC_PATH);
  const target = current.find((n) => (n.title || '').toLowerCase() === q);
  writeJsonArray(
    NOTES_SYNC_PATH,
    current.filter((n) => (n.title || '').toLowerCase() !== q)
  );
  if (target?.id) {
    try {
      await postToLocalBridge('/api/vault/ingest', { action: 'delete_note', id: target.id, title });
    } catch (_) {}
  }
  return Boolean(target);
}

module.exports = {
  VAULT_DIR,
  ensureVaultLayout,
  ingestVaultItem,
  syncNoteFromChat,
  listNotes,
  getNote,
  deleteNote
};
