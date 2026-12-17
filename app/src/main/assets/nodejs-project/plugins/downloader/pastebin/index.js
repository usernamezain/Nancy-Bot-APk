// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Pastebin Downloader Plugin
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

module.exports = {
    name: "pastebin",
    aliases: ["paste", "raw"],
    category: "downloader",
    description: "Get raw text from a Pastebin link.",
    usage: ".paste <pastebin_url>",
    example: ".paste https://pastebin.com/dK3f8S2s",

    ownerOnly: false,
    groupOnly: false,
    privateOnly: false,

    async execute(sock, msg, args, config, db, settings) {
        const { chatId } = msg;
        let url = args[0];

        if (!url || !url.includes("pastebin.com")) {
            return await sock.sendMessage(chatId, { text: "❌ *Error:* Please provide a valid Pastebin URL." }, { quoted: msg.raw });
        }

        await sock.sendMessage(chatId, { react: { text: "⏳", key: msg.raw.key } });
        const progressMsg = await sock.sendMessage(chatId, { text: "📑 *Fetching Pastebin raw content...*" }, { quoted: msg.raw });

        try {
            // Translate the URL to raw
            let rawUrl = url;
            if (!url.includes("/raw/")) {
                // If it's something like https://pastebin.com/XXXXXX, make it https://pastebin.com/raw/XXXXXX
                rawUrl = url.replace("pastebin.com/", "pastebin.com/raw/");
            }

            const { data: text } = await axios.get(rawUrl, {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122 Safari/537.36"
                }
            });

            if (!text) {
                throw new Error("Empty response received from Pastebin.");
            }

            await sock.sendMessage(chatId, { react: { text: "✅", key: msg.raw.key } });

            // If text is very long, send as a document. Otherwise, send as text.
            if (text.length > 3000) {
                await sock.sendMessage(chatId, {
                    document: Buffer.from(text, "utf-8"),
                    fileName: "pastebin_content.txt",
                    mimetype: "text/plain",
                    caption: `📑 *Pastebin Content*\n\n_Downloaded via ${config.BOT_NAME}_`
                }, { quoted: msg.raw });
            } else {
                await sock.sendMessage(chatId, {
                    text: `📑 *乂 PASTEBIN CONTENT 乂*\n\n\`\`\`\n${text}\n\`\`\`\n\n_Downloaded via ${config.BOT_NAME}_`
                }, { quoted: msg.raw });
            }

            await sock.sendMessage(chatId, { delete: progressMsg.key }).catch(() => {});

        } catch (e) {
            console.error("[pastebin] Error:", e.message);
            await sock.sendMessage(chatId, { react: { text: "❌", key: msg.raw.key } });
            await sock.sendMessage(chatId, { text: `❌ *Failed to fetch Pastebin content:* ${e.message}`, edit: progressMsg.key });
        }
    }
};
