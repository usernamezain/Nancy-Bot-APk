// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Urdu Novels Plugin (.unovel)
//  Browse, search, and download Urdu novels. Powered by AHM7xMakki UNovelSter API.
//  Commands: .unovel, .novel, .urdunovel, .novelster
// ─────────────────────────────────────────────────────────────────────────────

const { fetchBuffer } = require("../../../lib/utils");
const makki = require("../../../lib/makki");
const NodeCache = require("node-cache");

// User state cache (stores last loaded list of categories, authors, series, or novels)
const stateCache = new NodeCache({ stdTTL: 1800 }); // Cache expires in 30 minutes

module.exports = {
  name: "unovel",
  aliases: ["novel", "urdunovel", "novelster"],
  category: "fun",
  description: "Browse, search, and download thousands of Urdu novels as PDF.",
  usage: ".unovel [search <query> | categories | authors | series | list <num> | read <num>]",
  example: ".unovel search peer",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const sender = m.sender || raw.key.participant || from;

    const react = async (emoji) => {
      await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
    };

    // ── Helper: Get cache state ──
    const getCacheState = () => stateCache.get(sender);
    // ── Helper: Set cache state ──
    const setCacheState = (state) => stateCache.set(sender, state);

    // ── Help screen: .unovel (no args) ──
    if (args.length === 0) {
      const helpText =
        `📚 *URDU NOVELS LIBRARY (UNovelSter)*\n\n` +
        `Search and download thousands of Urdu novels as PDF completely free!\n\n` +
        `*Commands:*\n` +
        `• \`.unovel <search_query>\` — Search a novel (e.g. \`.unovel peer\`)\n` +
        `• \`.unovel categories\` — Browse novels by category\n` +
        `• \`.unovel authors\` — Browse by popular Urdu authors\n` +
        `• \`.unovel series\` — Browse novels in ongoing series\n` +
        `• \`.unovel list <num>\` — List novels under selected category/author/series\n` +
        `• \`.unovel read <num>\` — Fetch details and download novel PDF\n\n` +
        `— _Nancy Bot Platform | Powered by Mughal Dev_`;
      return sock.sendMessage(from, { text: helpText }, { quoted: raw });
    }

    const subCommand = args[0].toLowerCase();

    // ── Browse Categories: .unovel categories ──
    if (subCommand === "categories" || subCommand === "cats") {
      await react("⏳");
      const loading = await sock.sendMessage(from, { text: "📚 *Loading Urdu Novel Categories...*" }, { quoted: raw });
      try {
        const data = await makki.makeRequest("/unovel?action=categories");
        if (!data || !data.categories || data.categories.length === 0) {
          throw new Error("No categories returned from API.");
        }

        setCacheState({ type: "categories", items: data.categories });

        let listText = `📚 *Urdu Novel Categories* (${data.categories.length})\n\n`;
        data.categories.forEach((cat, index) => {
          listText += `${index + 1}. *${cat.name}*\n`;
        });
        listText += `\n💡 *Reply with:* \`.unovel list <number>\` to view novels in that category.`;

        await react("✅");
        await sock.sendMessage(from, { text: listText, edit: loading.key });
      } catch (err) {
        console.error("[unovel categories] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to load categories: ${err.message}`, edit: loading.key });
      }
      return;
    }

    // ── Browse Authors: .unovel authors ──
    if (subCommand === "authors" || subCommand === "writer") {
      await react("⏳");
      const loading = await sock.sendMessage(from, { text: "✍️ *Loading Urdu Novel Authors...*" }, { quoted: raw });
      try {
        const data = await makki.makeRequest("/unovel?action=authors");
        if (!data || !data.authors || data.authors.length === 0) {
          throw new Error("No authors returned from API.");
        }

        setCacheState({ type: "authors", items: data.authors });

        let listText = `✍️ *Urdu Novel Authors* (${data.authors.length})\n\n`;
        data.authors.forEach((auth, index) => {
          listText += `${index + 1}. *${auth.name}*\n`;
        });
        listText += `\n💡 *Reply with:* \`.unovel list <number>\` to view novels by that author.`;

        await react("✅");
        await sock.sendMessage(from, { text: listText, edit: loading.key });
      } catch (err) {
        console.error("[unovel authors] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to load authors: ${err.message}`, edit: loading.key });
      }
      return;
    }

    // ── Browse Series: .unovel series ──
    if (subCommand === "series") {
      await react("⏳");
      const loading = await sock.sendMessage(from, { text: "🎭 *Loading Urdu Novel Series...*" }, { quoted: raw });
      try {
        const data = await makki.makeRequest("/unovel?action=series");
        if (!data || !data.series || data.series.length === 0) {
          throw new Error("No series returned from API.");
        }

        setCacheState({ type: "series", items: data.series });

        let listText = `🎭 *Urdu Novel Series* (${data.series.length})\n\n`;
        data.series.forEach((ser, index) => {
          listText += `${index + 1}. *${ser.name}*\n`;
        });
        listText += `\n💡 *Reply with:* \`.unovel list <number>\` to view novels in that series.`;

        await react("✅");
        await sock.sendMessage(from, { text: listText, edit: loading.key });
      } catch (err) {
        console.error("[unovel series] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to load series: ${err.message}`, edit: loading.key });
      }
      return;
    }

    // ── List Category/Author/Series Novels: .unovel list <num> ──
    if (subCommand === "list") {
      const indexNum = parseInt(args[1], 10);
      if (isNaN(indexNum)) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a valid list item number.\nExample: \`.unovel list 2\`" }, { quoted: raw });
      }

      const state = getCacheState();
      if (!state || !["categories", "authors", "series"].includes(state.type)) {
        return sock.sendMessage(from, { text: "❌ No active browse session. Run \`.unovel categories\`, \`.unovel authors\`, or \`.unovel series\` first." }, { quoted: raw });
      }

      const selectedItem = state.items[indexNum - 1];
      if (!selectedItem) {
        return sock.sendMessage(from, { text: `❌ Item number \`${indexNum}\` not found in current list.` }, { quoted: raw });
      }

      await react("⏳");
      const loading = await sock.sendMessage(from, { text: `📂 *Loading novels for "${selectedItem.name}"...*` }, { quoted: raw });

      try {
        const novelsData = await makki.makeRequest(`/unovel?action=novels&url=${encodeURIComponent(selectedItem.url)}`);
        if (!novelsData || !novelsData.novels || novelsData.novels.length === 0) {
          throw new Error("No novels found under this section.");
        }

        setCacheState({ type: "novels", items: novelsData.novels });

        let listText = `📂 *Novels under "${selectedItem.name}"* (${novelsData.novels.length} found)\n\n`;
        // Show first 30 novels to avoid exceeding message character limits
        const displayList = novelsData.novels.slice(0, 30);
        displayList.forEach((n, idx) => {
          listText += `${idx + 1}. *${n.title.replace(" Novel By ", "* by *")}*\n`;
        });

        if (novelsData.novels.length > 30) {
          listText += `\n_...and ${novelsData.novels.length - 30} more novels!_\n`;
        }

        listText += `\n💡 *Reply with:* \`.unovel read <number>\` to view novel details and download PDF.`;

        await react("✅");
        await sock.sendMessage(from, { text: listText, edit: loading.key });
      } catch (err) {
        console.error("[unovel list] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to list novels: ${err.message}`, edit: loading.key });
      }
      return;
    }

    // ── Fetch Details & PDF Download: .unovel read <num> ──
    if (subCommand === "read" || subCommand === "dl" || subCommand === "download") {
      const indexNum = parseInt(args[1], 10);
      if (isNaN(indexNum)) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a valid novel number.\nExample: \`.unovel read 3\`" }, { quoted: raw });
      }

      const state = getCacheState();
      if (!state || state.type !== "novels") {
        return sock.sendMessage(from, { text: "❌ No active novels list session. Search for a novel or view a category list first." }, { quoted: raw });
      }

      const selectedNovel = state.items[indexNum - 1];
      if (!selectedNovel) {
        return sock.sendMessage(from, { text: `❌ Novel number \`${indexNum}\` not found in current list.` }, { quoted: raw });
      }

      await react("⏳");
      const loading = await sock.sendMessage(from, { text: `📖 *Fetching details for:* _${selectedNovel.title}_...` }, { quoted: raw });

      try {
        const detailData = await makki.makeRequest(`/unovel?action=detail&url=${encodeURIComponent(selectedNovel.url)}`);
        if (!detailData || !detailData.ok) {
          throw new Error("Failed to retrieve novel details.");
        }

        const metadata = detailData.metadata || {};
        let detailText = 
          `📖 *URDU NOVEL DETAILS*\n\n` +
          `• *Title:* ${metadata["Novel Name"] || selectedNovel.title}\n` +
          `• *Author:* ${metadata["Writer Name"] || "Unknown"}\n` +
          `• *File Size:* ${metadata["File Size"] || "Unknown"}\n` +
          `• *File Type:* ${metadata["File Type"] || "PDF Format"}\n\n`;

        if (detailData.youtubeLinks && detailData.youtubeLinks.length > 0) {
          detailText += `🎬 *Audio Playlists (YouTube):*\n`;
          detailData.youtubeLinks.forEach(yt => {
            detailText += `• _${yt.text}:_ ${yt.url}\n`;
          });
          detailText += `\n`;
        }

        if (detailData.downloadLinks && detailData.downloadLinks.length > 0) {
          const dl = detailData.downloadLinks[0];
          detailText += `💾 *Direct PDF Link:* ${dl.originalUrl || dl.url}\n\n`;
          
          await sock.sendMessage(from, { text: detailText, edit: loading.key });
          
          // Attempt direct PDF download and send
          await react("📥");
          const dlStatusMsg = await sock.sendMessage(from, { text: `📥 *Downloading Novel PDF file (${metadata["File Size"] || "Unknown"}). Please wait...*` }, { quoted: raw });
          
          try {
            const pdfBuffer = await fetchBuffer(dl.url, { timeout: 90000 });
            if (!pdfBuffer || pdfBuffer.length < 1000) {
              throw new Error("Downloaded PDF file is empty or corrupted.");
            }

            await react("📦");
            await sock.sendMessage(from, { text: "📦 *Uploading PDF to WhatsApp...*", edit: dlStatusMsg.key });
            
            const filename = `${metadata["Novel Name"] || selectedNovel.title} - ${metadata["Writer Name"] || "Writer"}.pdf`.replace(/[^a-zA-Z0-9.-]/g, "_");
            await sock.sendMessage(from, {
              document: pdfBuffer,
              mimetype: "application/pdf",
              fileName: filename,
              caption: `📖 *${metadata["Novel Name"] || selectedNovel.title}* By *${metadata["Writer Name"] || "Writer"}*\n\n_Nancy Bot | Urdu Novels Library_`
            }, { quoted: raw });
            
            await sock.sendMessage(from, { delete: dlStatusMsg.key }).catch(() => {});
            await react("✅");

          } catch (dlErr) {
            console.error("[unovel read] PDF download failed:", dlErr.message);
            await react("⚠️");
            await sock.sendMessage(from, { 
              text: `⚠️ *Direct PDF Send Failed:* ${dlErr.message}\n\n🔗 You can still download the novel PDF directly here:\n👉 ${dl.originalUrl || dl.url}`,
              edit: dlStatusMsg.key
            });
          }
        } else {
          await sock.sendMessage(from, { text: detailText + `❌ No PDF download links available for this novel.`, edit: loading.key });
          await react("❌");
        }

      } catch (err) {
        console.error("[unovel read] Error:", err.message);
        await react("❌");
        await sock.sendMessage(from, { text: `❌ Failed to load novel details: ${err.message}`, edit: loading.key });
      }
      return;
    }

    // ── Search novels (Default fallback for direct query / search subcommand) ──
    const searchTerms = subCommand === "search" ? args.slice(1).join(" ").trim() : args.join(" ").trim();
    if (!searchTerms) {
      return sock.sendMessage(from, { text: "⚠️ Please provide a search query.\nExample: \`.unovel search peer\`" }, { quoted: raw });
    }

    await react("⏳");
    const loading = await sock.sendMessage(from, { text: `🔎 *Searching for Urdu novels: "${searchTerms}"...*` }, { quoted: raw });

    try {
      const data = await makki.makeRequest(`/unovel?action=search&q=${encodeURIComponent(searchTerms)}`);
      if (!data || !data.novels || data.novels.length === 0) {
        await react("❌");
        return sock.sendMessage(from, { text: `❌ No novels found matching "${searchTerms}".`, edit: loading.key });
      }

      setCacheState({ type: "novels", items: data.novels });

      let listText = `🔎 *Search Results for: "${searchTerms}"* (${data.novels.length} found)\n\n`;
      const displayList = data.novels.slice(0, 30);
      displayList.forEach((n, idx) => {
        listText += `${idx + 1}. *${n.title.replace(" Novel By ", "* by *")}*\n`;
      });

      if (data.novels.length > 30) {
        listText += `\n_...and ${data.novels.length - 30} more novels!_\n`;
      }

      listText += `\n💡 *Reply with:* \`.unovel read <number>\` to view details and download PDF.`;

      await react("✅");
      await sock.sendMessage(from, { text: listText, edit: loading.key });
    } catch (err) {
      console.error("[unovel search] Error:", err.message);
      await react("❌");
      await sock.sendMessage(from, { text: `❌ Search query failed: ${err.message}`, edit: loading.key });
    }
  }
};
