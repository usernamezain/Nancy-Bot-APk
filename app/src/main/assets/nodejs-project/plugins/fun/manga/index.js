// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Manga Reader & Downloader Plugin (.manga)
//  Browse, search, and read/download manga. Powered by AHM7xMakki MangaSter API.
//  Commands: .manga, .mangas, .readmanga, .mangaster
// ─────────────────────────────────────────────────────────────────────────────

const { fetchBuffer } = require("../../../lib/utils");
const makki = require("../../../lib/makki");
const NodeCache = require("node-cache");
const AdmZip = require("adm-zip");

// User state cache (stores last loaded list of search results, chapters, and page URLs)
const stateCache = new NodeCache({ stdTTL: 1800 }); // Cache expires in 30 minutes

// Helper function to handle limited concurrency parallel downloads
async function limitConcurrency(tasks, limit) {
  const results = [];
  const executing = new Set();
  for (const task of tasks) {
    const p = Promise.resolve().then(() => task());
    results.push(p);
    executing.add(p);
    const clean = () => executing.delete(p);
    p.then(clean, clean);
    if (executing.size >= limit) {
      await Promise.race(executing);
    }
  }
  return Promise.all(results);
}

// Download image helper with automatic retries
async function downloadWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const buffer = await fetchBuffer(url, { timeout: 30000 });
      if (buffer && buffer.length > 1000) return buffer;
    } catch (e) {
      if (attempt === retries) throw e;
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  throw new Error(`Failed after ${retries} attempts`);
}

