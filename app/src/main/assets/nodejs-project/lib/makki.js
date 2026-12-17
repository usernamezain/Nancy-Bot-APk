// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — AHM7xMakki API Shared Helper
//  Provides direct access to voices and tts with fallback HCDN challenge solver.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs");
const path = require("path");
const axios = require("axios");

const BASE_URL = "https://ahm7xmakki.com";
const API_BASE = "https://ahm7xmakki.com/api";
const SESSION_FILE = path.join(__dirname, "../databases/makki_session.json");

const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  "Referer": `${BASE_URL}/speech`,
  "Origin": BASE_URL,
  "sec-ch-ua": '"Google Chrome";v="125", "Chromium";v="125", "Not.A/Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "Sec-Fetch-Dest": "empty",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Site": "same-origin"
};

let cachedCookies = null;
let voicesCache = null;

// Read session file
function loadSession() {
  try {
    if (fs.existsSync(SESSION_FILE)) {
      const data = JSON.parse(fs.readFileSync(SESSION_FILE, "utf8"));
      if (data && Array.isArray(data.cookies)) {
        return data.cookies;
      }
    }
  } catch (err) {
    console.error("[MakkiHelper] Error loading session:", err.message);
  }
  return null;
}

// Save session file
function saveSession(cookies) {
  try {
    const dir = path.dirname(SESSION_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(SESSION_FILE, JSON.stringify({ cookies, savedAt: Date.now() }), "utf8");
  } catch (err) {
    console.error("[MakkiHelper] Error saving session:", err.message);
  }
}

// Convert cookie list to a cookie string header value
function cookiesToHeader(cookies) {
  if (!cookies || cookies.length === 0) return "";
  return cookies.map(c => `${c.name}=${c.value}`).join("; ");
}

// Run headless Chrome to bypass HCDN JS challenge
async function fetchNewSession() {
  let puppeteer;
  try {
    puppeteer = require("puppeteer-core");
  } catch (e) {
    console.warn("[MakkiHelper] puppeteer-core not installed. Cannot use HCDN bypass.");
    return [];
  }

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

  if (!chromePath) {
    console.warn("[MakkiHelper] Chrome path not found. Cannot use HCDN bypass.");
    return [];
  }

  console.log(`[MakkiHelper] Launching Chrome at: ${chromePath}`);
  try {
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
      await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36");
      await page.setExtraHTTPHeaders({
        "Accept-Language": "en-US,en;q=0.9",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8"
      });

      console.log("[MakkiHelper] Navigating to AHM7xMakki website to solve HCDN challenge...");
      await page.goto(`${BASE_URL}/speech`, {
        waitUntil: "networkidle2",
        timeout: 35000
      });

      console.log("[MakkiHelper] Waiting for HCDN challenge to clear...");
      await page.waitForFunction(() => {
        return !document.title.includes("Checking") && !document.title.includes("Just a moment");
      }, { timeout: 20000 }).catch(() => {});

      const cookies = await page.cookies();
      saveSession(cookies || []);
      cachedCookies = cookies || [];
      return cachedCookies;
    } finally {
      await browser.close();
    }
  } catch (err) {
    console.error("[MakkiHelper] Puppeteer bypass failed:", err.message);
    return [];
  }
}

// Get working cookies (cached or freshly generated if we got blocked)
async function getCookies(forceRefresh = false) {
  if (forceRefresh) {
    return await fetchNewSession();
  }
  if (cachedCookies) return cachedCookies;
  const saved = loadSession();
  if (saved) {
    cachedCookies = saved;
    return saved;
  }
  return [];
}

/**
 * Make an authorized request to AHM7xMakki API
 */
async function makeRequest(endpoint, method = "GET", data = null, options = {}) {
  const cookies = await getCookies();
  const cookieStr = cookiesToHeader(cookies);

  const headers = {
    ...BROWSER_HEADERS,
    "Accept": options.responseType === "arraybuffer" ? "audio/mpeg, */*" : "application/json, */*",
    ...options.headers
  };

  if (cookieStr) {
    headers["Cookie"] = cookieStr;
  }

  if (method.toUpperCase() === "POST") {
    headers["Content-Type"] = "application/json";
  }

  const url = `${API_BASE}${endpoint.startsWith("/") ? endpoint : "/" + endpoint}`;

  try {
    const config = {
      method,
      url,
      headers,
      timeout: 45000,
      ...options
    };

    if (method.toUpperCase() === "POST" && data) {
      config.data = data;
    } else if (data) {
      config.params = data;
    }

    const response = await axios(config);
    return response.data;
  } catch (err) {
    const status = err.response?.status;
    // Retry once with Puppeteer if we get 403 Forbidden
    if (status === 403 && !options._retried) {
      console.warn("[MakkiHelper] Request failed with 403. Attempting Puppeteer bypass...");
      if (fs.existsSync(SESSION_FILE)) {
        try { fs.unlinkSync(SESSION_FILE); } catch {}
      }
      await getCookies(true); // Force get new cookies
      return makeRequest(endpoint, method, data, { ...options, _retried: true });
    }
    throw err;
  }
}

/**
 * Fetch all available voices
 */
async function getVoices() {
  if (voicesCache) return voicesCache;

  try {
    const data = await makeRequest("/voices");
    if (data && Array.isArray(data.voices)) {
      voicesCache = data.voices;
      return voicesCache;
    }
    throw new Error("Invalid voices format returned from API.");
  } catch (err) {
    console.error("[MakkiHelper] Failed to fetch voices:", err.message);
    throw err;
  }
}

/**
 * Generate speech from text
 */
async function generateSpeech(text, voiceIndex, pitch = 1.0, rate = 1.0) {
  try {
    const payload = {
      text,
      voiceIndex: parseInt(voiceIndex, 10),
      pitch: parseFloat(pitch),
      rate: parseFloat(rate)
    };

    const buffer = await makeRequest("/tts", "POST", payload, {
      responseType: "arraybuffer"
    });

    return Buffer.from(buffer);
  } catch (err) {
    console.error("[MakkiHelper] Failed to generate speech:", err.message);
    throw err;
  }
}

module.exports = {
  getCookies,
  makeRequest,
  getVoices,
  generateSpeech
};
