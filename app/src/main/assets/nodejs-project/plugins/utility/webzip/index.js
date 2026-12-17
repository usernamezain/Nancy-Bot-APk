// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — WebZip Plugin
//  Download the full source code of any website as a ZIP archive.
//  Uses local crawler (same approach as .alld) — no blocked external API.
//  Commands: .zip, .webzip, .websource, .sitedl, .archivesite
//  Usage:  .zip <url>
// ─────────────────────────────────────────────────────────────────────────────

const axios  = require('axios');
const AdmZip = require('adm-zip');

// ── Browser-like headers (same approach used by fetchBuffer in .alld) ─────────
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Cache-Control': 'no-cache',
  'Connection': 'keep-alive',
  'Upgrade-Insecure-Requests': '1',
};

// ── Asset extraction ──────────────────────────────────────────────────────────

/** Extract all linked static asset URLs from HTML */
function extractAssetUrls(html, baseUrl) {
  const assets = new Set();
  const base = new URL(baseUrl);
  const addAsset = (raw) => {
    if (!raw || raw.startsWith('data:') || raw.startsWith('#') || raw.startsWith('javascript:')) return;
    try {
      const resolved = new URL(raw, base).href;
      if (resolved.startsWith('http')) assets.add(resolved);
    } catch {}
  };

  // href: CSS files
  for (const m of html.matchAll(/href=["']([^"']+\.(?:css|ico|png|jpg|jpeg|gif|svg|webp|woff|woff2|ttf|eot))["']/gi)) addAsset(m[1]);
  // src: JS, images
  for (const m of html.matchAll(/src=["']([^"'?#]+)["']/gi)) addAsset(m[1]);
  // CSS url()
  for (const m of html.matchAll(/url\(["']?([^"')#?]+)["']?\)/gi)) addAsset(m[1]);
  // <link rel="stylesheet" href="...">
  for (const m of html.matchAll(/<link[^>]+href=["']([^"']+)["']/gi)) addAsset(m[1]);

  return [...assets].slice(0, 80); // cap to avoid abuse
}

