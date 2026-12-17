// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Advanced Git Clone Downloader Plugin (.clone)
//  Downloads public GitHub repositories as ZIP archives, inspects content details,
//  extracts README previews, and calculates archive stats.
//  Commands: .clone, .gitclone, .gitdown
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const AdmZip = require("adm-zip");
const moment = require("moment-timezone");

module.exports = {
  name: "gitclone",
  aliases: ["gitdown", "gitzip"],
  category: "downloader",
  description: "Download a public GitHub repository as a ZIP archive, complete with file analysis and README metadata.",
  usage: ".gitclone <github_url_or_shorthand>",
  example: ".gitclone expressjs/express",

  async execute(sock, msg, args, config) {
    const { chatId, sender } = msg;
    const query = args[0];

    const react = async (emoji) => {
      await sock.sendMessage(chatId, { react: { text: emoji, key: msg.raw.key } }).catch(() => {});
    };

    if (!query) {
      return await sock.sendMessage(chatId, {
        text: `❌ *Error:* No GitHub URL or repository shorthand provided.\n\n*Usage:* \`${this.usage}\`\n*Example:* \`${this.example}\``
      }, { quoted: msg.raw });
    }

    // Regex to match full github URL or shorthand user/repo
    const urlRegex = /(?:https|git)(?::\/\/|@)github\.com[\/:]([^\/:]+)\/(.+)/i;
    const match = query.match(urlRegex);

    let user = "", repoName = "";
    if (match) {
      user = match[1];
      repoName = match[2].replace(".git", "").split("?")[0];
    } else if (query.includes("/")) {
      const parts = query.split("/");
      user = parts[0].trim();
      repoName = parts[1].trim();
    } else {
      return await sock.sendMessage(chatId, { text: "❌ *Invalid format.* Please provide a GitHub repository URL or shorthand like `username/repo`." }, { quoted: msg.raw });
    }

    await react("⏳");
    const progressMsg = await sock.sendMessage(chatId, { text: `🔍 Querying GitHub API for *${user}/${repoName}* details...` }, { quoted: msg.raw });

    try {
      // Fetch repo details from GitHub API to get default branch, stats, description
      const apiRes = await axios.get(`https://api.github.com/repos/${user}/${repoName}`, {
        headers: { "User-Agent": "NancyBot/1.0.0" },
        timeout: 15000
      });
      const repoData = apiRes.data;
      const defaultBranch = repoData.default_branch || "main";

      await sock.sendMessage(chatId, { text: `📥 Downloading ZIP archive for *${repoName}* (branch: ${defaultBranch})...`, edit: progressMsg.key });

      const zipUrl = `https://github.com/${user}/${repoName}/archive/refs/heads/${defaultBranch}.zip`;

      // Download zip file as arraybuffer
      const zipRes = await axios.get(zipUrl, {
        responseType: "arraybuffer",
        timeout: 45000,
        maxContentLength: 60 * 1024 * 1024, // Limit to 60MB to avoid timeouts / limits
        headers: { "User-Agent": "NancyBot/1.0.0" }
      });

      const zipBuffer = Buffer.from(zipRes.data);

      await sock.sendMessage(chatId, { text: `📦 Analyzing ZIP archive contents...`, edit: progressMsg.key });

      // Process zip with adm-zip
      let fileCount = 0;
      let dirCount = 0;
      let totalUncompressedSize = 0;
      let readmeContent = "";

      try {
        const zip = new AdmZip(zipBuffer);
        const entries = zip.getEntries();

        entries.forEach(entry => {
          if (entry.isDirectory) {
            dirCount++;
          } else {
            fileCount++;
            totalUncompressedSize += entry.header.size;

            // Search for README
            const name = entry.entryName.toLowerCase();
            if (name.endsWith("readme.md") && !readmeContent) {
              try {
                readmeContent = entry.getData().toString("utf8");
              } catch (e) {
                console.warn("[gitclone] Failed to decode readme:", e.message);
              }
            }
          }
        });
      } catch (zipErr) {
        console.error("[gitclone] Zip parsing failure:", zipErr.message);
      }

      // Format size in MB
      const sizeMB = (totalUncompressedSize / 1024 / 1024).toFixed(2);

      // Format README preview
      let readmePreview = "_No README.md file detected in repository._";
      if (readmeContent) {
        readmePreview = readmeContent.trim().slice(0, 350);
        if (readmeContent.length > 350) {
          readmePreview += "\n... (truncated)";
        }
      }

      // JID formatting for mentions
      const ownerJid = config.OWNER_NUMBER.includes("@") 
        ? config.OWNER_NUMBER 
        : `${config.OWNER_NUMBER}@s.whatsapp.net`;
      const ownerCleanNumber = config.OWNER_NUMBER.split("@")[0];
      const senderCleanNumber = sender.split("@")[0];

      // Formatted caption message
      let caption = 
        `🐙 *GITHUB ARCHIVE DOWNLOADER*\n\n` +
        `📦 *Repository:* ${user}/${repoName}\n` +
        `👤 *Owner:* @${ownerCleanNumber}\n` +
        `⚡ *Requested By:* @${senderCleanNumber}\n\n` +
        `📊 *Repository Statistics:*\n` +
        `• *Stars:* ${repoData.stargazers_count.toLocaleString()} ⭐\n` +
        `• *Forks:* ${repoData.forks_count.toLocaleString()} 🍴\n` +
        `• *Open Issues:* ${repoData.open_issues_count.toLocaleString()} ⚠️\n` +
        `• *Primary Language:* ${repoData.language || "Unknown"}\n` +
        `• *Description:* _${repoData.description || "No description provided."}_\n\n` +
        `📂 *Archive Contents Analysis:*\n` +
        `• *Total Files:* ${fileCount}\n` +
        `• *Total Folders:* ${dirCount}\n` +
        `• *Uncompressed Size:* ${sizeMB} MB\n\n` +
        `📝 *README Markdown Preview:*\n` +
        `\`\`\`\n` +
        `${readmePreview}\n` +
        `\`\`\`\n\n` +
        `— _Nancy Bot Downloader Service_`;

      await sock.sendMessage(chatId, {
        document: zipBuffer,
        fileName: `${repoName}.zip`,
        mimetype: "application/zip",
        caption: caption,
        mentions: [ownerJid, sender]
      }, { quoted: msg.raw });

      await react("✅");
      await sock.sendMessage(chatId, { delete: progressMsg.key }).catch(() => {});

    } catch (err) {
      console.error("[gitclone] Error:", err.message);
      await react("❌");

      let errorMsg = `❌ *Download Failed:* An error occurred while downloading the repository.`;
      if (err.response?.status === 404) {
        errorMsg = `❌ *Download Failed:* Repository *${user}/${repoName}* not found. Make sure it is public.`;
      } else if (err.message.includes("maxContentLength")) {
        errorMsg = `❌ *Download Failed:* Repository is too large (exceeds 60MB zip size limit).`;
      } else {
        errorMsg += ` (${err.message})`;
      }

      await sock.sendMessage(chatId, { text: errorMsg, edit: progressMsg.key });
    }
  }
};
