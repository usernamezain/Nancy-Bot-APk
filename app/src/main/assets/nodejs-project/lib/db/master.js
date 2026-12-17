// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Master Database (Sequelize + SQLite)
//  Manages registered users, approval statuses, expirations, and global settings.
// ─────────────────────────────────────────────────────────────────────────────

const { Sequelize, DataTypes, Op } = require("sequelize");
const path = require("path");
const fs = require("fs-extra");

const config = require("../../config");

// Ensure the databases directory exists
const dbPath = path.resolve(config.MASTER_DB_PATH);
fs.ensureDirSync(path.dirname(dbPath));

const sequelize = new Sequelize({
  dialect: "sqlite",
  storage: dbPath,
  logging: false, // Suppress console query logging
});

// User model definition
const User = sequelize.define("User", {
  phone: {
    type: DataTypes.STRING,
    primaryKey: true,
    allowNull: false,
    unique: true,
  },
  status: {
    type: DataTypes.ENUM("pending", "active", "rejected", "banned"),
    defaultValue: "pending",
    allowNull: false,
  },
  accessType: {
    type: DataTypes.ENUM("free", "paid"),
    defaultValue: "free",
    allowNull: false,
  },
  pairedPhone: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  registeredAt: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
    allowNull: false,
  },
  approvedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  expiresAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
});

// Message model definition
const Message = sequelize.define("Message", {
  msgId: {
    type: DataTypes.STRING,
    primaryKey: true,
    allowNull: false,
    unique: true,
  },
  chatId: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  sender: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  text: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  mediaType: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  mediaBuffer: {
    type: DataTypes.BLOB,
    allowNull: true,
  },
  timestamp: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  rawMessage: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  fromMe: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
});

// MasterSetting model definition (global key-value store)
const MasterSetting = sequelize.define("MasterSetting", {
  key: {
    type: DataTypes.STRING,
    primaryKey: true,
    allowNull: false,
    unique: true,
  },
  value: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
});

// BusinessCatalog model definition
const BusinessCatalog = sequelize.define("BusinessCatalog", {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  title: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  price: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  imageUrl: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
});

// AutoReply model definition
const AutoReply = sequelize.define("AutoReply", {
  trigger: {
    type: DataTypes.STRING,
    primaryKey: true,
    allowNull: false,
    unique: true,
  },
  reply: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
});

// PortfolioLink model definition
const PortfolioLink = sequelize.define("PortfolioLink", {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  title: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  url: {
    type: DataTypes.STRING,
    allowNull: false,
  },
});

// Add array compatibility to upsert methods
function makeUpsertArrayCompatible(Model) {
  const originalUpsert = Model.upsert.bind(Model);
  Model.upsert = async function(data, options) {
    if (Array.isArray(data)) {
      const results = [];
      for (const item of data) {
        results.push(await originalUpsert(item, options));
      }
      return results;
    } else {
      return originalUpsert(data, options);
    }
  };
}

makeUpsertArrayCompatible(User);
makeUpsertArrayCompatible(MasterSetting);
makeUpsertArrayCompatible(AutoReply);

// Initialize database schema
async function initDatabase() {
  try {
    await sequelize.authenticate();
    await sequelize.sync();
    // Safely add column if not exists in SQLite (for upgrade safety)
    await sequelize.query("ALTER TABLE Users ADD COLUMN pairedPhone TEXT;").catch(() => {});
    await sequelize.query("ALTER TABLE Messages ADD COLUMN rawMessage TEXT;").catch(() => {});
    await sequelize.query("ALTER TABLE Messages ADD COLUMN fromMe BOOLEAN;").catch(() => {});
    console.log("\x1b[32m%s\x1b[0m", "[DATABASE] SQLite master database synced successfully. ✅");
  } catch (err) {
    console.error("\x1b[31m[DATABASE] SQLite Sync failure:\x1b[0m", err.message);
  }
}

module.exports = {
  sequelize,
  User,
  Message,
  MasterSetting,
  BusinessCatalog,
  AutoReply,
  PortfolioLink,
  initDatabase,
  Op,
};
