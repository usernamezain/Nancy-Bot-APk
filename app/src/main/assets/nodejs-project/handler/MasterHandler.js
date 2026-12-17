// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Master Message Handler
//  Handles all messages received on Nancy's main WhatsApp number.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs-extra");
const path = require("path");
const NodeCache = require("node-cache");
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

const config = require("../config");
const { User } = require("../lib/db/master");
const SessionManager = require("../core/SessionManager");
const { plugins } = require("../core/PluginLoader");
const { normalizeMessage, getMsgDescription } = require("../lib/utils");
const runtimeConfig = require("../lib/runtimeConfig");
const vaultBridge = require("../lib/vaultBridge");
const envManager = require("../lib/envManager");
const settingsPath = path.join(__dirname, "../settings.json");

// Cache to prevent spamming welcome/private messages to users
const greetedUsers = new NodeCache({ stdTTL: 1800 }); // 30 minutes TTL

/**
 * Handle incoming message on Nancy's main bot session
 * @param {import("@whiskeysockets/baileys").WASocket} sock 
 * @param {import("@whiskeysockets/baileys").proto.IWebMessageInfo} m 
 */
async function handleMasterMessage(sock, m) {
  if (!m.message) return;

  // De-encapsulate ephemeral messages
  if (m.message.ephemeralMessage) {
    m.message = m.message.ephemeralMessage.message;
  }

  const from = m.key.remoteJid;
  const isGroup = from.endsWith("@g.us");
  const isNewsletter = from.endsWith("@newsletter");
  const sender = isGroup ? (m.key.participant || from) : from;
  const fromMe = m.key.fromMe;
  const senderNumber = sender.split("@")[0];

  const ownerJid = config.OWNER_NUMBER.includes("@")
    ? config.OWNER_NUMBER
    : `${config.OWNER_NUMBER}@s.whatsapp.net`;

  // Treat newsletter posts as authorized (since only channel admins can post)
  const isOwner = fromMe || jidNormalizedUser(sender) === jidNormalizedUser(ownerJid) || isNewsletter;

  // Extract body
  const body =
    m.message.conversation ||
    m.message.extendedTextMessage?.text ||
    m.message.imageMessage?.caption ||
    m.message.videoMessage?.caption ||
    "";

  // Load current runtime settings
  const settings = await fs.readJson(settingsPath).catch(() => ({
    open_mode: false,
    default_expiry_days: 30
  }));

  const timeStr = new Date().toLocaleTimeString();

  // Precise Logging of Incoming Messages
  const logText = getMsgDescription(m, body);
  if (logText && logText !== "[System/Other]") {
    const chatName = isGroup ? `Group: ${from}` : (isNewsletter ? `Channel: ${from}` : "Private DM");
    console.log(`\x1b[90m[${timeStr}]\x1b[0m \x1b[35m[INCOMING MAIN]\x1b[0m ${chatName} | Sender: @${senderNumber} | Text: "${logText}" | fromMe: ${fromMe}`);
  }

  // GhostWatch: mark sender as replied
  try {
    const tracker = require("../lib/tracker");
    if (tracker.ghostEnabled() && !fromMe && !isGroup && !isNewsletter) {
      tracker.markReplied(sender);
    }
  } catch (err) {}

  // Auto-read incoming messages when enabled in config.json
  if (!fromMe && runtimeConfig.getDynamicConfig().autoRead) {
    await sock.readMessages([m.key]).catch(() => {});
  }

  // 🛡️ Group Anti-Link check (live-gated by config.json categories.group/groups.features.antilink)
  if (isGroup && body && runtimeConfig.isFeatureEnabled("group", "antilink") && runtimeConfig.isFeatureEnabled("groups", "antilink")) {
    const { handleIncomingAntilink } = require("../lib/antilinkHelper");
    const wasHandled = await handleIncomingAntilink(sock, m, body, isOwner);
    if (wasHandled) return; // Halt further processing if message was deleted/handled
  }

  const prefix = config.PREFIX;
  let isCommand = body.startsWith(prefix);
  let args = [];
  let command = "";

  if (isCommand) {
    args = body.slice(prefix.length).trim().split(/ +/);
    command = args.shift().toLowerCase();
  } else if (body.startsWith("-aiskill")) {
    isCommand = true;
    args = body.slice("-aiskill".length).trim().split(/ +/);
    command = "aiskill";
  } else if (body.startsWith("-qnote")) {
    isCommand = true;
    args = body.slice("-qnote".length).trim().split(/ +/);
    command = "qnote";
  }

  const isRegisterCommand = isCommand && command === "register";

  // Auto-Reply intercept (live-gated by config.json categories.autoReplies)
  if (!fromMe && !isNewsletter && runtimeConfig.isCategoryEnabled("autoReplies")) {
    const { handleAutoReplyCheck } = require("../lib/autoReplyHelper");
    const isAutoReplied = await handleAutoReplyCheck(sock, m, body);
    if (isAutoReplied) return;
  }

  // Check if sender is registered and approved (active)
  const user = await User.findByPk(senderNumber);
  const isActiveUser = user && user.status === "active";

  // Check if bot was mentioned or quoted
  const ephem = m.message?.ephemeralMessage ? m.message.ephemeralMessage.message : m.message;
  const contextInfo = ephem?.extendedTextMessage?.contextInfo ||
                      ephem?.imageMessage?.contextInfo ||
                      ephem?.videoMessage?.contextInfo;
  const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : null;
  const mentionedJids = (contextInfo?.mentionedJid || []).map(jidNormalizedUser);
  const isBotMentioned = botJid && (
    mentionedJids.includes(botJid) ||
    (contextInfo?.participant && jidNormalizedUser(contextInfo.participant) === botJid)
  );

  // 🔒 Private mode check: if closed, block if not owner, not active user, not register command, and not bot mentioned
  if (!settings.open_mode && !isOwner && !isActiveUser && !isRegisterCommand && !isBotMentioned) {
    return;
  }

  // 🔓 Public mode greeting check for new users
  if (settings.open_mode && !isOwner && !isCommand) {
    if (!isGroup && !isNewsletter && !greetedUsers.has(sender)) {
      greetedUsers.set(sender, true);
      const welcomeMsg = config.WELCOME_MESSAGE || 
        `🤍 *Hey! I'm Nancy.*\n` +
        `This bot is currently public! You can run commands using the prefix *${prefix}*.\n\n` +
        `— _Powered by Mughal Dev_`;
      await sock.sendMessage(from, { text: welcomeMsg }).catch(() => {});
    }
  }

  if (!isCommand) {
    // Run any monitor hooks on plugins (like autoreact, tracker, etc.)
    for (const p of plugins.values()) {
      const monitorFn = p.monitor || p._monitor;
      if (typeof monitorFn === "function") {
        try {
          const compatM = {
            key: {
              remoteJid: from,
              fromMe: fromMe,
              id: m.key.id,
              participant: sender
            },
            message: m.message
          };
          monitorFn(sock, compatM).catch(() => {});
        } catch (e) {}
      }
    }
    return;
  }

  console.log(`\x1b[90m[${timeStr}]\x1b[0m \x1b[35m[COMMAND MAIN]\x1b[0m Executing: .${command} | Args: ${JSON.stringify(args)}`);

  // Send composing presence update to WhatsApp for immediate websocket warmup
  await sock.sendPresenceUpdate("composing", from).catch(() => {});

  // ⚙️ OWNER-ONLY LIVE .ENV & VARIABLE COMMANDS
  if (["env", "var", "setvar", "getvar", "delvar", "prefix", "setprefix"].includes(command)) {
    const strictOwner = fromMe || jidNormalizedUser(sender) === jidNormalizedUser(ownerJid);
    if (!strictOwner) {
      await sock.sendMessage(from, { text: "🔒 *Owner-only command.* Access denied." }, { quoted: m });
      return;
    }

    const projectDir = path.resolve(__dirname, "..");
    try {
      if (command === "prefix" || command === "setprefix") {
        const nextPrefix = (args[0] || "").trim().slice(0, 3);
        if (!nextPrefix) {
          await sock.sendMessage(from, {
            text: `⚙️ *Current Prefix:* \`${config.PREFIX}\`\n*Usage:* \`${config.PREFIX}prefix <symbol>\``
          }, { quoted: m });
          return;
        }
        envManager.setEnvVar(projectDir, "PREFIX", nextPrefix);
        console.log(`[ENV] UPDATED PREFIX=${nextPrefix} (hot-reloaded .env & config.json)`);
        await sock.sendMessage(from, {
          text: `✅ *Bot Prefix Updated Live*\n\n• *PREFIX:* \`${nextPrefix}\`\n• *Synced:* \`.env\`, \`process.env\`, and \`config.json\``
        }, { quoted: m });
        return;
      }

      if (command === "getvar") {
        const targetRaw = args[0];
        if (!targetRaw) {
          await sock.sendMessage(from, { text: `📌 *Usage:* \`${prefix}getvar KEY\`` }, { quoted: m });
          return;
        }
        const key = envManager.normalizeKey(targetRaw);
        const snap = envManager.getEnvSnapshot(projectDir);
        const found = snap.entries.find((e) => e.key === key);
        const current = found ? found.value : process.env[key];
        if (current === undefined) {
          await sock.sendMessage(from, { text: `❌ Variable \`${key}\` is not defined in \`.env\`.` }, { quoted: m });
          return;
        }
        const display = envManager.isSecretKey(key)
          ? (current ? "•••••••• (masked)" : "(empty)")
          : (current || "(empty)");
        await sock.sendMessage(from, {
          text: `🔑 *${key}*\n• *Value:* \`${display}\`\n• *Type:* \`${envManager.classifyVar(key, current)}\``
        }, { quoted: m });
        return;
      }

      if (command === "delvar") {
        const force = args.some((a) => a.toLowerCase() === "--force");
        const keyArg = args.find((a) => a !== "--force");
        if (!keyArg) {
          await sock.sendMessage(from, { text: `📌 *Usage:* \`${prefix}delvar KEY\` (add \`--force\` for core keys)` }, { quoted: m });
          return;
        }
        const key = envManager.normalizeKey(keyArg);
        if (envManager.isCriticalKey(key) && !force) {
          await sock.sendMessage(from, {
            text: `🛡️ *Protected Core Key:* \`${key}\` cannot be deleted without \`--force\`.\nExample: \`${prefix}delvar ${key} --force\``
          }, { quoted: m });
          return;
        }
        const res = envManager.deleteEnvVar(projectDir, key);
        console.log(`[ENV] DELETED ${key}`);
        await sock.sendMessage(from, {
          text: res.existed
            ? `🗑️ Deleted \`${key}\` from \`.env\` (backup saved to \`.env.bak\`).`
            : `❌ Key \`${key}\` was not present in \`.env\`.`
        }, { quoted: m });
        return;
      }

      // .env / .var / .setvar
      const joined = args.join(" ").trim();
      if (command === "setvar" || joined.includes("=") || (args[0] && args[0].toLowerCase() === "set")) {
        let rawKey = "";
        let rawVal = "";
        if (args[0] && args[0].toLowerCase() === "set" && args.length >= 2) {
          rawKey = args[1];
          rawVal = args.slice(2).join(" ");
        } else if (joined.includes("=")) {
          const eqIdx = joined.indexOf("=");
          rawKey = joined.slice(0, eqIdx).trim();
          rawVal = joined.slice(eqIdx + 1).trim();
        } else if (args.length >= 1) {
          rawKey = args[0];
          rawVal = args.slice(1).join(" ");
        }
        if (!rawKey) {
          await sock.sendMessage(from, { text: `📌 *Usage:* \`${prefix}setvar KEY=VALUE\`` }, { quoted: m });
          return;
        }
        const { entry } = envManager.setEnvVar(projectDir, rawKey, rawVal);
        const maskedLog = envManager.maskLogValue(entry.key, entry.value);
        console.log(`[ENV] UPDATED ${entry.key}=${maskedLog}`);
        const replyVal = envManager.isSecretKey(entry.key) ? "•••••••• (masked)" : (entry.value || "(empty)");
        await sock.sendMessage(from, {
          text: `✅ *Variable Updated Live*\n\n• *Key:* \`${entry.key}\`\n• *Value:* \`${replyVal}\`\n• *Backup:* \`.env.bak\` saved`
        }, { quoted: m });
        return;
      }

      // .env <KEY> or .env get <KEY>
      if (args.length >= 1) {
        const lookupKeyRaw = args[0].toLowerCase() === "get" ? args[1] : args[0];
        if (!lookupKeyRaw) {
          await sock.sendMessage(from, { text: `📌 *Usage:* \`${prefix}env <KEY>\` or \`${prefix}env KEY=VALUE\`` }, { quoted: m });
          return;
        }
        const key = envManager.normalizeKey(lookupKeyRaw);
        const snap = envManager.getEnvSnapshot(projectDir);
        const found = snap.entries.find((e) => e.key === key);
        const current = found ? found.value : process.env[key];
        if (current === undefined) {
          await sock.sendMessage(from, { text: `❌ Variable \`${key}\` is not defined in \`.env\`.` }, { quoted: m });
          return;
        }
        const display = envManager.isSecretKey(key)
          ? (current ? "•••••••• (masked)" : "(empty)")
          : (current || "(empty)");
        await sock.sendMessage(from, {
          text: `🔑 *${key}*\n• *Value:* \`${display}\``
        }, { quoted: m });
        return;
      }

      // .env / .var -> Summary list with secrets masked
      const snap = envManager.getEnvSnapshot(projectDir);
      if (snap.entries.length === 0) {
        await sock.sendMessage(from, { text: "⚙️ `.env` has no variables defined yet." }, { quoted: m });
        return;
      }
      const lines = [`⚙️ *Nancy-Bot Live .env (${snap.entries.length} vars)*`, ""];
      snap.entries.forEach((e) => {
        const valDisplay = e.isSecret
          ? (e.value ? "••••••••" : "(empty)")
          : (e.value ? (e.value.length > 42 ? `${e.value.slice(0, 42)}…` : e.value) : "(empty)");
        lines.push(`• \`${e.key}\` = \`${valDisplay}\``);
      });
      lines.push(
        "",
        `_Set:_ \`${prefix}setvar KEY=VALUE\` | _Get:_ \`${prefix}getvar KEY\` | _Del:_ \`${prefix}delvar KEY\``
      );
      await sock.sendMessage(from, { text: lines.join("\n") }, { quoted: m });
    } catch (err) {
      await sock.sendMessage(from, { text: `❌ *Env Error:* ${err.message}` }, { quoted: m });
    }
    return;
  }

  // Check if dynamic plugin exists
  const plugin = plugins.get(command);
  if (plugin) {
    if (!runtimeConfig.isPluginAllowed(plugin)) {
      console.log(`[${timeStr}] [PLUGIN] Disabled in config.json: ${plugin.category}/${plugin.name}`);
      return;
    }
    // Guards
    if (plugin.ownerOnly && !isOwner) {
      console.log(`\x1b[90m[${timeStr}]\x1b[0m \x1b[33m[GUARD MAIN]\x1b[0m Command .${command} blocked: Owner only`);
      return;
    }
    if (plugin.groupOnly && !isGroup) {
      console.log(`\x1b[90m[${timeStr}]\x1b[0m \x1b[33m[GUARD MAIN]\x1b[0m Command .${command} blocked: Group only`);
      return;
    }
    if (plugin.privateOnly && (isGroup || isNewsletter)) {
      console.log(`\x1b[90m[${timeStr}]\x1b[0m \x1b[33m[GUARD MAIN]\x1b[0m Command .${command} blocked: Private only`);
      return;
    }

    const msg = normalizeMessage(m);
    msg.isBotAdmin = isOwner;
    msg.isSessionOwner = isOwner;
    msg.prefix = prefix;
    msg.vault = vaultBridge;
    try {
      await plugin.execute(sock, msg, args, config, null, settings);
      if (command === "qnote" && args[0]?.toLowerCase() === "save" && args[1] && args.length > 2) {
        const { resolveChatName } = require("../lib/messageHelper");
        const chatName = await resolveChatName(sock, from);
        await vaultBridge.syncNoteFromChat({
          title: args[1],
          content: args.slice(2).join(" ").trim(),
          sender,
          chatId: from,
          chatName,
          tags: ["qnote"]
        }).catch(() => {});
      }
      console.log(`\x1b[90m[${timeStr}]\x1b[0m \x1b[35m[RESPONSE MAIN]\x1b[0m Command .${command} completed successfully.`);
    } catch (err) {
      console.error(`\x1b[90m[${timeStr}]\x1b[0m \x1b[31m[ERROR MAIN]\x1b[0m Command .${command} failed:`, err.message);
    }
    return;
  }

  // Route Commands
  switch (command) {
    // 👤 USER REGISTRATION
    case "register": {
      try {
        const existingUser = await User.findByPk(senderNumber);
        if (existingUser) {
          if (existingUser.status === "pending") {
            await sock.sendMessage(from, { text: `⏳ *Your registration request is already pending owner approval.*` }, { quoted: m });
          } else if (existingUser.status === "active") {
            await sock.sendMessage(from, { text: `✅ *You are already approved!*\nUse \`.pair\` to start your session.` }, { quoted: m });
          } else if (existingUser.status === "banned") {
            await sock.sendMessage(from, { text: `🚫 *You are banned from using Nancy Bot.*` }, { quoted: m });
          } else if (existingUser.status === "rejected") {
            await sock.sendMessage(from, { text: `❌ *Your access request was rejected by the owner.*` }, { quoted: m });
          }
          return;
        }

        // Save pending request to DB
        await User.create({
          phone: senderNumber,
          status: "pending",
        });

        // Notify Owner
        const ownerMsg = 
          `👤 *New User Registration Request*\n\n` +
          `• *Phone:* @${senderNumber}\n` +
          `• *Time:* ${new Date().toLocaleString()}\n\n` +
          `Type \`.approve ${senderNumber}\` to approve.\n` +
          `Type \`.reject ${senderNumber}\` to reject.`;
        await sock.sendMessage(ownerJid, { text: ownerMsg, mentions: [sender] });

        // Notify User
        const userMsg = 
          `📝 *Registration request submitted successfully!*\n\n` +
          `Your request has been forwarded to the owner.\n` +
          `You will receive a notification here once approved.\n\n` +
          `— _Powered by Mughal Dev_`;
        await sock.sendMessage(from, { text: userMsg }, { quoted: m });

      } catch (err) {
        console.error("Registration error:", err);
        await sock.sendMessage(from, { text: "❌ Registration failed. Please try again later." }, { quoted: m });
      }
      break;
    }

    case "pair": {
      try {
        const user = await User.findByPk(senderNumber);
        if (!user || user.status !== "active") {
          return sock.sendMessage(from, { 
            text: `❌ *Access Denied.*\nYour number must be approved by the owner before pairing.\nSend \`.register\` to request access.` 
          }, { quoted: m });
        }

        let targetPhone = args[0]?.replace(/[^0-9]/g, "");
        if (!targetPhone) {
          targetPhone = senderNumber;
        }

        if (targetPhone.length < 10 || targetPhone.length > 15) {
          return sock.sendMessage(from, {
            text: `❌ *Invalid Phone Number.*\nPlease enter a valid phone number with country code (10-15 digits, no +, spaces, or dashes).\n\n*Example:* \`.pair 917795420324\``
          }, { quoted: m });
        }

        const botNumber = jidNormalizedUser(sock.user.id).split("@")[0];
        if (targetPhone === botNumber) {
          return sock.sendMessage(from, { text: "❌ You cannot pair the main bot number as a sub-session." }, { quoted: m });
        }

        // Save target paired phone to master DB for restoration on boot
        user.pairedPhone = targetPhone;
        await user.save();

        await sock.sendMessage(from, { text: `⏳ *Pairing initialized for @${targetPhone}...*\nRequesting pairing code from WhatsApp. Please wait.` }, { quoted: m });
        await SessionManager.startSession(targetPhone, sock, from);
      } catch (err) {
        console.error("Pair command error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to initialize pairing session." }, { quoted: m });
      }
      break;
    }

    // 👑 OWNER COMMANDS
    case "open":
      if (!isOwner) return;
      settings.open_mode = true;
      await fs.writeJson(settingsPath, settings, { spaces: 4 });
      await sock.sendMessage(from, {
        text: `🔓 *Nancy is now PUBLIC.*\nAnyone can message her and use commands.`
      }, { quoted: m });
      break;

    case "close":
      if (!isOwner) return;
      settings.open_mode = false;
      await fs.writeJson(settingsPath, settings, { spaces: 4 });
      await sock.sendMessage(from, {
        text: `🔒 *Nancy is now PRIVATE.*\nOnly the owner can use her. Unregistered users will be blocked.`
      }, { quoted: m });
      break;

    case "approve": {
      if (!isOwner) return;
      const targetPhone = args[0]?.replace(/[^0-9]/g, "");
      if (!targetPhone) {
        return sock.sendMessage(from, { text: `⚠️ *Usage:* \`.approve PHONE\`\nExample: \`.approve 923124030056\`` }, { quoted: m });
      }

      try {
        let user = await User.findByPk(targetPhone);
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + (settings.default_expiry_days || 30));

        if (!user) {
          user = await User.create({
            phone: targetPhone,
            status: "active",
            approvedAt: new Date(),
            expiresAt,
          });
        } else {
          user.status = "active";
          user.approvedAt = new Date();
          user.expiresAt = expiresAt;
          await user.save();
        }

        const userJid = `${targetPhone}@s.whatsapp.net`;
        const approvalMsg = 
          `🎉 *Your Nancy Bot Access has been APPROVED!*\n\n` +
          `• *Expires At:* ${expiresAt.toLocaleDateString()} (30 days)\n` +
          `• *Access Type:* Free (Pairing Allowed)\n\n` +
          `Type \`.pair\` to request your pairing code and start your private session!\n\n` +
          `— _Powered by Mughal Dev_`;
        await sock.sendMessage(userJid, { text: approvalMsg }).catch(() => {});

        await sock.sendMessage(from, { text: `✅ *Approved @${targetPhone} successfully for 30 days.*`, mentions: [userJid] }, { quoted: m });
      } catch (err) {
        console.error("Approve error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to approve user." }, { quoted: m });
      }
      break;
    }

    case "reject": {
      if (!isOwner) return;
      const targetPhone = args[0]?.replace(/[^0-9]/g, "");
      if (!targetPhone) {
        return sock.sendMessage(from, { text: `⚠️ *Usage:* \`.reject PHONE\`\nExample: \`.reject 923124030056\`` }, { quoted: m });
      }

      try {
        const user = await User.findByPk(targetPhone);
        if (!user) {
          return sock.sendMessage(from, { text: `❌ User @${targetPhone} not found in database.` }, { quoted: m });
        }

        user.status = "rejected";
        await user.save();

        const userJid = `${targetPhone}@s.whatsapp.net`;
        await sock.sendMessage(userJid, { text: `❌ *Your access request to Nancy Bot was rejected by the owner.*` }).catch(() => {});

        await sock.sendMessage(from, { text: `❌ *Rejected @${targetPhone}.*` }, { quoted: m });
      } catch (err) {
        console.error("Reject error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to reject user." }, { quoted: m });
      }
      break;
    }

    case "ban": {
      if (!isOwner) return;
      const targetPhone = args[0]?.replace(/[^0-9]/g, "");
      if (!targetPhone) {
        return sock.sendMessage(from, { text: `⚠️ *Usage:* \`.ban PHONE\`\nExample: \`.ban 923124030056\`` }, { quoted: m });
      }

      try {
        let user = await User.findByPk(targetPhone);
        if (!user) {
          user = await User.create({ phone: targetPhone, status: "banned" });
        } else {
          user.status = "banned";
          await user.save();
        }

        const userJid = `${targetPhone}@s.whatsapp.net`;
        await sock.sendMessage(userJid, { text: `🚫 *You have been banned from using Nancy Bot.*` }).catch(() => {});

        await sock.sendMessage(from, { text: `🚫 *Banned @${targetPhone} and locked registry.*` }, { quoted: m });
      } catch (err) {
        console.error("Ban error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to ban user." }, { quoted: m });
      }
      break;
    }

    case "unban": {
      if (!isOwner) return;
      const targetPhone = args[0]?.replace(/[^0-9]/g, "");
      if (!targetPhone) {
        return sock.sendMessage(from, { text: `⚠️ *Usage:* \`.unban PHONE\`\nExample: \`.unban 923124030056\`` }, { quoted: m });
      }

      try {
        const user = await User.findByPk(targetPhone);
        if (!user) {
          return sock.sendMessage(from, { text: `❌ User @${targetPhone} not found in database.` }, { quoted: m });
        }

        user.status = "active";
        await user.save();

        const userJid = `${targetPhone}@s.whatsapp.net`;
        await sock.sendMessage(userJid, { text: `✅ *Your ban has been lifted. You can now use Nancy Bot again.*` }).catch(() => {});

        await sock.sendMessage(from, { text: `✅ *Unbanned @${targetPhone}.*` }, { quoted: m });
      } catch (err) {
        console.error("Unban error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to unban user." }, { quoted: m });
      }
      break;
    }

    case "kick":
    case "unpair": {
      if (!isOwner) return;
      const targetPhone = args[0]?.replace(/[^0-9]/g, "");
      if (!targetPhone) {
        return sock.sendMessage(from, { text: `⚠️ *Usage:* \`.kick PHONE\`\nExample: \`.kick 923124030056\`` }, { quoted: m });
      }

      try {
        await SessionManager.stopSession(targetPhone);
        const resolvedSessionsRoot = path.resolve(config.USER_SESSIONS_DIR);
        const userSessionDir = path.join(resolvedSessionsRoot, targetPhone);
        const resolvedUserDir = path.resolve(userSessionDir);
        if (
          targetPhone &&
          resolvedUserDir &&
          resolvedUserDir !== resolvedSessionsRoot &&
          resolvedUserDir.includes(targetPhone) &&
          !resolvedUserDir.endsWith("nancy_main")
        ) {
          await fs.remove(resolvedUserDir).catch(() => {});
        } else {
          console.warn(`[KICK SAFETY] Prevented deletion of root or invalid directory for phone ${targetPhone}:`, resolvedUserDir);
        }

        const userJid = `${targetPhone}@s.whatsapp.net`;
        await sock.sendMessage(userJid, { text: `⚠️ *Your Nancy Bot session was disconnected by the owner.*` }).catch(() => {});
        await sock.sendMessage(from, { text: `✅ *Successfully disconnected and cleared session for @${targetPhone}.*` }, { quoted: m });
      } catch (err) {
        console.error("Kick error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to end user session." }, { quoted: m });
      }
      break;
    }

    case "expiry": {
      if (!isOwner) return;
      const targetPhone = args[0]?.replace(/[^0-9]/g, "");
      const days = parseInt(args[1] || "30");
      if (!targetPhone) {
        return sock.sendMessage(from, { text: `⚠️ *Usage:* \`.expiry PHONE DAYS\`\nExample: \`.expiry 923124030056 60\`` }, { quoted: m });
      }

      try {
        const user = await User.findByPk(targetPhone);
        if (!user) {
          return sock.sendMessage(from, { text: `❌ User @${targetPhone} not found in database.` }, { quoted: m });
        }

        const newExpiry = new Date();
        newExpiry.setDate(newExpiry.getDate() + days);
        user.expiresAt = newExpiry;
        user.status = "active"; // Re-activate if they were expired
        await user.save();

        // Reset expiry warning flag in their per-user DB
        try {
          const { getUserDb } = require("../lib/db/userDb");
          const { UserSetting } = await getUserDb(targetPhone);
          await UserSetting.upsert({ key: "expiry_warning_sent", value: "false" });
        } catch (e) {
          console.error("Warning reset error:", e.message);
        }

        const userJid = `${targetPhone}@s.whatsapp.net`;
        await sock.sendMessage(userJid, {
          text: `🎉 *Your Nancy Bot access has been extended!*\n\n• *New Expiration:* ${newExpiry.toLocaleDateString()} (${days} days)\n\n— _Powered by Mughal Dev_`
        }).catch(() => {});

        await sock.sendMessage(from, { text: `✅ *Extended expiry for @${targetPhone} by ${days} days.* (Expires: ${newExpiry.toLocaleDateString()})` }, { quoted: m });
      } catch (err) {
        console.error("Expiry update error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to update user expiry." }, { quoted: m });
      }
      break;
    }

    case "broadcast": {
      if (!isOwner) return;
      const broadcastText = args.join(" ").trim();
      if (!broadcastText) {
        return sock.sendMessage(from, { text: "⚠️ Please specify a message to broadcast." }, { quoted: m });
      }

      try {
        const activeUsers = await User.findAll({ where: { status: "active" } });
        if (activeUsers.length === 0) {
          return sock.sendMessage(from, { text: "⚠️ No active users found to broadcast to." }, { quoted: m });
        }

        await sock.sendMessage(from, { text: `⏳ Sending broadcast to ${activeUsers.length} active users...` }, { quoted: m });

        let successCount = 0;
        for (const user of activeUsers) {
          const userJid = `${user.phone}@s.whatsapp.net`;
          try {
            await sock.sendMessage(userJid, {
              text: `📢 *Nancy Bot Broadcast Message*\n\n${broadcastText}\n\n— _Powered by Mughal Dev_`
            });
            successCount++;
          } catch (e) {
            console.error(`Broadcast failed for ${user.phone}:`, e.message);
          }
          await new Promise(r => setTimeout(r, 500)); // Stagger send to prevent spam rate limit
        }

        await sock.sendMessage(from, { text: `✅ *Broadcast completed.* Successfully sent to ${successCount}/${activeUsers.length} users.` }, { quoted: m });
      } catch (err) {
        console.error("Broadcast error:", err);
        await sock.sendMessage(from, { text: "❌ Failed to complete broadcast." }, { quoted: m });
      }
      break;
    }

    case "users": {
      if (!isOwner) return;
      try {
        const users = await User.findAll({ order: [["registeredAt", "DESC"]] });
        if (users.length === 0) {
          return sock.sendMessage(from, { text: "📋 *Nancy Bot User Registry is empty.*" }, { quoted: m });
        }

        let userListText = `📋 *Nancy Bot Registered Users (${users.length})*\n\n`;
        const emojiMap = { pending: "⏳", active: "✅", rejected: "❌", banned: "🚫" };

        users.forEach((u, i) => {
          userListText += `${i + 1}. @${u.phone}\n`;
          userListText += `   • *Status:* ${emojiMap[u.status] || "❓"} ${u.status.toUpperCase()}\n`;
          userListText += `   • *Access:* ${u.accessType.toUpperCase()}\n`;
          if (u.expiresAt) {
            userListText += `   • *Expires:* ${new Date(u.expiresAt).toLocaleDateString()}\n`;
          }
          userListText += `\n`;
        });

        await sock.sendMessage(from, {
          text: userListText.trim(),
          mentions: users.map(u => `${u.phone}@s.whatsapp.net`)
        }, { quoted: m });
      } catch (err) {
        console.error("Users list query failure:", err);
        await sock.sendMessage(from, { text: "❌ Failed to retrieve user list." }, { quoted: m });
      }
      break;
    }

    case "stats": {
      if (!isOwner) return;
      try {
        const total = await User.count();
        const active = await User.count({ where: { status: "active" } });
        const pending = await User.count({ where: { status: "pending" } });
        const banned = await User.count({ where: { status: "banned" } });

        const statsText = 
          `📊 *Nancy Bot Statistics*\n\n` +
          `• *System Mode:* ${settings.open_mode ? "🔓 Public" : "🔒 Private"}\n` +
          `• *Main Session:* Connected\n` +
          `• *Total Users:* ${total}\n` +
          `• *Active Sessions:* ${active}\n` +
          `• *Pending Approval:* ${pending}\n` +
          `• *Banned Users:* ${banned}\n` +
          `• *Uptime:* ${formatUptime(process.uptime())}\n` +
          `• *Memory:* ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)} MB\n\n` +
          `— _Powered by Mughal Dev_`;

        await sock.sendMessage(from, { text: statsText }, { quoted: m });
      } catch (err) {
        console.error("Stats compilation failure:", err);
        await sock.sendMessage(from, { text: "❌ Failed to compile statistics." }, { quoted: m });
      }
      break;
    }

    // ⚡ PUBLIC COMMANDS
    case "ping": {
      if (!runtimeConfig.isFeatureEnabled("utilities", "ping")) return;
      const start = Date.now();
      const pingMsg = await sock.sendMessage(from, { text: "⚡ Pinging Nancy..." }, { quoted: m });
      const latency = Date.now() - start;
      await sock.sendMessage(from, {
        text: `🚀 *Pong! Nancy Latency:* \`${latency}ms\``
      }, { quoted: pingMsg || m });
      break;
    }

    case "runtime":
      await sock.sendMessage(from, {
        text: `🕒 *Nancy Bot Uptime:* \`${formatUptime(process.uptime())}\``
      }, { quoted: m });
      break;

    // 🔐 ENCRYPTED VAULT SYNC COMMANDS (.save, .getnote, .delnote, .notes)
    case "save": {
      if (!runtimeConfig.isFeatureEnabled("vault", "save")) return;
      const { downloadMedia } = require("../lib/utils");
      const { resolveChatName } = require("../lib/messageHelper");
      const chatName = await resolveChatName(sock, from);
      const quoted = contextInfo?.quotedMessage;
      const title = args[0] || `Saved_${Date.now()}`;
      const restText = args.slice(1).join(" ").trim();

      if (quoted) {
        const inner =
          quoted.viewOnceMessageV2?.message ||
          quoted.viewOnceMessage?.message ||
          quoted.ephemeralMessage?.message ||
          quoted;
        const mediaEntry = [
          ["image", inner.imageMessage],
          ["video", inner.videoMessage],
          ["audio", inner.audioMessage],
          ["sticker", inner.stickerMessage],
          ["document", inner.documentMessage]
        ].find(([, obj]) => Boolean(obj));

        if (mediaEntry && runtimeConfig.getVaultSettings().saveMedia) {
          const [mType, mObj] = mediaEntry;
          try {
            const buf = await downloadMedia(mObj, mType);
            await vaultBridge.ingestVaultItem({
              bucket: "saved_media",
              mediaType: mType,
              sender: contextInfo.participant || sender,
              senderName: (contextInfo.participant || sender).split("@")[0],
              chatId: from,
              chatName,
              title,
              caption: mObj.caption || restText || "",
              text: mObj.caption || restText || "",
              fileName: mObj.fileName || `${title}.${mType === "image" ? "jpg" : mType === "video" ? "mp4" : mType === "audio" ? "ogg" : mType === "sticker" ? "webp" : "bin"}`,
              mimeType: mObj.mimetype || "",
              dataBase64: buf.toString("base64")
            });
            await sock.sendMessage(from, { text: `🔐 *Saved ${mType} to Encrypted Vault* (\`${title}\`).` }, { quoted: m });
          } catch (err) {
            await sock.sendMessage(from, { text: `❌ Vault save failed: ${err.message}` }, { quoted: m });
          }
          break;
        }

        const qText =
          inner.conversation ||
          inner.extendedTextMessage?.text ||
          inner.imageMessage?.caption ||
          inner.videoMessage?.caption ||
          restText;
        if (qText) {
          await vaultBridge.syncNoteFromChat({
            title,
            content: qText,
            sender: contextInfo.participant || sender,
            chatId: from,
            chatName,
            tags: ["saved_message"]
          });
          await sock.sendMessage(from, { text: `📝 *Message bookmarked to Vault Notes:* \`${title}\`` }, { quoted: m });
          break;
        }
      }

      if (args.length >= 2) {
        await vaultBridge.syncNoteFromChat({
          title,
          content: restText,
          sender,
          chatId: from,
          chatName,
          tags: ["note"]
        });
        await sock.sendMessage(from, { text: `📝 *Saved to Vault Notes:* \`${title}\`` }, { quoted: m });
      } else {
        await sock.sendMessage(from, { text: "📌 *Usage:* Reply to media/text with `.save <title>` or send `.save <title> <text>`" }, { quoted: m });
      }
      break;
    }

    case "getnote": {
      const title = args.join(" ").trim();
      if (!title) {
        await sock.sendMessage(from, { text: "📝 *Usage:* `.getnote <title>`" }, { quoted: m });
        break;
      }
      const found = await vaultBridge.getNote(title);
      if (!found) {
        await sock.sendMessage(from, { text: `❌ No synced Vault note found for \`${title}\`.` }, { quoted: m });
      } else {
        await sock.sendMessage(from, { text: `📝 *${found.title}*\n\n${found.content}` }, { quoted: m });
      }
      break;
    }

    case "delnote": {
      const title = args.join(" ").trim();
      if (!title) {
        await sock.sendMessage(from, { text: "📝 *Usage:* `.delnote <title>`" }, { quoted: m });
        break;
      }
      const removed = await vaultBridge.deleteNote(title);
      await sock.sendMessage(from, {
        text: removed ? `🗑️ Deleted Vault note \`${title}\`.` : `❌ Note \`${title}\` not found.`
      }, { quoted: m });
      break;
    }

    case "notes": {
      const all = await vaultBridge.listNotes();
      if (!all.length) {
        await sock.sendMessage(from, { text: "📝 *Vault Notes is empty.*" }, { quoted: m });
      } else {
        const lines = [`📝 *Synced Vault Notes (${all.length}):*`, ""];
        all.forEach((n, idx) => lines.push(`${idx + 1}. \`${n.title}\``));
        lines.push("", "_Use `.getnote <title>` to read_");
        await sock.sendMessage(from, { text: lines.join("\n") }, { quoted: m });
      }
      break;
    }

    default:
      break;
  }
}

/**
 * Format seconds to hh:mm:ss
 * @param {number} seconds 
 * @returns {string}
 */
function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h}h ${m}m ${s}s`;
}

module.exports = {
  handleMasterMessage
};