/** Convert an asset URL to a safe zip entry path */
function toZipEntryPath(assetUrl) {
  try {
    const parsed = new URL(assetUrl);
    let filePath = parsed.pathname.replace(/^\//, '').replace(/[^a-zA-Z0-9._\-/]/g, '_');
    if (!filePath || filePath.endsWith('/')) filePath += 'index.html';
    return filePath || 'asset.bin';
  } catch {
    return `assets/asset_${Math.random().toString(36).slice(2)}.bin`;
  }
}

// ── Core builder ──────────────────────────────────────────────────────────────

async function buildWebZip(siteUrl, onProgress) {
  const zip = new AdmZip();
  const assetHeaders = { ...BROWSER_HEADERS, 'Accept': '*/*' };

  // ── Step 1: Download main HTML page ─────────────────────────────────────────
  onProgress('📄 Fetching main HTML page...');
  const htmlResp = await axios.get(siteUrl, {
    headers: BROWSER_HEADERS,
    timeout: 25000,
    responseType: 'text',
    maxRedirects: 5,
  });
  const html = htmlResp.data;
  const finalUrl = htmlResp.request?.res?.responseUrl || siteUrl;
  const parsedBase = new URL(finalUrl);
  const hostname = parsedBase.hostname;

  // Annotate the HTML with archive info
  const annotatedHtml = html.replace(
    /(<head[^>]*>)/i,
    `$1\n<!-- =====================================================\n` +
    `     WebZip Archive — Nancy Bot\n` +
    `     Original URL : ${siteUrl}\n` +
    `     Archived     : ${new Date().toUTCString()}\n` +
    `     ===================================================== -->`
  );
  zip.addFile('index.html', Buffer.from(annotatedHtml, 'utf8'));

  // ── Step 2: Extract and download assets ─────────────────────────────────────
  const assetUrls = extractAssetUrls(html, finalUrl);
  onProgress(`⬇️ Downloading ${assetUrls.length} assets (CSS, JS, images)...`);

  let downloaded = 0;
  let skipped = 0;
  const seenPaths = new Set(['index.html']);

  for (const assetUrl of assetUrls) {
    try {
      const assetResp = await axios.get(assetUrl, {
        headers: assetHeaders,
        timeout: 12000,
        responseType: 'arraybuffer',
        maxContentLength: 8 * 1024 * 1024, // 8 MB per asset
        maxRedirects: 3,
      });
      const entryPath = toZipEntryPath(assetUrl);
      // Avoid duplicates
      if (seenPaths.has(entryPath)) continue;
      seenPaths.add(entryPath);
      zip.addFile(entryPath, Buffer.from(assetResp.data));
      downloaded++;
    } catch {
      skipped++;
    }
  }

  // ── Step 3: Add README ───────────────────────────────────────────────────────
  const readme =
    `WebZip Archive — Nancy Bot\n` +
    `============================\n` +
    `Original URL  : ${siteUrl}\n` +
    `Final URL     : ${finalUrl}\n` +
    `Archived On   : ${new Date().toUTCString()}\n\n` +
    `Files:\n` +
    `  index.html            → Main HTML page\n` +
    `  (assets)              → CSS, JS, images linked from the page\n\n` +
    `Stats:\n` +
    `  HTML size   : ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB\n` +
    `  Assets      : ${downloaded} downloaded, ${skipped} skipped/failed\n` +
    `  Total files : ${1 + downloaded}\n\n` +
    `Open index.html in your browser to preview the archived site.\n`;
  zip.addFile('README.txt', Buffer.from(readme, 'utf8'));

  const zipBuffer = zip.toBuffer();
  return {
    buffer: zipBuffer,
    hostname,
    stats: {
      htmlKb: (Buffer.byteLength(html) / 1024).toFixed(1),
      assets: downloaded,
      skipped,
      totalFiles: 1 + downloaded,
      zipKb: (zipBuffer.length / 1024).toFixed(1),
    }
  };
}

// ── Plugin ────────────────────────────────────────────────────────────────────

module.exports = {
  name: 'zip',
  aliases: ['webzip', 'websource', 'sitedl', 'archivesite', 'webarchive'],
  category: 'utility',
  description: 'Archive any website as a ZIP file. Downloads full source code: HTML, CSS, JS, and images.',
  usage: '.zip <url>',
  example: '.zip https://example.com',

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw  = m.raw || m;

    const react = async (emoji) =>
      sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});

    // ── Validate input ────────────────────────────────────────────────────────
    let siteUrl = args[0];
    if (!siteUrl) {
      return sock.sendMessage(from, {
        text:
          `📦 *WebZip — Website Archiver*\n\n` +
          `Download the full source code of any website as a ZIP file.\n\n` +
          `*Usage:* \`.zip <url>\`\n` +
          `*Example:* \`.zip https://example.com\`\n\n` +
          `📥 Downloads: HTML + CSS + JS + Images + Fonts\n` +
          `📂 Opens directly in your browser offline`
      }, { quoted: raw });
    }

    // Add protocol if missing
    if (!siteUrl.startsWith('http://') && !siteUrl.startsWith('https://')) {
      siteUrl = 'https://' + siteUrl;
    }

    try { new URL(siteUrl); } catch {
      return sock.sendMessage(from, {
        text: `❌ Invalid URL: \`${siteUrl}\`\n\nExample: \`.zip https://example.com\``
      }, { quoted: raw });
    }

    // ── Show loading ─────────────────────────────────────────────────────────
    await react('⏳');
    const loadingMsg = await sock.sendMessage(from, {
      text:
        `📦 *Archiving Website...*\n` +
        `🔗 \`${siteUrl}\`\n\n` +
        `_Fetching HTML and all assets (CSS, JS, images)..._`
    }, { quoted: raw });

    try {
      // Progress callback updates loading message
      let lastProgress = '';
      const onProgress = async (msg) => {
        if (msg !== lastProgress) {
          lastProgress = msg;
          await sock.sendMessage(from, {
            text: `📦 *Archiving Website...*\n🔗 \`${siteUrl}\`\n\n${msg}`,
            edit: loadingMsg.key
          }).catch(() => {});
        }
      };

      const { buffer: zipBuffer, hostname, stats } = await buildWebZip(siteUrl, onProgress);

      if (!zipBuffer || zipBuffer.length < 200) throw new Error('ZIP archive is empty or too small.');

      await sock.sendMessage(from, {
        text: `✅ *Archive Ready! (${stats.zipKb} KB)* Sending ZIP...`,
        edit: loadingMsg.key
      });
      await react('📦');

      // ── Send ZIP as document ───────────────────────────────────────────────
      const safeFilename = hostname.replace(/[^a-z0-9.-]/gi, '_') + '_archive.zip';
      await sock.sendMessage(from, {
        document: zipBuffer,
        mimetype: 'application/zip',
        fileName: safeFilename,
        caption:
          `📦 *WebZip Archive*\n\n` +
          `🔗 *URL:* ${siteUrl}\n` +
          `📄 *HTML:* ${stats.htmlKb} KB\n` +
          `📂 *Files:* ${stats.totalFiles} (${stats.assets} assets)\n` +
          `🗜️ *ZIP Size:* ${stats.zipKb} KB\n\n` +
          `_Open \`index.html\` to preview offline — ${config?.BOT_NAME || 'Nancy'}_`
      }, { quoted: raw });

      await sock.sendMessage(from, { delete: loadingMsg.key }).catch(() => {});
      await react('✅');

    } catch (err) {
      console.error('[WebZip] Error:', err.message);
      await react('❌');
      await sock.sendMessage(from, {
        text:
          `❌ *WebZip Failed*\n\n` +
          `_${err.message}_\n\n` +
          `*Common causes:*\n` +
          `• Site requires login\n` +
          `• Heavy JavaScript rendering (try a static site)\n` +
          `• Request timed out (try again)\n\n` +
          `*Example:* \`.zip https://example.com\``,
        edit: loadingMsg.key
      });
    }
  }
};
