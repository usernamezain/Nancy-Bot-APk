// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Utilities
//  Common helper functions for downloading media and parsing messages.
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");

/**
 * Downloads media payload stream from Baileys message
 * @param {any} message 
 * @param {string} type 
 * @returns {Promise<Buffer>}
 */
async function downloadMedia(message, type) {
  const stream = await downloadContentFromMessage(message, type);
  let buffer = Buffer.from([]);
  for await (const chunk of stream) {
    buffer = Buffer.concat([buffer, chunk]);
  }
  return buffer;
}

/**
 * Downloads a file from URL to buffer using proper browser headers.
 * Has an automatic Chromium bypass fallback if a 403 Forbidden is encountered.
 * @param {string} url 
 * @param {any} [options]
 * @returns {Promise<Buffer>}
 */
async function fetchBuffer(url, options = {}) {
  const headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Connection": "keep-alive",
    ...options.headers
  };

  try {
    const response = await axios.get(url, {
      responseType: "arraybuffer",
      headers,
      timeout: 30000,
      ...options
    });
    return Buffer.from(response.data);
  } catch (err) {
    const status = err.response?.status;
    const is403 = status === 403 || status === 401 || err.message.includes("403") || err.message.includes("401");

    if (is403 && !options._puppeteerRetried) {
      console.warn(`[fetchBuffer] 403 Blocked on: ${url}. Attempting Chromium bypass...`);
      try {
        const puppeteer = require("puppeteer-core");
        const fs = require("fs");
        const path = require("path");

        // Locate Chrome / Chromium across Windows, Linux (VPS/Docker), and macOS
        const paths = [
          // Windows
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
          path.join(process.env.PROGRAMFILES || "", "Google\\Chrome\\Application\\chrome.exe"),
          path.join(process.env["PROGRAMFILES(X86)"] || "", "Google\\Chrome\\Application\\chrome.exe"),
          // Linux (Hostinger VPS, Ubuntu, Debian, Docker)
          "/usr/bin/google-chrome",
          "/usr/bin/google-chrome-stable",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/snap/bin/chromium",
          // macOS
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        ];
        let chromePath = null;
        for (const p of paths) {
          if (p && fs.existsSync(p)) {
            chromePath = p;
            break;
          }
        }

        if (chromePath) {
          const browser = await puppeteer.launch({
            executablePath: chromePath,
            headless: "new",
            args: [
              "--no-sandbox",
              "--disable-setuid-sandbox",
              "--disable-dev-shm-usage",
              "--disable-gpu",
              "--no-first-run",
              "--no-zygote"
            ]
          });

          try {
            const page = await browser.newPage();
            await page.setUserAgent(headers["User-Agent"]);
            await page.setExtraHTTPHeaders({
              "Accept-Language": headers["Accept-Language"]
            });

            const parsedUrl = new URL(url);
            
            // Navigate to domain base or page to clear Cloudflare/CDN challenges
            console.log(`[fetchBuffer] Solving challenge for domain: ${parsedUrl.origin}`);
            await page.goto(parsedUrl.origin, { waitUntil: "networkidle2", timeout: 20000 }).catch(() => {});
            
            const cookies = await page.cookies();
            const cookieStr = cookies.map(c => `${c.name}=${c.value}`).join("; ");

            // Retry via axios with cookies
            try {
              console.log(`[fetchBuffer] Retrying axios request with cookies...`);
              const response = await axios.get(url, {
                responseType: "arraybuffer",
                headers: {
                  ...headers,
                  "Cookie": cookieStr,
                  "Referer": parsedUrl.origin
                },
                timeout: 30000,
                ...options,
                _puppeteerRetried: true
              });
              return Buffer.from(response.data);
            } catch (retryErr) {
              console.warn(`[fetchBuffer] Axios retry failed. Attempting page-context fetch...`);
              
              // Fallback: Fetch file inside the page context directly where headers/cookies are already active
              const base64 = await page.evaluate(async (targetUrl) => {
                const res = await fetch(targetUrl);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const blob = await res.blob();
                return new Promise((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onloadend = () => resolve(reader.result.split(",")[1]);
                  reader.onerror = () => reject(new Error("File conversion failed"));
                  reader.readAsDataURL(blob);
                });
              }, url);

              return Buffer.from(base64, "base64");
            }
          } finally {
            await browser.close();
          }
        }
      } catch (bypassErr) {
        console.error(`[fetchBuffer] Chromium bypass failed:`, bypassErr.message);
      }
    }
    throw err;
  }
}

/**
 * Traverses and unpacks viewOnce wrapped messages
 * @param {any} m 
 * @returns {{type: string, content: any} | null}
 */
function getCoreMessage(m) {
  if (!m) return null;
  let type = Object.keys(m)[0];
  let content = m[type];

  const wrappers = ["viewOnceMessageV2", "viewOnceMessage", "documentWithCaptionMessage", "ephemeralMessage"];
  if (wrappers.includes(type)) {
    return getCoreMessage(content.message);
  }
  
  return { type, content };
}

/**
 * Normalize raw Baileys message into developer-friendly format for plugins
 * @param {any} m 
 * @returns {any}
 */
