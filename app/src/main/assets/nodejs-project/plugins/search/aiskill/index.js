const fs = require("fs-extra");
const path = require("path");
const AdmZip = require("adm-zip");

module.exports = {
  name: "aiskill",
  aliases: ["skill", "askill", "searchskill"],
  category: "search",
  description: "Search, view structure of, and download AI agent skills from the local index.",
  usage: "-aiskill [search <query> | view <id> | download <id>]",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    // Resolve sub-command or treat freeform text as a search query
    const sub = args[0]?.toLowerCase();

    const indexFile = path.resolve(__dirname, "../../../node_modules/ani-skills/skills_index.json");
    const skillsDir = path.resolve(__dirname, "../../../node_modules/ani-skills/skills");

    if (!fs.existsSync(indexFile)) {
      return sock.sendMessage(from, { text: "❌ *Error:* The `ani-skills` index was not found on disk. Please make sure the package is installed." }, { quoted: raw });
    }

    if (!sub || !["search", "view", "download"].includes(sub)) {
      // If there is any argument but it is not a sub-command, treat it as a direct search query
      if (args.length > 0) {
        return handleSearch(args.join(" "));
      }

      const menu = 
        `🤖 *乂 NANCY AI-SKILL CONTROLLER 乂*\n\n` +
        `Manage and download skills from the \`ani-skills\` library.\n\n` +
        `*Commands:*\n` +
        `• \`-aiskill search <query>\` — Search for available skills.\n` +
        `• \`-aiskill view <id>\` — View the files & folders inside a skill.\n` +
        `• \`-aiskill download <id>\` — Zip and download a skill directly to this chat.\n\n` +
        `— _Powered by Mughal Dev_`;
      return sock.sendMessage(from, { text: menu }, { quoted: raw });
    }

    const query = args.slice(1).join(" ").trim();

    if (sub === "search") {
      if (!query) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a search query.\n*Example:* `-aiskill search gsap`" }, { quoted: raw });
      }
      return handleSearch(query);
    }

    if (sub === "view") {
      if (!query) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a skill ID.\n*Example:* `-aiskill view add-tests`" }, { quoted: raw });
      }
      return handleView(query);
    }

    if (sub === "download") {
      if (!query) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a skill ID.\n*Example:* `-aiskill download add-tests`" }, { quoted: raw });
      }
      return handleDownload(query);
    }

    async function handleSearch(searchQuery) {
      try {
        const index = await fs.readJson(indexFile);
        const q = searchQuery.toLowerCase();

        const matches = index.filter(item => 
          item.id.toLowerCase().includes(q) || 
          item.name.toLowerCase().includes(q) || 
          (item.description && item.description.toLowerCase().includes(q))
        );

        if (matches.length === 0) {
          return sock.sendMessage(from, { text: `🔍 No skills matching *"${searchQuery}"* were found.` }, { quoted: raw });
        }

        let response = `🔍 *Search Results for "${searchQuery}" (${matches.length} matches):*\n\n`;
        const displayLimit = 15;
        const itemsToDisplay = matches.slice(0, displayLimit);

        itemsToDisplay.forEach((item, index) => {
          response += `*${index + 1}. ${item.name}* (ID: \`${item.id}\`)\n`;
          if (item.description) {
            response += `   _${item.description.slice(0, 150)}${item.description.length > 150 ? "..." : ""}_\n`;
          }
          response += `\n`;
        });

        if (matches.length > displayLimit) {
          response += `_...and ${matches.length - displayLimit} more matches. Simplify search query to refine._\n\n`;
        }

        response += `💡 *Tip:* Type \`-aiskill view <id>\` to see files, or \`-aiskill download <id>\` to get it directly on WhatsApp.`;
        return sock.sendMessage(from, { text: response }, { quoted: raw });
      } catch (err) {
        console.error(err);
        return sock.sendMessage(from, { text: "❌ Failed to read skills index." }, { quoted: raw });
      }
    }

    async function handleView(skillId) {
      try {
        const index = await fs.readJson(indexFile);
        const skill = index.find(item => item.id.toLowerCase() === skillId.toLowerCase());

        if (!skill) {
          return sock.sendMessage(from, { text: `❌ Skill ID \`${skillId}\` not found in the index.` }, { quoted: raw });
        }

        const skillPath = path.join(skillsDir, skill.id);
        if (!fs.existsSync(skillPath)) {
          return sock.sendMessage(from, { text: `❌ Skill directory for \`${skill.id}\` does not exist.` }, { quoted: raw });
        }

        const fileList = [];
        async function traverse(dir, relativeTo = "") {
          const files = await fs.readdir(dir);
          for (const file of files) {
            const fullPath = path.join(dir, file);
            const relPath = relativeTo ? `${relativeTo}/${file}` : file;
            const stat = await fs.stat(fullPath);
            if (stat.isDirectory()) {
              fileList.push({ name: `${relPath}/`, isDir: true });
              await traverse(fullPath, relPath);
            } else {
              fileList.push({ name: relPath, size: stat.size, isDir: false });
            }
          }
        }

        await traverse(skillPath);

        let response = `📂 *Skill Structure for \`${skill.name}\`*\n\n`;
        response += `• *ID:* \`${skill.id}\`\n`;
        response += `• *Description:* _${skill.description || "N/A"}_\n\n`;
        response += `*Files & Folders found:*\n`;

        fileList.sort((a, b) => a.name.localeCompare(b.name)).forEach(item => {
          if (item.isDir) {
            response += `📁 \`${item.name}\`\n`;
          } else {
            const sizeKB = (item.size / 1024).toFixed(1);
            response += `📄 \`${item.name}\` (${sizeKB} KB)\n`;
          }
        });

        response += `\n❓ *Do you want to download this skill?*\nType \`-aiskill download ${skill.id}\` to receive it directly as a ZIP file.`;
        return sock.sendMessage(from, { text: response }, { quoted: raw });
      } catch (err) {
        console.error(err);
        return sock.sendMessage(from, { text: `❌ Failed to view skill \`${skillId}\`.` }, { quoted: raw });
      }
    }

    async function handleDownload(skillId) {
      try {
        const index = await fs.readJson(indexFile);
        const skill = index.find(item => item.id.toLowerCase() === skillId.toLowerCase());

        if (!skill) {
          return sock.sendMessage(from, { text: `❌ Skill ID \`${skillId}\` not found in the index.` }, { quoted: raw });
        }

        const skillPath = path.join(skillsDir, skill.id);
        if (!fs.existsSync(skillPath)) {
          return sock.sendMessage(from, { text: `❌ Skill directory for \`${skill.id}\` does not exist.` }, { quoted: raw });
        }

        await sock.sendMessage(from, { react: { text: "⏳", key: raw.key } });
        const waitMsg = await sock.sendMessage(from, { text: `📦 Zipping skill *"${skill.name}"*...` }, { quoted: raw });

        // Compile zip
        const zip = new AdmZip();
        zip.addLocalFolder(skillPath);
        const zipBuffer = zip.toBuffer();

        await sock.sendMessage(from, { text: `📤 Sending ZIP file to WhatsApp...`, edit: waitMsg.key });

        // Send document
        await sock.sendMessage(from, {
          document: zipBuffer,
          mimetype: "application/zip",
          fileName: `${skill.id}.zip`,
          caption: `🤖 *Nancy Skill Download*\n\n• *Name:* ${skill.name}\n• *ID:* \`${skill.id}\`\n• *Bytes:* ${zipBuffer.length} bytes\n\n— _Powered by Mughal Dev_`
        }, { quoted: raw });

        await sock.sendMessage(from, { delete: waitMsg.key }).catch(() => {});
        await sock.sendMessage(from, { react: { text: "✅", key: raw.key } }).catch(() => {});
      } catch (err) {
        console.error(err);
        await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
        return sock.sendMessage(from, { text: `❌ Failed to download skill \`${skillId}\`: ${err.message}` }, { quoted: raw });
      }
    }
  }
};
