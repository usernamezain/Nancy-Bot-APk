'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { installPackage, removePackage } = require('./package-installer');
const { loadAllPlugins, listLoadedPlugins } = require('./core/PluginLoader');
const vaultBridge = require('./lib/vaultBridge');
const envManager = require('./lib/envManager');

function dirBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirBytes(p);
    else if (entry.isFile()) total += fs.statSync(p).size;
  }
  return total;
}

function startBridgeServer(projectDir, authState, handlers) {
  const configPath = path.join(projectDir, 'config.json');
  const pkgPath = path.join(projectDir, 'package.json');
  const nodeModulesDir = path.join(projectDir, 'node_modules');
  const vaultDir = path.join(projectDir, 'vault');
  const wsClients = new Set();
  const startTime = Date.now();

  function formatTs() {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  }

  function sendWsFrame(socket, text) {
    const payload = Buffer.from(text, 'utf8');
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x81, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x81;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    socket.write(Buffer.concat([header, payload]));
  }

  function broadcastLog(level, tag, msg) {
    const frame = JSON.stringify({
      ts: formatTs(),
      level,
      tag: tag || 'Nancy-Bot',
      msg
    });
    for (const socket of wsClients) {
      if (!socket.destroyed) sendWsFrame(socket, frame);
    }
  }

  function readJson(p, fallback) {
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return fallback;
    }
  }

  function readBody(req) {
    return new Promise((resolve) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => resolve(body));
    });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    const url = (req.url || '/').split('?')[0];

    if (req.method === 'GET' && url === '/api/status') {
      const cfg = readJson(configPath, {});
      const mem = process.memoryUsage();
      return res.end(JSON.stringify({
        engineRunning: true,
        whatsappConnected: authState.state === 'open',
        whatsappStatusLabel: authState.state,
        uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
        ramMb: Math.round(mem.rss / (1024 * 1024)),
        botName: cfg.botName || 'Nancy-Bot'
      }));
    }

    if (req.method === 'GET' && url === '/api/config') {
      return res.end(JSON.stringify(readJson(configPath, {})));
    }

    if (req.method === 'POST' && url === '/api/config') {
      const body = await readBody(req);
      try {
        const parsed = JSON.parse(body);
        fs.writeFileSync(configPath, JSON.stringify(parsed, null, 2), 'utf8');
        envManager.syncConfigJsonToEnv(projectDir, parsed);
        broadcastLog('INFO', 'Nancy-Bot', `config.json updated (${parsed.botName || 'Nancy-Bot'}, prefix '${parsed.prefix || '.'}')`);
        res.end(JSON.stringify({ ok: true, config: parsed }));
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }

    if (req.method === 'GET' && url === '/api/env') {
      try {
        const snap = envManager.getEnvSnapshot(projectDir);
        return res.end(JSON.stringify({ ok: true, ...snap }));
      } catch (e) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    if (req.method === 'POST' && url === '/api/env') {
      const body = await readBody(req);
      try {
        const { key, value } = JSON.parse(body);
        const result = envManager.setEnvVar(projectDir, key, value == null ? '' : value);
        const masked = envManager.maskLogValue(result.entry.key, result.entry.value);
        broadcastLog('ENV', 'ENV', `UPDATED ${result.entry.key}=${masked}`);
        return res.end(JSON.stringify({ ok: true, entry: result.entry, ...result.snapshot }));
      } catch (e) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    if (req.method === 'POST' && url === '/api/env/raw') {
      const body = await readBody(req);
      try {
        const { raw } = JSON.parse(body);
        const snap = envManager.saveRawEnv(projectDir, raw);
        broadcastLog('ENV', 'ENV', `UPDATED .env raw (${snap.entries.length} vars, secrets masked)`);
        return res.end(JSON.stringify({ ok: true, ...snap }));
      } catch (e) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message, issues: e.issues || [] }));
      }
    }

    if (req.method === 'POST' && url === '/api/env/restore') {
      try {
        const snap = envManager.restoreEnvBackup(projectDir);
        broadcastLog('ENV', 'ENV', `RESTORED .env from .env.bak (${snap.entries.length} vars)`);
        return res.end(JSON.stringify({ ok: true, ...snap }));
      } catch (e) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    if (req.method === 'DELETE' && url.startsWith('/api/env/')) {
      try {
        const rawKey = decodeURIComponent(url.replace('/api/env/', ''));
        const key = envManager.normalizeKey(rawKey);
        const resDel = envManager.deleteEnvVar(projectDir, key);
        broadcastLog('ENV', 'ENV', `DELETED ${key}`);
        return res.end(JSON.stringify({ ok: true, existed: resDel.existed, ...resDel.snapshot }));
      } catch (e) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    if (req.method === 'GET' && url === '/api/auth/status') {
      return res.end(JSON.stringify({
        state: authState.state || 'disconnected',
        qr: authState.qr || '',
        pairingCode: authState.pairingCode || '',
        error: authState.error || ''
      }));
    }

    if (req.method === 'POST' && url === '/api/auth/update') {
      const body = await readBody(req);
      try {
        const parsed = JSON.parse(body || '{}');
        if (typeof parsed.state === 'string' && parsed.state.trim()) {
          authState.state = parsed.state.trim();
        }
        if (Object.prototype.hasOwnProperty.call(parsed, 'qr')) {
          authState.qr = parsed.qr || '';
        }
        if (Object.prototype.hasOwnProperty.call(parsed, 'pairingCode')) {
          authState.pairingCode = parsed.pairingCode || '';
        }
        authState.error = typeof parsed.error === 'string' ? parsed.error : '';
        return res.end(JSON.stringify({
          ok: true,
          state: authState.state,
          qr: authState.qr || '',
          pairingCode: authState.pairingCode || '',
          error: authState.error || ''
        }));
      } catch (e) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    if (req.method === 'POST' && url === '/api/auth/qr') {
      try {
        if (!handlers || typeof handlers.requestQr !== 'function') {
          throw new Error('Baileys QR handler unavailable');
        }
        const result = await handlers.requestQr();
        return res.end(JSON.stringify({
          ok: true,
          state: result.state || authState.state,
          qr: result.qr || authState.qr || ''
        }));
      } catch (e) {
        res.statusCode = 503;
        return res.end(JSON.stringify({ ok: false, state: authState.state, error: e.message }));
      }
    }

    if (req.method === 'POST' && url === '/api/auth/pair') {
      const body = await readBody(req);
      try {
        const { phoneNumber } = JSON.parse(body);
        const code = await handlers.requestPairingCode(phoneNumber);
        res.end(JSON.stringify({ ok: true, pairingCode: code, state: authState.state }));
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }

    if (req.method === 'POST' && url === '/api/auth/disconnect') {
      try {
        if (handlers && typeof handlers.disconnect === 'function') {
          await handlers.disconnect();
        } else {
          authState.state = 'disconnected';
          authState.qr = '';
          authState.pairingCode = '';
          authState.error = '';
        }
        return res.end(JSON.stringify({ ok: true, state: authState.state }));
      } catch (e) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    if (req.method === 'GET' && url === '/api/plugins') {
      return res.end(JSON.stringify({ plugins: listLoadedPlugins() }));
    }

    if (req.method === 'POST' && url === '/api/plugins/reload') {
      try {
        await loadAllPlugins();
        const loaded = listLoadedPlugins();
        broadcastLog('PLUGIN', 'PluginLoader', `Hot-reloaded ${loaded.length} modular plugin(s) from plugins/ & commands/`);
        res.end(JSON.stringify({ ok: true, count: loaded.length }));
      } catch (e) {
        res.statusCode = 500;
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }

    if (req.method === 'GET' && url === '/api/vault/items') {
      const items = readJson(path.join(vaultDir, 'index.json'), []);
      return res.end(JSON.stringify({ items }));
    }

    if (req.method === 'POST' && url === '/api/vault/ingest') {
      const body = await readBody(req);
      try {
        const payload = JSON.parse(body);
        const result = await vaultBridge.ingestVaultItem(payload);
        broadcastLog('INFO', 'VAULT', `Ingested ${payload.bucket || 'item'} (${payload.mediaType || 'text'})`);
        res.end(JSON.stringify(result));
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }

    if (req.method === 'DELETE' && url.startsWith('/api/vault/item/')) {
      const id = decodeURIComponent(url.replace('/api/vault/item/', ''));
      const indexPath = path.join(vaultDir, 'index.json');
      const items = readJson(indexPath, []);
      const target = items.find((it) => it.id === id);
      if (target && target.encryptedRelPath) {
        const resolvedBase = path.resolve(vaultDir);
        const resolvedTarget = path.resolve(vaultDir, target.encryptedRelPath);
        if (resolvedTarget.startsWith(resolvedBase + path.sep) && fs.existsSync(resolvedTarget)) {
          fs.unlinkSync(resolvedTarget);
        }
      }
      const next = items.filter((it) => it.id !== id);
      fs.writeFileSync(indexPath, JSON.stringify(next, null, 2), 'utf8');
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'GET' && url === '/api/vault/notes') {
      const notes = readJson(path.join(vaultDir, 'notes_sync.json'), []);
      return res.end(JSON.stringify({ notes }));
    }

    if (req.method === 'GET' && url === '/api/storage/breakdown') {
      return res.end(JSON.stringify({
        totalBotBytes: dirBytes(projectDir),
        nodeModulesBytes: dirBytes(nodeModulesDir),
        pluginsBytes: dirBytes(path.join(projectDir, 'plugins')),
        commandsBytes: dirBytes(path.join(projectDir, 'commands')),
        vaultViewOnceBytes: dirBytes(path.join(vaultDir, 'view_once')),
        vaultDeletedBytes: dirBytes(path.join(vaultDir, 'deleted')),
        vaultSavedMediaBytes: dirBytes(path.join(vaultDir, 'saved_media')),
        vaultNotesBytes: dirBytes(path.join(vaultDir, 'notes')),
        authAndLogsBytes: dirBytes(path.join(projectDir, 'auth_info_baileys')) + dirBytes(path.join(projectDir, 'sessions'))
      }));
    }

    if (req.method === 'GET' && url === '/api/packages') {
      const pkg = readJson(pkgPath, { dependencies: {} });
      const list = Object.entries(pkg.dependencies || {}).map(([name, version]) => ({
        name,
        version,
        installedOnDisk: fs.existsSync(path.join(nodeModulesDir, ...name.split('/')))
      }));
      return res.end(JSON.stringify({ packages: list }));
    }

    if (req.method === 'POST' && url === '/api/packages/install') {
      const body = await readBody(req);
      try {
        const { name } = JSON.parse(body);
        const pkg = await installPackage(projectDir, name, broadcastLog);
        res.end(JSON.stringify({ ok: true, package: pkg }));
      } catch (e) {
        res.statusCode = 422;
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }

    if (req.method === 'POST' && url === '/api/packages/remove') {
      const body = await readBody(req);
      try {
        const { name } = JSON.parse(body);
        removePackage(projectDir, name, broadcastLog);
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  server.on('upgrade', (req, socket) => {
    if (req.url !== '/logs') {
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', 'binary')
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    wsClients.add(socket);
    socket.on('close', () => wsClients.delete(socket));
    socket.on('error', () => wsClients.delete(socket));
    sendWsFrame(socket, JSON.stringify({
      ts: formatTs(),
      level: 'INFO',
      tag: 'Nancy-Bot',
      msg: 'Connected to ws://127.0.0.1:3000/logs'
    }));
  });

  server.listen(3000, '127.0.0.1', () => {
    broadcastLog('INFO', 'Nancy-Bot', 'Bridge server active on http://127.0.0.1:3000');
  });

  return { broadcastLog };
}

module.exports = { startBridgeServer };
