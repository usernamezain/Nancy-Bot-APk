const fs = require("fs-extra");
const path = require("path");
const { downloadMedia } = require("../../../lib/utils");
const masterDb = require("../../../lib/db/master");

module.exports = {
  name: "business",
  aliases: ["biz"],
  category: "utility",
  description: "Manage Business Catalog, Auto-Replies, and Portfolio links.",
  async execute(sock, m, args, config, db, settings) {
    const from = m.chatId;
    const raw = m.raw;

    // Determine database to use
    let UserSetting, BusinessCatalog, AutoReply, PortfolioLink;
    if (db) {
      UserSetting = db.UserSetting;
      BusinessCatalog = db.BusinessCatalog;
      AutoReply = db.AutoReply;
      PortfolioLink = db.PortfolioLink;
    } else {
      UserSetting = masterDb.MasterSetting;
      BusinessCatalog = masterDb.BusinessCatalog;
      AutoReply = masterDb.AutoReply;
      PortfolioLink = masterDb.PortfolioLink;
    }

    const sub = args[0]?.toLowerCase();

    // ──────────────── MENU / DEFAULT ────────────────
    if (!sub || sub === "menu") {
      let menuMsg = `💼 *乂 BUSINESS SUITE MENU 乂*\n\n`;
      menuMsg += `*Commands:*\n`;
      menuMsg += `• \`.business menu\` - Show this menu\n`;
      menuMsg += `• \`.business addcat <title> | [price] | [desc]\` (reply to image) - Add catalog item\n`;
      menuMsg += `• \`.business delcat <id>\` - Delete catalog item\n`;
      menuMsg += `• \`.business catalog\` / \`.business listcat\` - List all catalog items\n\n`;
      menuMsg += `• \`.business addreply <trigger> | <response>\` - Add auto-reply\n`;
      menuMsg += `• \`.business delreply <trigger>\` - Delete auto-reply\n`;
      menuMsg += `• \`.business replies\` / \`.business listreply\` - List all auto-replies\n\n`;
      menuMsg += `• \`.business addport <title> | <url>\` - Add portfolio link\n`;
      menuMsg += `• \`.business delport <id>\` - Delete portfolio link\n`;
      menuMsg += `• \`.business portfolio\` / \`.business listport\` - List portfolio links\n\n`;
      menuMsg += `_Tip: Auto-replies support {catalog} and {portfolio} tags to dynamically render lists!_`;

      return sock.sendMessage(from, { text: menuMsg }, { quoted: raw });
    }

    // ──────────────── CATALOG SUBCOMMANDS ────────────────
    if (sub === "addcat") {
      const remainingArgs = args.slice(1).join(" ");
      const parts = remainingArgs.split("|").map(p => p.trim());
      const title = parts[0];
      const price = parts[1] || "";
      const description = parts[2] || "";

      if (!title) {
        return sock.sendMessage(from, { text: "❌ *Error:* Please specify at least a title.\nUsage: `.business addcat <title> | [price] | [desc]`" }, { quoted: raw });
      }

      // Check if replied to an image message
      const quotedImage = m.quoted?.message?.imageMessage;
      let imageUrl = null;

      if (quotedImage) {
        try {
          await sock.sendMessage(from, { react: { text: "⏳", key: raw.key } });
          const buffer = await downloadMedia(quotedImage, "image");
          const mediaDir = path.resolve("databases/media");
          await fs.ensureDir(mediaDir);
          const fileName = `cat_${Date.now()}.jpg`;
          const filePath = path.join(mediaDir, fileName);
          await fs.writeFile(filePath, buffer);
          imageUrl = filePath;
        } catch (err) {
          console.error("Failed to download catalog image:", err);
          return sock.sendMessage(from, { text: "❌ Failed to download replied image. Please try again." }, { quoted: raw });
        }
      }

      try {
        const item = await BusinessCatalog.create({
          title,
          price,
          description,
          imageUrl
        });
        await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
        return sock.sendMessage(from, { text: `✅ *Catalog Item Added successfully!*\n\n*ID:* ${item.id}\n*Title:* ${title}\n*Price:* ${price || "N/A"}\n*Desc:* ${description || "N/A"}\n*Image:* ${imageUrl ? "Saved" : "None"}` }, { quoted: raw });
      } catch (err) {
        console.error("Failed to add catalog item:", err);
        return sock.sendMessage(from, { text: "❌ Database error when adding catalog item." }, { quoted: raw });
      }
    }

    if (sub === "delcat") {
      const id = args[1];
      if (!id) {
        return sock.sendMessage(from, { text: "❌ Please specify the ID of the catalog item to delete." }, { quoted: raw });
      }

      try {
        const item = await BusinessCatalog.findByPk(id);
        if (!item) {
          return sock.sendMessage(from, { text: `❌ Catalog item with ID *${id}* not found.` }, { quoted: raw });
        }

        // Clean up image file if exists
        if (item.imageUrl && fs.existsSync(item.imageUrl)) {
          await fs.remove(item.imageUrl).catch(() => {});
        }

        await item.destroy();
        return sock.sendMessage(from, { text: `✅ Catalog item *${id}* deleted successfully.` }, { quoted: raw });
      } catch (err) {
        return sock.sendMessage(from, { text: "❌ Database error when deleting catalog item." }, { quoted: raw });
      }
    }

    if (sub === "listcat" || sub === "catalog") {
      try {
        const items = await BusinessCatalog.findAll();
        if (items.length === 0) {
          return sock.sendMessage(from, { text: "🛍️ *Your Business Catalog is empty.*\nAdd items using `.business addcat <title> | [price] | [desc]` (reply to an image)." }, { quoted: raw });
        }

        await sock.sendMessage(from, { text: `🛍️ *Nancy Business Catalog (${items.length} items):*` }, { quoted: raw });

        for (const item of items) {
          let caption = `🛍️ *${item.title}*\n`;
          if (item.price) caption += `💰 *Price:* ${item.price}\n`;
          if (item.description) caption += `📝 *Description:* ${item.description}\n`;
          caption += `\n*ID:* \`${item.id}\``;

          if (item.imageUrl && fs.existsSync(item.imageUrl)) {
            await sock.sendMessage(from, {
              image: fs.readFileSync(item.imageUrl),
              caption
            });
          } else {
            await sock.sendMessage(from, { text: caption });
          }
          await new Promise(r => setTimeout(r, 500)); // prevent speed limits
        }
        return;
      } catch (err) {
        console.error("Failed to list catalog:", err);
        return sock.sendMessage(from, { text: "❌ Database error when retrieving catalog." }, { quoted: raw });
      }
    }

    // ──────────────── AUTO-REPLY SUBCOMMANDS ────────────────
    if (sub === "addreply") {
      const remainingArgs = args.slice(1).join(" ");
      const parts = remainingArgs.split("|").map(p => p.trim());
      const trigger = parts[0]?.toLowerCase();
      const reply = parts[1];

      if (!trigger || !reply) {
        return sock.sendMessage(from, { text: "❌ *Error:* Please specify both trigger and response.\nUsage: `.business addreply <trigger> | <response>`" }, { quoted: raw });
      }

      try {
        await AutoReply.upsert({ trigger, reply });
        return sock.sendMessage(from, { text: `✅ *Auto-reply successfully configured!*\n\n*Trigger:* \`${trigger}\`\n*Response:* ${reply}` }, { quoted: raw });
      } catch (err) {
        console.error("Failed to add auto-reply:", err);
        return sock.sendMessage(from, { text: "❌ Database error when adding auto-reply." }, { quoted: raw });
      }
    }

    if (sub === "delreply") {
      const trigger = args.slice(1).join(" ").trim().toLowerCase();
      if (!trigger) {
        return sock.sendMessage(from, { text: "❌ Please specify the trigger phrase to delete." }, { quoted: raw });
      }

      try {
        const item = await AutoReply.findByPk(trigger);
        if (!item) {
          return sock.sendMessage(from, { text: `❌ Auto-reply trigger \`${trigger}\` not found.` }, { quoted: raw });
        }

        await item.destroy();
        return sock.sendMessage(from, { text: `✅ Auto-reply trigger \`${trigger}\` deleted successfully.` }, { quoted: raw });
      } catch (err) {
        return sock.sendMessage(from, { text: "❌ Database error when deleting auto-reply." }, { quoted: raw });
      }
    }

    if (sub === "listreply" || sub === "replies") {
      try {
        const replies = await AutoReply.findAll();
        if (replies.length === 0) {
          return sock.sendMessage(from, { text: "🤖 *No Auto-replies configured yet.*\nAdd some using `.business addreply <trigger> | <response>`." }, { quoted: raw });
        }

        let listText = `🤖 *Nancy Auto-Replies (${replies.length}):*\n\n`;
        replies.forEach((r, idx) => {
          listText += `${idx + 1}. *Trigger:* \`${r.trigger}\`\n`;
          listText += `   *Response:* ${r.reply}\n\n`;
        });

        return sock.sendMessage(from, { text: listText.trim() }, { quoted: raw });
      } catch (err) {
        return sock.sendMessage(from, { text: "❌ Database error when listing auto-replies." }, { quoted: raw });
      }
    }

    // ──────────────── PORTFOLIO SUBCOMMANDS ────────────────
    if (sub === "addport") {
      const remainingArgs = args.slice(1).join(" ");
      const parts = remainingArgs.split("|").map(p => p.trim());
      const title = parts[0];
      const url = parts[1];

      if (!title || !url) {
        return sock.sendMessage(from, { text: "❌ *Error:* Please specify both title and url.\nUsage: `.business addport <title> | <url>`" }, { quoted: raw });
      }

      try {
        const link = await PortfolioLink.create({ title, url });
        return sock.sendMessage(from, { text: `✅ *Portfolio/Project Link Added successfully!*\n\n*ID:* ${link.id}\n*Title:* ${title}\n*URL:* ${url}` }, { quoted: raw });
      } catch (err) {
        console.error("Failed to add portfolio link:", err);
        return sock.sendMessage(from, { text: "❌ Database error when adding portfolio link." }, { quoted: raw });
      }
    }

    if (sub === "delport") {
      const id = args[1];
      if (!id) {
        return sock.sendMessage(from, { text: "❌ Please specify the ID of the portfolio link to delete." }, { quoted: raw });
      }

      try {
        const item = await PortfolioLink.findByPk(id);
        if (!item) {
          return sock.sendMessage(from, { text: `❌ Portfolio link with ID *${id}* not found.` }, { quoted: raw });
        }

        await item.destroy();
        return sock.sendMessage(from, { text: `✅ Portfolio link *${id}* deleted successfully.` }, { quoted: raw });
      } catch (err) {
        return sock.sendMessage(from, { text: "❌ Database error when deleting portfolio link." }, { quoted: raw });
      }
    }

    if (sub === "listport" || sub === "portfolio") {
      try {
        const links = await PortfolioLink.findAll();
        if (links.length === 0) {
          return sock.sendMessage(from, { text: "💼 *No Portfolio links found.*\nAdd links using `.business addport <title> | <url>`." }, { quoted: raw });
        }

        let listText = `💼 *Nancy Portfolio & Project Links (${links.length}):*\n\n`;
        links.forEach((l) => {
          listText += `• *${l.title}*\n  🔗 ${l.url}\n  *ID:* \`${l.id}\`\n\n`;
        });

        return sock.sendMessage(from, { text: listText.trim() }, { quoted: raw });
      } catch (err) {
        return sock.sendMessage(from, { text: "❌ Database error when listing portfolio links." }, { quoted: raw });
      }
    }

    // Default catch all
    return sock.sendMessage(from, { text: "❓ Unknown subcommand. Type `.business` to see available commands." }, { quoted: raw });
  }
};
