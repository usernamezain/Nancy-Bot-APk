// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — GitHub Search Plugin (.github)
//  Allows searching for repositories, viewing user profiles, or inspecting repository details.
//  Commands: .github, .gh, .repo, .gitrepo
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");
const moment = require("moment-timezone");

module.exports = {
  name: "github",
  aliases: ["gh", "repo", "gitrepo"],
  category: "search",
  description: "Search for a GitHub repository, user profile, or run a search query.",
  usage: ".github <username> | .github <username>/<repo> | .github search <query>",
  example: ".github search express",

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const firstArg = args[0];

    if (!firstArg) {
      return sock.sendMessage(from, {
        text: `🐙 *Nancy GitHub CLI Suite*\n\n` +
              `*Commands:*\n` +
              `• \`.github search <query>\` - Search for public repositories\n` +
              `• \`.github <username>\` - Inspect a GitHub user profile\n` +
              `• \`.github <username>/<repo>\` - View repository statistics\n\n` +
              `*Examples:*\n` +
              `👉 \`.github search nextjs\`\n` +
              `👉 \`.github usernamezain\`\n` +
              `👉 \`.github expressjs/express\`\n\n` +
              `— _Nancy Bot Platform | Powered by Mughal Dev_`
      }, { quoted: raw });
    }

    try {
      await sock.sendMessage(from, { react: { text: "🔍", key: raw.key } }).catch(() => {});

      // 1. Search Repositories
      if (firstArg.toLowerCase() === "search") {
        const query = args.slice(1).join(" ").trim();
        if (!query) {
          return sock.sendMessage(from, { text: "⚠️ Please specify a search query. Example: `.github search react`" }, { quoted: raw });
        }

        const res = await axios.get(`https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&per_page=10`, {
          headers: { "User-Agent": "NancyBot/1.0.0" },
          timeout: 15000
        });

        const repos = res.data?.items;
        if (!repos || repos.length === 0) {
          await sock.sendMessage(from, { react: { text: "❌", key: raw.key } }).catch(() => {});
          return sock.sendMessage(from, { text: `❌ No repositories found matching "${query}".` }, { quoted: raw });
        }

        let txt = `🐙 *GITHUB SEARCH RESULTS FOR "${query}"*\n\n`;
        repos.forEach((repo, i) => {
          txt += `${i + 1}. *${repo.full_name}*\n`;
          txt += `   • *Stars:* ${repo.stargazers_count.toLocaleString()} ⭐ | *Forks:* ${repo.forks_count.toLocaleString()} 🍴\n`;
          if (repo.description) {
            txt += `   • *Description:* _${repo.description.slice(0, 100)}_\n`;
          }
          txt += `   • *URL:* ${repo.html_url}\n\n`;
        });
        txt += `💡 *Tip:* Download any repo using \`.clone <username>/<repoName>\``;

        await sock.sendMessage(from, { react: { text: "✅", key: raw.key } }).catch(() => {});
        return sock.sendMessage(from, { text: txt }, { quoted: raw });
      }

      // 2. View Repository Details (username/repo)
      if (firstArg.includes("/")) {
        const res = await axios.get(`https://api.github.com/repos/${firstArg}`, {
          headers: { "User-Agent": "NancyBot/1.0.0" },
          timeout: 15000
        });
        const data = res.data;

        let text = `🐙 *乂 GITHUB REPO DETAILS 乂*\n\n` +
                   `📛 *Repository:* ${data.full_name}\n` +
                   `📝 *Description:* ${data.description || "No description provided."}\n` +
                   `⭐ *Stars:* ${data.stargazers_count.toLocaleString()} stars\n` +
                   `🍴 *Forks:* ${data.forks_count.toLocaleString()} forks\n` +
                   `⚠️ *Open Issues:* ${data.open_issues_count.toLocaleString()}\n` +
                   `⚙️ *Main Language:* ${data.language || "N/A"}\n` +
                   `🕒 *Created At:* ${moment(data.created_at).format("DD/MM/YYYY")}\n` +
                   `🔗 *URL:* ${data.html_url}\n\n` +
                   `💡 *Tip:* Download this repository ZIP directly with \`.clone ${data.full_name}\``;

        await sock.sendMessage(from, { react: { text: "✅", key: raw.key } }).catch(() => {});
        if (data.owner?.avatar_url) {
          return sock.sendMessage(from, { image: { url: data.owner.avatar_url }, caption: text }, { quoted: raw });
        } else {
          return sock.sendMessage(from, { text }, { quoted: raw });
        }
      }

      // 3. View User Profile
      const res = await axios.get(`https://api.github.com/users/${firstArg}`, {
        headers: { "User-Agent": "NancyBot/1.0.0" },
        timeout: 15000
      });
      const data = res.data;

      let text = `👤 *乂 GITHUB USER PROFILE 乂*\n\n` +
                 `🎈 *Username:* ${data.login}\n` +
                 `📛 *Name:* ${data.name || "N/A"}\n` +
                 `📝 *Bio:* ${data.bio || "No bio."}\n` +
                 `📦 *Public Repositories:* ${data.public_repos}\n` +
                 `👥 *Followers:* ${data.followers.toLocaleString()} | *Following:* ${data.following.toLocaleString()}\n` +
                 `📍 *Location:* ${data.location || "N/A"}\n` +
                 `🔗 *Profile Link:* ${data.html_url}`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } }).catch(() => {});
      if (data.avatar_url) {
        return sock.sendMessage(from, { image: { url: data.avatar_url }, caption: text }, { quoted: raw });
      } else {
        return sock.sendMessage(from, { text }, { quoted: raw });
      }

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } }).catch(() => {});
      let errorMsg = `❌ GitHub search failed. Make sure the query/username/repository exists.`;
      if (err.response?.status === 404) {
        errorMsg = `❌ GitHub target *${firstArg}* not found.`;
      }
      return sock.sendMessage(from, { text: errorMsg }, { quoted: raw });
    }
  }
};