module.exports = {
  name: "manga",
  aliases: ["mangas", "readmanga", "mangaster"],
  category: "fun",
  description: "Search, browse chapters, and read or download manga as CBZ booklets.",
  usage: ".manga [search <query> | list <manga_num> [page] | read <chapter_num> | page <page_num> | zip]",
  example: ".manga solo leveling",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const sender = m.sender || raw.key.participant || from;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // Helper functions for user state
    const getCacheState = () => stateCache.get(sender);
    const setCacheState = (state) => stateCache.set(sender, state);

    // ── Help screen: .manga (no args) ──
    if (args.length === 0) {
      const helpText =
        `📚 *MANGAS LIBRARY (MangaSter)*\n\n` +
        `Search, browse chapters, and read manga directly on WhatsApp!\n\n` +
        `*Commands:*\n` +
        `• \`.manga <query>\` — Search a manga (e.g. \`.manga solo leveling\`)\n` +
        `• \`.manga list <num> [page]\` — List manga chapters (e.g. \`.manga list 1\`)\n` +
        `• \`.manga read <num>\` — Load chapter details & pages (e.g. \`.manga read 2\`)\n` +
        `• \`.manga page <num>\` — Read a specific page of loaded chapter (e.g. \`.manga page 1\`)\n` +
        `• \`.manga zip\` — Download complete chapter as a CBZ booklet\n\n` +
        `💡 _Use \`.manga search <query>\` if the search matches a command._\n\n` +
        `— _Nancy Bot Platform | Powered by Mughal Dev_`;
      return sock.sendMessage(from, { text: helpText }, { quoted: raw });
    }

    const subCommand = args[0].toLowerCase();

    // ── List Chapters: .manga list <manga_num> [page] ──
    if (subCommand === "list" || subCommand === "chapters") {
      const indexNum = parseInt(args[1], 10);
      const pageNum = parseInt(args[2], 10) || 1;

      if (isNaN(indexNum)) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a valid manga number.\nExample: \`.manga list 1\`" }, { quoted: raw });
      }

      const state = getCacheState();
      if (!state || !state.items || (state.type !== "search" && state.type !== "chapters")) {
        return sock.sendMessage(from, { text: "❌ No active search session. Search for a manga first using \`.manga <query>\`." }, { quoted: raw });
      }

      // If we are listing from search, grab the manga. If we are paginating chapters, grab the cached manga.
      const selectedManga = state.type === "search" ? state.items[indexNum - 1] : state.manga;
      if (!selectedManga) {
        return sock.sendMessage(from, { text: `❌ Manga number \`${indexNum}\` not found in current search results.` }, { quoted: raw });
      }

      await react("⏳");
      const loading = await sock.sendMessage(from, { text: `🧭 *Loading chapters for "${selectedManga.name}"...*` }, { quoted: raw });

      try {
        const mangaId = selectedManga.sourceId || selectedManga.id;
        const chaptersData = await makki.makeRequest(`/manga?action=chapters&id=${mangaId}`);
        if (!chaptersData || !chaptersData.success || !chaptersData.chapters || chaptersData.chapters.length === 0) {
          throw new Error("No chapters found or API request failed.");
        }

        const chapters = chaptersData.chapters;
        const itemsPerPage = 30;
        const totalPages = Math.ceil(chapters.length / itemsPerPage);
        
        if (pageNum < 1 || pageNum > totalPages) {
          await react("⚠️");
          return sock.sendMessage(from, { text: `❌ Invalid page number. Total pages available: ${totalPages}` }, { quoted: raw });
        }

        const startIndex = (pageNum - 1) * itemsPerPage;
        const endIndex = Math.min(startIndex + itemsPerPage, chapters.length);
        const pageItems = chapters.slice(startIndex, endIndex);

        // Cache full list & displayed slice
        setCacheState({
          type: "chapters",
          manga: selectedManga,
          items: chapters,
          displayed: pageItems,
          currentPage: pageNum,
          totalPages: totalPages
        });

        let listText = `📖 *Chapters: ${selectedManga.name}*\n`;
        listText += `Total Chapters: *${chapters.length}* | Page: *${pageNum}* of *${totalPages}*\n\n`;

        pageItems.forEach((ch, idx) => {
          const displayIdx = startIndex + idx + 1;
          const chName = ch.name === "Chapter" ? `Chapter ${ch.number}` : `${ch.name} ${ch.number}`;
          listText += `${idx + 1}. *${chName}*\n`;
        });

        listText += `\n💡 *Reply with:* \`.manga read <number>\` to view a chapter from the list above.\n`;
        if (totalPages > 1) {
          listText += `💡 *Reply with:* \`.manga list ${indexNum} <page_num>\` to view other pages (e.g. \`.manga list ${indexNum} 2\`).\n`;
        }

        await react("✅");
        await sock.sendMessage(from, { text: listText, edit: loading.key });
      } catch (err) {
        console.error("[manga list] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to load chapters: ${err.message}`, edit: loading.key });
      }
      return;
    }

    // ── Load Chapter Details: .manga read <chapter_num> ──
    if (subCommand === "read" || subCommand === "chapter") {
      const indexNum = parseInt(args[1], 10);
      if (isNaN(indexNum)) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a valid chapter number.\nExample: \`.manga read 2\`" }, { quoted: raw });
      }

      const state = getCacheState();
      if (!state || state.type !== "chapters" || !state.displayed) {
        return sock.sendMessage(from, { text: "❌ No active chapter list. List chapters first using \`.manga list <manga_num>\`." }, { quoted: raw });
      }

      const selectedChapter = state.displayed[indexNum - 1];
      if (!selectedChapter) {
        return sock.sendMessage(from, { text: `❌ Chapter number \`${indexNum}\` not found in current displayed page list.` }, { quoted: raw });
      }

      await react("⏳");
      const chName = selectedChapter.name === "Chapter" ? `Chapter ${selectedChapter.number}` : `${selectedChapter.name} ${selectedChapter.number}`;
      const loading = await sock.sendMessage(from, { text: `📖 *Loading pages for "${state.manga.name} - ${chName}"...*` }, { quoted: raw });

      try {
        const chapterId = selectedChapter.chapterId || selectedChapter.id;
        const pagesData = await makki.makeRequest(`/manga?action=pages&id=${chapterId}`);
        if (!pagesData || !pagesData.success || !pagesData.pages || pagesData.pages.length === 0) {
          throw new Error("No pages found for this chapter or API request failed.");
        }

        // Cache the chapter details & pages
        setCacheState({
          type: "pages",
          manga: state.manga,
          chapter: selectedChapter,
          chapterName: chName,
          items: pagesData.pages,
          currentPage: 0 // Index of the page currently reading
        });

        const detailText =
          `📖 *MANGA CHAPTER DETAILS*\n\n` +
          `• *Manga:* ${state.manga.name}\n` +
          `• *Chapter:* ${chName}\n` +
          `• *Total Pages:* ${pagesData.pages.length}\n\n` +
          `*Options:*\n` +
          `👉 Reply \`.manga page 1\` to start reading inline in chat.\n` +
          `👉 Reply \`.manga zip\` (or \`.manga download\`) to download this complete chapter as a CBZ booklet.\n\n` +
          `— _Nancy Bot Platform | Powered by Mughal Dev_`;

        await react("✅");
        await sock.sendMessage(from, { text: detailText, edit: loading.key });
      } catch (err) {
        console.error("[manga read] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to load chapter pages: ${err.message}`, edit: loading.key });
      }
      return;
    }

    // ── Read Inline Page: .manga page <page_num> ──
    if (subCommand === "page" || subCommand === "view") {
      const pageNum = parseInt(args[1], 10);
      if (isNaN(pageNum)) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a valid page number.\nExample: \`.manga page 1\`" }, { quoted: raw });
      }

      const state = getCacheState();
      if (!state || state.type !== "pages" || !state.items) {
        return sock.sendMessage(from, { text: "❌ No active chapter pages loaded. Load a chapter first using \`.manga read <chapter_num>\`." }, { quoted: raw });
      }

      if (pageNum < 1 || pageNum > state.items.length) {
        return sock.sendMessage(from, { text: `❌ Page number out of range (1 - ${state.items.length}).` }, { quoted: raw });
      }

      await react("⏳");
      const targetPage = state.items[pageNum - 1];

      try {
        const imageBuffer = await fetchBuffer(targetPage.url, { timeout: 30000 });
        if (!imageBuffer || imageBuffer.length < 1000) {
          throw new Error("Failed to download page image.");
        }

        // Update current reading page
        state.currentPage = pageNum - 1;
        setCacheState(state);

        await react("📖");
        const nextPrompt = pageNum < state.items.length 
          ? `\n\n💡 _Reply with \`.manga page ${pageNum + 1}\` for next page._`
          : `\n\n🎉 _End of chapter!_`;

        await sock.sendMessage(from, {
          image: imageBuffer,
          caption: `📖 *${state.manga.name}*\n` +
                   `• Chapter: _${state.chapterName}_\n` +
                   `• Page: *${pageNum}* / *${state.items.length}*${nextPrompt}\n\n` +
                   `— _Nancy Bot Mangas_`
        }, { quoted: raw });

      } catch (err) {
        console.error("[manga page] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to display page ${pageNum}: ${err.message}` }, { quoted: raw });
      }
      return;
    }

    // ── Download Chapter Booklet: .manga zip / cbz / download / dl ──
    if (subCommand === "zip" || subCommand === "cbz" || subCommand === "download" || subCommand === "dl") {
      const state = getCacheState();
      if (!state || state.type !== "pages" || !state.items) {
        return sock.sendMessage(from, { text: "❌ No active chapter pages loaded. Load a chapter first using \`.manga read <chapter_num>\`." }, { quoted: raw });
      }

      await react("⏳");
      const statusMsg = await sock.sendMessage(from, { 
        text: `📥 *Downloading all ${state.items.length} pages of "${state.manga.name} - ${state.chapterName}"...*` 
      }, { quoted: raw });

      try {
        const zip = new AdmZip();
        
        // Prepare download tasks
        const tasks = state.items.map((page) => async () => {
          try {
            const buffer = await downloadWithRetry(page.url);
            
            // Extract file extension
            let ext = ".png";
            try {
              const urlPath = new URL(page.url).pathname;
              const match = urlPath.match(/\.([a-zA-Z0-9]+)$/);
              if (match) ext = `.${match[1]}`;
            } catch (e) {}

            const filename = `${String(page.index + 1).padStart(3, "0")}${ext}`;
            zip.addFile(filename, buffer);
          } catch (err) {
            console.error(`[manga zip] Failed to download page index ${page.index}:`, err.message);
            throw err;
          }
        });

        // Download concurrently in batches of 5
        await limitConcurrency(tasks, 5);

        await react("📦");
        await sock.sendMessage(from, { text: `📦 *Compiling pages into CBZ booklet...*`, edit: statusMsg.key });

        const zipBuffer = zip.toBuffer();
        if (!zipBuffer || zipBuffer.length < 1000) {
          throw new Error("Compiled ZIP buffer is empty.");
        }

        await react("📤");
        await sock.sendMessage(from, { text: `📤 *Uploading booklet to WhatsApp...*`, edit: statusMsg.key });

        const cleanMangaName = state.manga.name.replace(/[^a-zA-Z0-9]/g, "_");
        const cleanChName = state.chapterName.replace(/[^a-zA-Z0-9]/g, "_");
        const fileName = `${cleanMangaName}_${cleanChName}_MangaSter_NancyBot.cbz`;

        await sock.sendMessage(from, {
          document: zipBuffer,
          mimetype: "application/zip",
          fileName: fileName,
          caption: `📖 *${state.manga.name}* — *${state.chapterName}*\n\n` +
                   `• Total pages: ${state.items.length}\n` +
                   `• Format: CBZ (Manga Booklet)\n\n` +
                   `— _Nancy Bot | Mangas Library_`
        }, { quoted: raw });

        await sock.sendMessage(from, { delete: statusMsg.key }).catch(() => {});
        await react("✅");

      } catch (err) {
        console.error("[manga zip] Compile failed:", err.message);
        await react("❌");
        await sock.sendMessage(from, { 
          text: `❌ *Failed to compile booklet:* ${err.message}\n\n💡 _You can still read the pages inline using \`.manga page <num>\`._`,
          edit: statusMsg.key 
        });
      }
      return;
    }

    // ── Search Manga: .manga <search_terms> / .manga search <search_terms> ──
    const searchTerms = subCommand === "search" ? args.slice(1).join(" ").trim() : args.join(" ").trim();
    if (!searchTerms) {
      return sock.sendMessage(from, { text: "⚠️ Please specify a search query.\nExample: \`.manga solo leveling\`" }, { quoted: raw });
    }

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: `🔎 *Searching for manga: "${searchTerms}"...*` }, { quoted: raw });

    try {
      const data = await makki.makeRequest(`/manga?action=search&q=${encodeURIComponent(searchTerms)}`);
      if (!data || !data.success || !data.results || data.results.length === 0) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ No manga found matching "${searchTerms}".`, edit: loading.key });
      }

      // Cache search results
      setCacheState({
        type: "search",
        items: data.results
      });

      let listText = `🔎 *Manga Results for: "${searchTerms}"* (${data.results.length} found)\n\n`;
      
      // Limit list output to 20 items to fit in one message comfortably
      const displayResults = data.results.slice(0, 20);
      displayResults.forEach((manga, idx) => {
        listText += `${idx + 1}. *${manga.name}*\n`;
      });

      if (data.results.length > 20) {
        listText += `\n_...and ${data.results.length - 20} more results!_\n`;
      }

      listText += `\n💡 *Reply with:* \`.manga list <number>\` to view chapters of a manga.\n`;

      await react("✅");
      await sock.sendMessage(from, { text: listText, edit: loading.key });
    } catch (err) {
      console.error("[manga search] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Search query failed: ${err.message}`, edit: loading.key });
    }
  }
};