function normalizeMessage(m) {
  const chatId = m.key.remoteJid;
  const isGroup = chatId.endsWith("@g.us");
  const sender = isGroup ? m.key.participant : chatId;
  const fromMe = m.key.fromMe;

  // Extract body
  let body = "";
  let quoted = null;
  if (m.message) {
    const ephem = m.message.ephemeralMessage ? m.message.ephemeralMessage.message : m.message;
    body =
      ephem.conversation ||
      ephem.extendedTextMessage?.text ||
      ephem.imageMessage?.caption ||
      ephem.videoMessage?.caption ||
      "";

    const contextInfo = ephem.extendedTextMessage?.contextInfo ||
                        ephem.imageMessage?.contextInfo ||
                        ephem.videoMessage?.contextInfo ||
                        ephem.audioMessage?.contextInfo ||
                        ephem.documentMessage?.contextInfo ||
                        ephem.stickerMessage?.contextInfo;

    if (contextInfo?.quotedMessage) {
      const q = contextInfo.quotedMessage;
      quoted = {
        stanzaId: contextInfo.stanzaId,
        participant: contextInfo.participant,
        message: q,
        text: q.conversation ||
              q.extendedTextMessage?.text ||
              q.imageMessage?.caption ||
              q.videoMessage?.caption ||
              ""
      };
    }
  }

  return {
    chatId,
    sender,
    isGroup,
    fromMe,
    body,
    quoted,
    raw: m
  };
}

/**
 * Safely extracts Unix timestamp in seconds from any message timestamp format.
 * Supports numbers, strings, Long objects, and converts milliseconds to seconds.
 * @param {any} msg 
 * @returns {number|null}
 */
function getMessageTimestamp(msg) {
  let ts = msg?.messageTimestamp;
  if (!ts) return null;
  if (typeof ts === "object") {
    if (typeof ts.toNumber === "function") {
      ts = ts.toNumber();
    } else if (typeof ts.low === "number") {
      ts = ts.low;
    }
  }
  if (typeof ts === "string") {
    ts = parseInt(ts, 10);
  }
  if (isNaN(ts)) return null;
  // If timestamp is in milliseconds (13 digits), convert to seconds
  if (ts > 9999999999) {
    ts = Math.floor(ts / 1000);
  }
  return ts;
}

/**
 * Converts a GIF buffer into a WhatsApp-compatible MP4 video buffer.
 * Rounds down dimensions to even numbers to prevent H.264 codec errors.
 * @param {Buffer} gifBuffer 
 * @returns {Promise<Buffer>}
 */
async function gifToMp4(gifBuffer) {
  const ffmpeg = require("fluent-ffmpeg");
  const ffmpegPath = require("ffmpeg-static");
  ffmpeg.setFfmpegPath(ffmpegPath);

  const fs = require("fs-extra");
  const path = require("path");
  const crypto = require("crypto");

  const tempDir = path.resolve(__dirname, "../temp");
  await fs.ensureDir(tempDir);

  const uuid = crypto.randomUUID();
  const inputPath = path.join(tempDir, `input_${uuid}.gif`);
  const outputPath = path.join(tempDir, `output_${uuid}.mp4`);

  await fs.writeFile(inputPath, gifBuffer);

  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .outputOptions([
        "-pix_fmt yuv420p",
        "-c:v libx264",
        "-movflags +faststart",
        "-filter:v crop=floor(iw/2)*2:floor(ih/2)*2"
      ])
      .toFormat("mp4")
      .save(outputPath)
      .on("end", async () => {
        try {
          const mp4Buffer = await fs.readFile(outputPath);
          await fs.remove(inputPath).catch(() => {});
          await fs.remove(outputPath).catch(() => {});
          resolve(mp4Buffer);
        } catch (err) {
          reject(err);
        }
      })
      .on("error", async (err) => {
        await fs.remove(inputPath).catch(() => {});
        await fs.remove(outputPath).catch(() => {});
        reject(err);
      });
  });
}

/**
 * Helper to get a clean description of the message content for logging
 * @param {any} msg 
 * @param {string} textBody 
 * @returns {string}
 */
function getMsgDescription(msg, textBody) {
  if (textBody && textBody.trim()) {
    return textBody.replace(/\n/g, " ");
  }
  const m = msg.message;
  if (!m) return "";
  const mediaTypes = [
    { key: "imageMessage", label: "Image" },
    { key: "videoMessage", label: "Video" },
    { key: "audioMessage", label: "Audio" },
    { key: "stickerMessage", label: "Sticker" },
    { key: "documentMessage", label: "Document" },
    { key: "contactMessage", label: "Contact" },
    { key: "locationMessage", label: "Location" },
    { key: "reactionMessage", label: "Reaction" }
  ];
  for (const type of mediaTypes) {
    if (m[type.key]) {
      const caption = m[type.key].caption ? ` | Caption: "${m[type.key].caption.replace(/\n/g, " ")}"` : "";
      return `[${type.label}${caption}]`;
    }
  }
  return "[System/Other]";
}

module.exports = {
  downloadMedia,
  fetchBuffer,
  getCoreMessage,
  normalizeMessage,
  getMessageTimestamp,
  gifToMp4,
  getMsgDescription
};

