const { getUserDb } = require("../../../lib/db/userDb");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

const compilePdfBuffer = (title, content) => {
  const PDFDocument = require("pdfkit");
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50 });
      const chunks = [];
      
      doc.on("data", chunk => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", err => reject(err));
      
      // Document Title
      doc.fontSize(24).font("Helvetica-Bold").text(title.toUpperCase(), { align: "center" });
      doc.moveDown(1);
      
      // Divider Line
      doc.strokeColor("#cccccc").moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(1.5);
      
      // Text Body Content
      doc.fontSize(12).font("Helvetica").fillColor("#333333").text(content, {
        align: "left",
        lineGap: 4
      });
      
      // Footer
      doc.moveDown(4);
      doc.strokeColor("#eeeeee").moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.5);
      doc.fontSize(9).font("Helvetica-Oblique").fillColor("#888888").text(`Nancy Quick Note — Generated on ${new Date().toLocaleDateString()}`, { align: "center" });
      
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
};

module.exports = {
  name: "qnote",
  aliases: ["quicknote", "qn"],
  category: "utility",
  description: "Create password-less notes and download them directly as PDFs.",
  usage: "-qnote [save <title> <content> | get <title> | list | del <title> | pdf <title>]",

  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
    const raw = m.raw || m;

    const action = args[0]?.toLowerCase();
    const userPhone = jidNormalizedUser(sock.user.id).split("@")[0];
    const { Note } = await getUserDb(userPhone);

    if (!action || !["save", "get", "read", "list", "ls", "del", "delete", "remove", "pdf"].includes(action)) {
      const menu = 
        `📝 *乂 NANCY QUICK NOTE CONTROLLER 乂*\n\n` +
        `Manage personal text notes and download them as PDF documents.\n\n` +
        `*Commands:*\n` +
        `• \`-qnote save <title> <text>\` — Create a quick note.\n` +
        `• \`-qnote get <title>\` — Read a saved note.\n` +
        `• \`-qnote list\` — List all quick notes.\n` +
        `• \`-qnote del <title>\` — Delete a note.\n` +
        `• \`-qnote pdf <title>\` — Download note directly as a PDF.\n\n` +
        `— _Powered by Mughal Dev_`;
      return sock.sendMessage(from, { text: menu }, { quoted: raw });
    }

    // ── Save Note ─────────────────────────────────────────────────────────────
    if (action === "save") {
      const title = args[1];
      const content = args.slice(2).join(" ").trim();

      if (!title || !content) {
        return sock.sendMessage(from, { text: "⚠️ *Usage:* `-qnote save <title> <content>`\n*Example:* `-qnote save shop buy groceries and milk`" }, { quoted: raw });
      }

      await Note.upsert({ title, content });
      return sock.sendMessage(from, { text: `✅ *Quick Note Saved!*\n🏷️ Title: \`${title}\`\n\n_Use \`-qnote get ${title}\` to read._` }, { quoted: raw });
    }

    // ── Get Note ──────────────────────────────────────────────────────────────
    if (action === "get" || action === "read") {
      const title = args[1];
      if (!title) {
        return sock.sendMessage(from, { text: "⚠️ *Usage:* `-qnote get <title>`" }, { quoted: raw });
      }

      const note = await Note.findByPk(title);
      if (!note) {
        return sock.sendMessage(from, { text: `❌ No quick note found with title: \`${title}\`` }, { quoted: raw });
      }

      return sock.sendMessage(from, { text: `📝 *Note: ${note.title.toUpperCase()}*\n\n${note.content}` }, { quoted: raw });
    }

    // ── List Notes ────────────────────────────────────────────────────────────
    if (action === "list" || action === "ls") {
      const notes = await Note.findAll();
      if (!notes.length) {
        return sock.sendMessage(from, { text: "📝 *No quick notes saved yet.*" }, { quoted: raw });
      }

      let text = `📝 *Nancy Quick Notes:*\n\n`;
      notes.forEach((n, idx) => {
        text += `${idx + 1}. 📄 \`${n.title}\`\n`;
      });
      text += `\n💡 *Tip:* Use \`-qnote pdf <title>\` to get it compiled as a PDF file.`;
      return sock.sendMessage(from, { text }, { quoted: raw });
    }

    // ── Delete Note ───────────────────────────────────────────────────────────
    if (action === "del" || action === "delete" || action === "remove") {
      const title = args[1];
      if (!title) {
        return sock.sendMessage(from, { text: "⚠️ *Usage:* `-qnote del <title>`" }, { quoted: raw });
      }

      const note = await Note.findByPk(title);
      if (!note) {
        return sock.sendMessage(from, { text: `❌ Note \`${title}\` does not exist.` }, { quoted: raw });
      }

      await Note.destroy({ where: { title } });
      return sock.sendMessage(from, { text: `🗑️ *Note Deleted:* \`${title}\`` }, { quoted: raw });
    }

    // ── PDF Compilation & Download ────────────────────────────────────────────
    if (action === "pdf") {
      const title = args[1];
      if (!title) {
        return sock.sendMessage(from, { text: "⚠️ *Usage:* `-qnote pdf <title>`" }, { quoted: raw });
      }

      const note = await Note.findByPk(title);
      if (!note) {
        return sock.sendMessage(from, { text: `❌ No quick note found with title: \`${title}\`` }, { quoted: raw });
      }

      const react = async (emoji) => {
        await sock.sendMessage(from, { react: { text: emoji, key: raw.key } }).catch(() => {});
      };

      await react("⏳");
      const waitMsg = await sock.sendMessage(from, { text: `📂 Compiling *"${note.title}"* into a PDF document...` }, { quoted: raw });

      try {
        const pdfBuffer = await compilePdfBuffer(note.title, note.content);

        await sock.sendMessage(from, { text: "📤 Sending PDF to WhatsApp...", edit: waitMsg.key });

        await sock.sendMessage(from, {
          document: pdfBuffer,
          mimetype: "application/pdf",
          fileName: `${note.title}.pdf`,
          caption: `📝 *PDF Document:* ${note.title.toUpperCase()}\n\n— _Powered by Nancy Bot_`
        }, { quoted: raw });

        await react("✅");
        await sock.sendMessage(from, { delete: waitMsg.key }).catch(() => {});
      } catch (err) {
        console.error("PDF Compilation Error:", err.message);
        await react("❌");
        return sock.sendMessage(from, { text: `❌ *Failed to compile PDF:* ${err.message}`, edit: waitMsg.key }, { quoted: raw });
      }
    }
  }
};
