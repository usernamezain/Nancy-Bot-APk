// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Web2Zip Scraper Plugin
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const path = require("path");
const fs = require("fs-extra");
const url = require("url");
const AdmZip = require("adm-zip");

function sanitizeFilename(name) {
    return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").slice(0, 200);
}

function resolveUrl(base, relative) {
    try {
        return new url.URL(relative, base).href;
    } catch {
        return null;
    }
}

function urlToFilePath(assetUrl) {
    try {
        const parsed = new url.URL(assetUrl);
        let filePath = parsed.pathname.replace(/^\//, "") || "index";
        if (!path.extname(filePath)) filePath += ".bin";
        return sanitizeFilename(filePath.replace(/\//g, "_"));
    } catch {
        return null;
    }
}

async function fetchBuffer(assetUrl, timeout = 10000) {
    try {
        const res = await axios.get(assetUrl, {
            responseType: "arraybuffer",
            timeout,
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122 Safari/537.36"
            }
        });
        return Buffer.from(res.data);
    } catch {
        return null;
    }
}

async function fetchText(pageUrl, timeout = 15000) {
    const res = await axios.get(pageUrl, {
        timeout,
        headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122 Safari/537.36"
        }
    });
    return res.data;
}

function extractAssetUrls(html, pageUrl) {
    const queue = new Set();
    const patterns = [
        /href=["']([^"']+\.css[^"']*?)["']/gi,
        /src=["']([^"']+\.js[^"']*?)["']/gi,
        /src=["']([^"']+\.(png|jpg|jpeg|gif|webp|svg|ico)[^"']*?)["']/gi,
        /href=["']([^"']+\.(png|jpg|jpeg|gif|webp|svg|ico)[^"']*?)["']/gi,
        /url\(["']?([^"')]+\.(css|png|jpg|jpeg|gif|webp|svg|woff|woff2|ttf)[^"')]*?)["']?\)/gi,
    ];

    for (const regex of patterns) {
        let match;
        while ((match = regex.exec(html)) !== null) {
            const raw = match[1].trim();
            if (raw.startsWith("data:") || (raw.startsWith("//") && raw.length < 5)) continue;
            const resolved = resolveUrl(pageUrl, raw);
            if (resolved) queue.add(resolved);
        }
    }
    return queue;
}

function rewriteHtml(html, assetMap) {
    let rewritten = html;
    for (const [original, local] of assetMap.entries()) {
        rewritten = rewritten.split(original).join(local);
    }
    return rewritten;
}

module.exports = {
    name: "web2zip",
    aliases: ["w2z", "webscrape", "scrapeweb"],
    category: "developer",
    description: "Scrape a website (HTML + CSS + JS + images) and send as a ZIP file.",
    usage: ".w2z <url>",
    example: ".w2z https://example.com",

    ownerOnly: false,
    groupOnly: false,
    privateOnly: false,

    async execute(sock, msg, args, config, db, settings) {
        const { chatId } = msg;
        let pageUrl = args[0];

        if (!pageUrl) {
            return await sock.sendMessage(chatId, {
                text: `❌ *Error:* No URL provided.\n\n*Usage:* \`${this.usage}\`\n*Example:* \`${this.example}\``
            }, { quoted: msg.raw });
        }

        // Auto-prepend protocol
        if (!/^https?:\/\//i.test(pageUrl)) {
            pageUrl = "https://" + pageUrl;
        }

        try {
            new url.URL(pageUrl);
        } catch {
            return await sock.sendMessage(chatId, { text: "❌ *Invalid URL.* Example: `.w2z https://example.com`" }, { quoted: msg.raw });
        }

        await sock.sendMessage(chatId, { react: { text: "⏳", key: msg.raw.key } });
        const progressMsg = await sock.sendMessage(chatId, {
            text: `🔍 *Scraping webpage:* ${pageUrl}\n\nFetching page sources and asset dependencies, please wait...`
        }, { quoted: msg.raw });

        try {
            // 1. Fetch HTML
            const html = await fetchText(pageUrl);

            // 2. Extract page title
            const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
            const pageTitle = titleMatch?.[1]?.trim() || "webpage";
            const safeTitle = sanitizeFilename(pageTitle).replace(/\s+/g, "_").slice(0, 40);

            // 3. Extract asset URLs
            const assetUrls = extractAssetUrls(html, pageUrl);

            // 4. Download assets in parallel batches
            const assetMap = new Map();
            const assetBuffers = new Map();
            const queueArr = [...assetUrls];
            const BATCH = 10;

            for (let i = 0; i < queueArr.length; i += BATCH) {
                const batch = queueArr.slice(i, i + BATCH);
                await Promise.all(batch.map(async (assetUrl) => {
                    const filePath = urlToFilePath(assetUrl);
                    if (!filePath || assetBuffers.has(filePath)) return;
                    const buf = await fetchBuffer(assetUrl);
                    if (buf) {
                        assetMap.set(assetUrl, filePath);
                        assetBuffers.set(filePath, buf);
                    }
                }));
            }

            // 5. Rewrite HTML paths
            const rewrittenHtml = rewriteHtml(html, assetMap);

            // 6. Build ZIP
            const zip = new AdmZip();
            zip.addFile("index.html", Buffer.from(rewrittenHtml, "utf8"));
            for (const [filePath, buffer] of assetBuffers.entries()) {
                zip.addFile(filePath, buffer);
            }

            const zipBuffer = zip.toBuffer();
            const zipSizeMB = (zipBuffer.length / 1024 / 1024).toFixed(2);

            // 7. Send ZIP
            await sock.sendMessage(chatId, { react: { text: "✅", key: msg.raw.key } });
            await sock.sendMessage(chatId, {
                document: zipBuffer,
                fileName: `${safeTitle}.zip`,
                mimetype: "application/zip",
                caption: `📦 *Web2Zip Complete!*\n\n🌐 *URL:* ${pageUrl}\n📄 *Page:* ${pageTitle}\n🗂️ *Assets Scraped:* ${assetBuffers.size} files\n💾 *ZIP Size:* ${zipSizeMB} MB\n\n_Open index.html to view offline. Powered by ${config.BOT_NAME}_`
            }, { quoted: msg.raw });

            // Delete processing status message
            await sock.sendMessage(chatId, { delete: progressMsg.key }).catch(() => {});

        } catch (err) {
            console.error("[web2zip] Error:", err.message);
            await sock.sendMessage(chatId, { react: { text: "❌", key: msg.raw.key } });
            let errMsg = "❌ *Failed to scrape the website.*\n\n";
            if (err.code === "ENOTFOUND") errMsg += "_The domain is unreachable or does not exist._";
            else if (err.response?.status === 403) errMsg += "_Access denied (403). The site blocks scrapers._";
            else if (err.response?.status === 404) errMsg += "_Page not found (404). Check the URL._";
            else if (err.code === "ETIMEDOUT") errMsg += "_Request timed out. The site may be too slow._";
            else errMsg += `_${err.message}_`;
            await sock.sendMessage(chatId, { text: errMsg }, { quoted: msg.raw });
        }
    }
};
