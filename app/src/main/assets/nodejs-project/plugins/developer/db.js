// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Database Query Executor (.db)
//  Allows executing SQL SELECT queries directly against Nancy's local database.
//  Owner only.
//  Commands: .db, .sql, .query
// ─────────────────────────────────────────────────────────────────────────────

const { sequelize } = require("../../lib/db/master");

module.exports = {
  name: "db",
  aliases: ["sql", "query"],
  category: "developer",
  description: "Execute SQL SELECT queries against the local SQLite database.",
  usage: ".db <query>",
  example: ".db SELECT * FROM Users",
  ownerOnly: true,

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const query = args.join(" ").trim();
    if (!query) {
      return sock.sendMessage(from, { text: "⚠️ Please specify a SQL query.\nExample: `.db SELECT * FROM Users`" }, { quoted: raw });
    }

    // Security Gate: Restrict to SELECT queries only to prevent data destruction
    if (!query.toUpperCase().startsWith("SELECT")) {
      return sock.sendMessage(from, { text: "❌ *Restriction:* Only `SELECT` statements are allowed to protect database integrity." }, { quoted: raw });
    }

    try {
      const [results] = await sequelize.query(query);

      if (!results || results.length === 0) {
        return sock.sendMessage(from, { text: "✅ Query executed successfully. Returned 0 rows." }, { quoted: raw });
      }

      // Format results cleanly as JSON code block
      const resultText = JSON.stringify(results, null, 2);
      const textMessage = 
        `📊 *DATABASE QUERY RESULTS*\n\n` +
        `\`\`\`json\n${resultText.slice(0, 4000)}${resultText.length > 4000 ? "\n... (truncated for length)" : ""}\n\`\`\``;

      await sock.sendMessage(from, { text: textMessage }, { quoted: raw });
    } catch (err) {
      await sock.sendMessage(from, { text: `❌ *SQL Execution Error:*\n\n\`\`\`\n${err.message}\n\`\`\`` }, { quoted: raw });
    }
  }
};
