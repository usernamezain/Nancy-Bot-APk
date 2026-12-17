// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Per-User SQLite Database Factory
//  Dynamically spawns and caches Sequelize connections for isolated user DBs.
// ─────────────────────────────────────────────────────────────────────────────

const { Sequelize, DataTypes } = require("sequelize");
const path = require("path");
const fs = require("fs-extra");

const config = require("../../config");

// Cache of active database connections: phone -> { sequelize, UserSetting, BusinessCatalog, AutoReply, PortfolioLink }
const connections = new Map();

/**
 * Get the database connection and models for a specific user phone number
 * @param {string} phone 
 * @returns {Promise<{UserSetting: any, BusinessCatalog: any, AutoReply: any, PortfolioLink: any}>}
 */
async function getUserDb(phone) {
  if (connections.has(phone)) {
    return connections.get(phone);
  }

  // Ensure the user databases directory exists under the databases directory
  const dbDir = path.resolve(config.USER_DATABASES_DIR, "users");
  await fs.ensureDir(dbDir);
  const dbPath = path.join(dbDir, `${phone}.db`);

  const sequelize = new Sequelize({
    dialect: "sqlite",
    storage: dbPath,
    logging: false, // Suppress console query logging
  });

  // 1. Define per-user settings table
  const UserSetting = sequelize.define("UserSetting", {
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

  // 2. Define per-user business catalog table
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

  // 3. Define per-user auto replies table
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

  // 4. Define per-user portfolio links table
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

  // 5. Define per-user quick notes table
  const Note = sequelize.define("Note", {
    title: {
      type: DataTypes.STRING,
      primaryKey: true,
      allowNull: false,
      unique: true,
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
  });

  // 6. Define per-user vault settings table (for notes password vault)
  const VaultSetting = sequelize.define("VaultSetting", {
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

  // 7. Define per-user vault notes table (encrypted)
  const VaultNote = sequelize.define("VaultNote", {
    title: {
      type: DataTypes.STRING,
      primaryKey: true,
      allowNull: false,
      unique: true,
    },
    content: {
      type: DataTypes.TEXT,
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

  makeUpsertArrayCompatible(UserSetting);
  makeUpsertArrayCompatible(AutoReply);
  makeUpsertArrayCompatible(VaultSetting);

  // Authenticate and sync the schemas for this connection
  await sequelize.authenticate();
  await sequelize.sync();

  const dbObject = { UserSetting, BusinessCatalog, AutoReply, PortfolioLink, Note, VaultSetting, VaultNote, sequelize };
  connections.set(phone, dbObject);

  return dbObject;
}

/**
 * Close and clean connection from cache
 * @param {string} phone 
 */
async function closeUserDb(phone) {
  const dbObject = connections.get(phone);
  if (dbObject) {
    try {
      await dbObject.sequelize.close();
    } catch (e) {}
    connections.delete(phone);
  }
}

module.exports = {
  getUserDb,
  closeUserDb,
};
