const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const { getUserDb } = require("./db/userDb");
const masterDb = require("./db/master");

/**
 * Scans incoming message for auto-reply triggers and responds if found.
 * @param {import("@whiskeysockets/baileys").WASocket} sock 
 * @param {import("@whiskeysockets/baileys").proto.IWebMessageInfo} m 
 * @param {string} body 
 * @returns {Promise<boolean>} True if an auto-reply was triggered and sent, false otherwise.
 */
async function handleAutoReplyCheck(sock, m, body) {
  if (!body || typeof body !== "string") return false;
  const from = m.key.remoteJid;
  if (m.key.fromMe) return false;

  const cleanBody = body.trim().toLowerCase();
  if (!cleanBody) return false;

  try {
    let AutoReplyModel, BusinessCatalogModel, PortfolioLinkModel;

    if (sock.isMaster) {
      AutoReplyModel = masterDb.AutoReply;
      BusinessCatalogModel = masterDb.BusinessCatalog;
      PortfolioLinkModel = masterDb.PortfolioLink;
    } else {
      const phone = sock.phone || jidNormalizedUser(sock.user.id).split("@")[0];
      const userDb = await getUserDb(phone);
      AutoReplyModel = userDb.AutoReply;
      BusinessCatalogModel = userDb.BusinessCatalog;
      PortfolioLinkModel = userDb.PortfolioLink;
    }

    if (!AutoReplyModel) return false;

    // Fetch all auto-replies and match case-insensitively in JS
    // (Supabase doesn't support Sequelize fn/col helpers)
    const allReplies = await AutoReplyModel.findAll();
    const match = allReplies.find(r => r.trigger?.toLowerCase() === cleanBody);

    if (!match) return false;

    let response = match.reply;

    // Check placeholders: {catalog} and {portfolio}
    if (response.includes("{catalog}")) {
      const items = await BusinessCatalogModel.findAll();
      let catalogText = "*🛍️ Our Catalog:* \n\n";
      if (items.length === 0) {
        catalogText += "No items in catalog.";
      } else {
        items.forEach((item, index) => {
          catalogText += `*${index + 1}. ${item.title}*\n`;
          if (item.price) catalogText += `💰 *Price:* ${item.price}\n`;
          if (item.description) catalogText += `📝 *Description:* ${item.description}\n`;
          if (item.imageUrl) catalogText += `🖼️ *Image URL:* ${item.imageUrl}\n`;
          catalogText += `\n`;
        });
      }
      response = response.replace(/{catalog}/g, catalogText.trim());
    }

    if (response.includes("{portfolio}")) {
      const links = await PortfolioLinkModel.findAll();
      let portfolioText = "*💼 Portfolio/Projects:* \n\n";
      if (links.length === 0) {
        portfolioText += "No portfolio links found.";
      } else {
        links.forEach((link, index) => {
          portfolioText += `🔗 *${index + 1}. ${link.title}:* ${link.url}\n`;
        });
      }
      response = response.replace(/{portfolio}/g, portfolioText.trim());
    }

    // Send the auto-reply response
    await sock.sendMessage(from, { text: response }, { quoted: m });
    return true;

  } catch (err) {
    console.error("[AUTO REPLY ERROR]:", err.message);
    return false;
  }
}

module.exports = {
  handleAutoReplyCheck
};
