// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — JSON Utility Plugin
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
    name: 'json',
    aliases: ['beautifyjson', 'inspect'],
    category: 'developer',
    description: 'Formats JSON text or inspects raw message data.',
    usage: '.json [json_string] (or reply to a message with .json)',
    example: '.json {"a": 1, "b": 2}',

    ownerOnly: false,
    groupOnly: false,
    privateOnly: false,

    async execute(sock, msg, args, config, db, settings) {
        const { chatId, quoted } = msg;
        const text = args.join(" ");

        await sock.sendMessage(chatId, { react: { text: '⏳', key: msg.raw.key } });

        // Case 1: Inspect Quoted Message
        if (quoted && quoted.message) {
            try {
                const formatted = JSON.stringify(quoted.message, null, 2);
                await sock.sendMessage(chatId, {
                    text: `🔍 *Raw Quoted Message Data:*\n\n\`\`\`json\n${formatted}\n\`\`\``
                }, { quoted: msg.raw });
                await sock.sendMessage(chatId, { react: { text: '✅', key: msg.raw.key } });
                return;
            } catch (err) {
                await sock.sendMessage(chatId, { react: { text: '❌', key: msg.raw.key } });
                return await sock.sendMessage(chatId, { text: `❌ *Error inspecting message:* ${err.message}` }, { quoted: msg.raw });
            }
        }

        // Case 2: Format provided JSON text
        if (!text) {
            await sock.sendMessage(chatId, { react: { text: '❌', key: msg.raw.key } });
            return await sock.sendMessage(chatId, {
                text: `❌ *Error:* No JSON text provided.\n\n*Usage:*\n1. Reply to a message with \`.json\` to see its raw data.\n2. Use \`.json <json_string>\` to format/beautify it.\n\n*Example:* \`.json {"a":1,"b":2}\``
            }, { quoted: msg.raw });
        }

        try {
            const parsed = JSON.parse(text);
            const formatted = JSON.stringify(parsed, null, 2);
            await sock.sendMessage(chatId, {
                text: `✅ *Formatted JSON:*\n\n\`\`\`json\n${formatted}\n\`\`\``
            }, { quoted: msg.raw });
            await sock.sendMessage(chatId, { react: { text: '✅', key: msg.raw.key } });
        } catch (err) {
            await sock.sendMessage(chatId, { react: { text: '❌', key: msg.raw.key } });
            await sock.sendMessage(chatId, { text: `❌ *Invalid JSON:*\n${err.message}` }, { quoted: msg.raw });
        }
    }
};
