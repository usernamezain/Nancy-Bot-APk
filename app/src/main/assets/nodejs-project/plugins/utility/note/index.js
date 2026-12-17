const { getUserDb } = require("../../../lib/db/userDb");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const crypto = require("crypto");

// ── Crypto helpers ────────────────────────────────────────────────────────────
function hashPassword(password) {
  return crypto.createHash("sha256").update(password).digest("hex");
}

function encrypt(text, password) {
  const key = crypto.scryptSync(password, "nancy-salt", 32);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-cbc", key, iv);
  const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return iv.toString("hex") + ":" + encrypted.toString("hex");
}

function decrypt(data, password) {
  const [ivHex, encHex] = data.split(":");
  const key = crypto.scryptSync(password, "nancy-salt", 32);
  const iv = Buffer.from(ivHex, "hex");
  const enc = Buffer.from(encHex, "hex");
  const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

module.exports = {
  name: "note",
  aliases: ["notes", "vault"],
  category: "utility",
  description: "Encrypted personal note manager with password protection.",
  usage: ".note [password set <pass> | password change <old> <new> | save <title> <pass> <content> | get <title> <pass> | list | del <title> <pass>]",

  async execute(sock, m, args) {
    const from = m.chatId || m.raw?.key?.remoteJid || m.key?.remoteJid;
    const raw = m.raw || m;
    const isGroup = from.endsWith("@g.us");

    if (isGroup) {
      return sock.sendMessage(from, { text: "❌ *Access Denied:* Notes can only be managed in private DM chats for security." }, { quoted: raw });
    }

    // Resolve user phone for database isolation
    const userPhone = jidNormalizedUser(sock.user.id).split("@")[0];
    const { VaultSetting, VaultNote } = await getUserDb(userPhone);

    const action = args[0]?.toLowerCase();
    
    // Fetch password hash
    const passSetting = await VaultSetting.findByPk("passwordHash");
    const passwordHash = passSetting ? passSetting.value : null;

    // ── First time: set password ──────────────────────────────────────────────
    if (!passwordHash && action !== "password") {
      return sock.sendMessage(from, {
        text: [
          "🔐 *Note Vault — First Time Setup*",
          "",
          "Set a password to protect your personal notes:",
          "`.note password set <yourpassword>`",
          "",
          "_Example:_ `.note password set mySecret123`"
        ].join("\n")
      }, { quoted: raw });
    }

    // ── .note save <title> <password> <content> ───────────────────────────────
    if (action === "save" || action === "add") {
      const title = args[1];
      const password = args[2];
      const content = args.slice(3).join(" ");

      if (!title || !password || !content) {
        return sock.sendMessage(from, {
          text: "📝 *Usage:* `.note save <title> <password> <content>`\n_Example:_ `.note save wifi mypass SSID:Home123`"
        }, { quoted: raw });
      }

      if (hashPassword(password) !== passwordHash) {
        return sock.sendMessage(from, { text: "❌ Wrong vault password." }, { quoted: raw });
      }

      const encrypted = encrypt(content, password);
      await VaultNote.upsert({ title, content: encrypted });

      return sock.sendMessage(from, {
        text: `✅ *Note saved!*\n🏷️ Title: \`${title}\`\n🔒 Encrypted & securely stored in database.`
      }, { quoted: raw });
    }

    // ── .note get <title> <password> ─────────────────────────────────────────
    if (action === "get" || action === "read") {
      const title = args[1];
      const password = args[2];

      if (!title || !password) {
        return sock.sendMessage(from, {
          text: "📝 *Usage:* `.note get <title> <password>`"
        }, { quoted: raw });
      }

      if (hashPassword(password) !== passwordHash) {
        return sock.sendMessage(from, { text: "❌ Wrong vault password." }, { quoted: raw });
      }

      const note = await VaultNote.findByPk(title);
      if (!note) {
        return sock.sendMessage(from, { text: `❌ No note found: \`${title}\`` }, { quoted: raw });
      }

      try {
        const decryptedContent = decrypt(note.content, password);
        return sock.sendMessage(from, {
          text: `📝 *Note: ${title}*\n\n${decryptedContent}`
        }, { quoted: raw });
      } catch (err) {
        return sock.sendMessage(from, { text: "❌ Decryption failed. Wrong password?" }, { quoted: raw });
      }
    }

    // ── .note list ────────────────────────────────────────────────────────────
    if (action === "list" || action === "ls") {
      const notes = await VaultNote.findAll();
      const titles = notes.map(n => n.title);

      if (!titles.length) {
        return sock.sendMessage(from, { text: "📝 *No vault notes saved yet.*" }, { quoted: raw });
      }
      const lines = ["📝 *Encrypted Vault Notes:*", ""];
      titles.forEach((t, i) => lines.push(`${i + 1}. 🔒 \`${t}\``));
      lines.push("");
      lines.push("_Use `.note get <title> <password>` to read_");
      return sock.sendMessage(from, { text: lines.join("\n") }, { quoted: raw });
    }

    // ── .note del <title> <password> ─────────────────────────────────────────
    if (action === "del" || action === "delete" || action === "remove") {
      const title = args[1];
      const password = args[2];

      if (!title || !password) {
        return sock.sendMessage(from, {
          text: "📝 *Usage:* `.note del <title> <password>`"
        }, { quoted: raw });
      }

      if (hashPassword(password) !== passwordHash) {
        return sock.sendMessage(from, { text: "❌ Wrong vault password." }, { quoted: raw });
      }

      const note = await VaultNote.findByPk(title);
      if (!note) {
        return sock.sendMessage(from, { text: `❌ Note not found: \`${title}\`` }, { quoted: raw });
      }

      await VaultNote.destroy({ where: { title } });
      return sock.sendMessage(from, {
        text: `🗑️ *Note deleted:* \`${title}\``
      }, { quoted: raw });
    }

    // ── .note password set/change ─────────────────────────────────────────────
    if (action === "password" || action === "passwd") {
      const subAction = args[1]?.toLowerCase();

      // First time setup
      if (subAction === "set" && !passwordHash) {
        const newPass = args[2];
        if (!newPass) {
          return sock.sendMessage(from, {
            text: "📝 *Usage:* `.note password set <newpassword>`"
          }, { quoted: raw });
        }
        await VaultSetting.upsert({ key: "passwordHash", value: hashPassword(newPass) });
        return sock.sendMessage(from, {
          text: `✅ *Vault Password set!*\n\n🔐 Vault is now protected.\n_Don't forget your password — notes cannot be recovered without it._`
        }, { quoted: raw });
      }

      // Change password
      if (subAction === "change" || subAction === "update") {
        const oldPass = args[2];
        const newPass = args[3];

        if (!oldPass || !newPass) {
          return sock.sendMessage(from, {
            text: "📝 *Usage:* `.note password change <oldpassword> <newpassword>`"
          }, { quoted: raw });
        }

        if (hashPassword(oldPass) !== passwordHash) {
          return sock.sendMessage(from, { text: "❌ Old password is incorrect." }, { quoted: raw });
        }

        // Re-encrypt all notes with new password
        const allNotes = await VaultNote.findAll();
        for (const note of allNotes) {
          try {
            const plain = decrypt(note.content, oldPass);
            const reEncrypted = encrypt(plain, newPass);
            await VaultNote.upsert({ title: note.title, content: reEncrypted });
          } catch (e) {
            console.error(`[note] Failed to re-encrypt note "${note.title}":`, e.message);
          }
        }

        await VaultSetting.upsert({ key: "passwordHash", value: hashPassword(newPass) });
        return sock.sendMessage(from, {
          text: `✅ *Password changed!*\n🔐 All vault notes re-encrypted with new password.`
        }, { quoted: raw });
      }
    }

    // ── Help ──────────────────────────────────────────────────────────────────
    return sock.sendMessage(from, {
      text: [
        "📝 *Note Vault — Commands*",
        "",
        "`.note password set <pass>`        — first-time setup",
        "`.note password change <old> <new>` — change password",
        "",
        "`.note save <title> <pass> <text>`  — save a note",
        "`.note get <title> <pass>`          — read a note",
        "`.note list`                        — list all titles",
        "`.note del <title> <pass>`          — delete a note",
        "",
        "_All notes are AES-256 encrypted 🔒_"
      ].join("\n")
    }, { quoted: raw });
  }
};
