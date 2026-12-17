'use strict';

const https = require('https');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const NATIVE_ADDON_HINTS = [
  'binding.gyp',
  'node-gyp',
  'prebuild-install',
  'node-pre-gyp',
  'cmake-js',
  'napi-build-utils'
];

function httpsGetJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { Accept: 'application/json', 'User-Agent': 'BotEngine/1.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(httpsGetJson(res.headers.location));
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`Registry HTTP ${res.statusCode}`));
      }
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

function isNativeAddonMetadata(pkgName, versionObj) {
  if (versionObj.gypfile === true) return true;
  const scripts = versionObj.scripts || {};
  const scriptBlob = `${scripts.install || ''} ${scripts.preinstall || ''} ${scripts.postinstall || ''}`.toLowerCase();
  if (NATIVE_ADDON_HINTS.some((hint) => scriptBlob.includes(hint))) return true;
  const deps = { ...(versionObj.dependencies || {}), ...(versionObj.optionalDependencies || {}) };
  if (Object.keys(deps).some((d) => NATIVE_ADDON_HINTS.includes(d.toLowerCase()))) return true;
  return ['sharp', 'canvas', 'sqlite3', 'better-sqlite3', 'bcrypt'].includes(pkgName.toLowerCase());
}

function downloadTarBuffer(tarUrl) {
  return new Promise((resolve, reject) => {
    https.get(tarUrl, { headers: { 'User-Agent': 'BotEngine/1.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(downloadTarBuffer(res.headers.location));
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`Tarball HTTP ${res.statusCode}`));
      }
      const chunks = [];
      const gunzip = zlib.createGunzip();
      res.pipe(gunzip);
      gunzip.on('data', (c) => chunks.push(c));
      gunzip.on('error', reject);
      gunzip.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

function scanAndExtractTarBuffer(buf, destDir, pkgName) {
  const entries = [];
  let offset = 0;
  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOctal || '0', 8) || 0;
    const typeFlag = String.fromCharCode(header[156] || 48);
    offset += 512;

    const cleanRel = rawName.replace(/^(\.\/)?package\//, '').replace(/^\/+/, '');
    if (cleanRel.toLowerCase().endsWith('binding.gyp') || cleanRel.toLowerCase().endsWith('.node')) {
      throw new Error(`NATIVE_ADDON:Native C++ addon '${pkgName}' cannot compile on Android. Use a pure-JS alternative like 'jimp'.`);
    }
    entries.push({ cleanRel, typeFlag, payload: buf.subarray(offset, offset + size) });
    offset += Math.ceil(size / 512) * 512;
  }

  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of entries) {
    if (!entry.cleanRel || entry.cleanRel.includes('..')) continue;
    const target = path.join(destDir, entry.cleanRel);
    if (entry.typeFlag === '5') {
      fs.mkdirSync(target, { recursive: true });
    } else if (entry.typeFlag === '0' || entry.typeFlag === '\0') {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.payload);
    }
  }
}

async function installPackage(projectDir, pkgName, log) {
  const trimmed = String(pkgName || '').trim();
  const isScoped = trimmed.startsWith('@');
  const url = isScoped
    ? `https://registry.npmjs.org/${trimmed.replace('/', '%2F')}`
    : `https://registry.npmjs.org/${encodeURIComponent(trimmed)}/latest`;

  log('INFO', 'Nancy-Bot', `Fetching ${trimmed} from registry.npmjs.org...`);
  const meta = await httpsGetJson(url);
  const versionObj = isScoped ? meta.versions[meta['dist-tags'].latest] : meta;
  const version = versionObj.version;

  if (isNativeAddonMetadata(trimmed, versionObj)) {
    const warnMsg = `Native C++ addon '${trimmed}' cannot compile on Android. Use a pure-JS alternative like 'jimp'.`;
    log('WARN', 'Nancy-Bot', warnMsg);
    throw new Error(warnMsg);
  }

  const tarball = versionObj.dist && versionObj.dist.tarball;
  if (!tarball) throw new Error(`Missing tarball URL for ${trimmed}@${version}`);

  log('INFO', 'Nancy-Bot', `Downloading ${trimmed}@${version} tarball...`);
  const tarBuf = await downloadTarBuffer(tarball);
  const targetDir = path.join(projectDir, 'node_modules', ...trimmed.split('/'));
  try {
    scanAndExtractTarBuffer(tarBuf, targetDir, trimmed);
  } catch (err) {
    if (err.message.startsWith('NATIVE_ADDON:')) {
      const warnMsg = err.message.replace('NATIVE_ADDON:', '');
      log('WARN', 'Nancy-Bot', warnMsg);
      throw new Error(warnMsg);
    }
    throw err;
  }

  const pkgPath = path.join(projectDir, 'package.json');
  const pkgJson = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  pkgJson.dependencies = pkgJson.dependencies || {};
  pkgJson.dependencies[trimmed] = `^${version}`;
  fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2), 'utf8');

  log('INFO', 'Nancy-Bot', `Installed ${trimmed}@${version} into node_modules/${trimmed}`);
  return { name: trimmed, version: `^${version}` };
}

function removePackage(projectDir, pkgName, log) {
  const trimmed = String(pkgName || '').trim();
  const targetDir = path.join(projectDir, 'node_modules', ...trimmed.split('/'));
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  const pkgPath = path.join(projectDir, 'package.json');
  const pkgJson = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (pkgJson.dependencies) {
    delete pkgJson.dependencies[trimmed];
  }
  fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2), 'utf8');
  log('WARN', 'Nancy-Bot', `Removed ${trimmed} from node_modules/ and package.json`);
}

module.exports = { installPackage, removePackage };
