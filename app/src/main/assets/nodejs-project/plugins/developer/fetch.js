// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — HTTP Fetch Client (.fetch)
//  A mini-Postman tool to send GET, POST, or custom queries directly from chat.
//  Owner only.
//  Commands: .fetch, .curl, .http
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

module.exports = {
  name: "fetch",
  aliases: ["curl", "http"],
  category: "developer",
  description: "Send HTTP requests. Format: .fetch <method> <url> [| headers_json [| body_json]]",
  usage: ".fetch <get|post|put|delete> <url> [| headers_json [| body_json]]",
  example: ".fetch post https://httpbin.org/post | {\"X-Header\":\"Nancy\"} | {\"test\":true}",
  ownerOnly: true,

  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    if (args.length < 2) {
      return sock.sendMessage(from, {
        text: `📡 *Nancy HTTP Fetch Client*\n\n` +
              `*Usage:* \`${config.PREFIX}fetch <method> <url> [| headers_json [| body_json]]\`\n\n` +
              `*Examples:*\n` +
              `• \`${config.PREFIX}fetch get https://jsonplaceholder.typicode.com/posts/1\`\n` +
              `• \`${config.PREFIX}fetch post https://httpbin.org/post | {"Content-Type":"application/json"} | {"name":"Nancy"}\``
      }, { quoted: raw });
    }

    const method = args[0].toLowerCase();
    const url = args[1];

    if (!["get", "post", "put", "delete", "patch"].includes(method)) {
      return sock.sendMessage(from, { text: "❌ Invalid HTTP method. Supported: GET, POST, PUT, DELETE, PATCH." }, { quoted: raw });
    }

    // Parse headers and body separated by pipes |
    const remainingText = args.slice(2).join(" ").trim();
    let headers = {
      "User-Agent": "NancyBot/1.0.0"
    };
    let body = null;

    if (remainingText) {
      const parts = remainingText.split("|");
      
      // First part: headers
      if (parts[0] && parts[0].trim()) {
        try {
          const customHeaders = JSON.parse(parts[0].trim());
          headers = { ...headers, ...customHeaders };
        } catch (e) {
          return sock.sendMessage(from, { text: `❌ *Invalid Headers JSON:*\n${e.message}` }, { quoted: raw });
        }
      }

      // Second part: body
      if (parts[1] && parts[1].trim()) {
        try {
          body = JSON.parse(parts[1].trim());
        } catch (e) {
          return sock.sendMessage(from, { text: `❌ *Invalid Body JSON:*\n${e.message}` }, { quoted: raw });
        }
      }
    }

    const loading = await sock.sendMessage(from, { text: `📡 *Sending ${method.toUpperCase()} request to: ${url}...*` }, { quoted: raw });

    try {
      const response = await axios({
        method,
        url,
        headers,
        data: body,
        timeout: 20000,
        validateStatus: false // Prevent throwing error on 4xx/5xx responses to see details
      });

      const statusEmoji = response.status >= 200 && response.status < 300 ? "🟢" : "🔴";
      
      // Format headers
      const resHeaders = JSON.stringify(response.headers, null, 2);

      // Format response body (limit size to prevent chat overflow)
      let resData = "";
      if (typeof response.data === "object") {
        resData = JSON.stringify(response.data, null, 2);
      } else {
        resData = String(response.data);
      }

      const truncatedData = resData.length > 3000 ? resData.slice(0, 3000) + "\n... (truncated for length)" : resData;

      const responseText =
        `📡 *HTTP RESPONSE DETAILS*\n\n` +
        `• *URL:* ${url}\n` +
        `• *Status:* ${statusEmoji} ${response.status} ${response.statusText}\n\n` +
        `🧱 *Response Headers:*\n` +
        `\`\`\`json\n${resHeaders}\n\`\`\`\n` +
        `📄 *Response Body:*\n` +
        `\`\`\`json\n${truncatedData}\n\`\`\``;

      await sock.sendMessage(from, { text: responseText, edit: loading.key });
    } catch (err) {
      await sock.sendMessage(from, { text: `❌ *HTTP Request Failed:*\n\n\`\`\`\n${err.message}\n\`\`\``, edit: loading.key });
    }
  }
};
