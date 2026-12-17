const path = require("path");
const { MasterSetting } = require("./db/master");
require("dotenv").config();
const envManager = require("./envManager");

const projectDir = path.resolve(__dirname, "..");

async function getVars() {
  const vars = {};
  const snap = envManager.getEnvSnapshot(projectDir);
  for (const entry of snap.entries) {
    vars[entry.key] = entry.value;
  }
  Object.keys(process.env).forEach(key => {
    if (vars[key] === undefined) {
      vars[key] = process.env[key];
    }
  });

  try {
    const dbSettings = await MasterSetting.findAll();
    dbSettings.forEach(s => {
      vars[s.key.toUpperCase()] = s.value;
    });
  } catch (e) {
    console.error("[vars] Failed to fetch settings from master DB:", e.message);
  }
  return vars;
}

async function setVar(key, value) {
  const normalizedKey = envManager.normalizeKey(key);
  try {
    await MasterSetting.upsert({ key: normalizedKey, value: String(value) });
  } catch (e) {
    console.error("[vars] Failed to upsert setting in master DB:", e.message);
  }
  return envManager.setEnvVar(projectDir, normalizedKey, value);
}

async function delVar(key) {
  const normalizedKey = envManager.normalizeKey(key);
  try {
    await MasterSetting.destroy({ where: { key: normalizedKey } });
  } catch (e) {
    console.error("[vars] Failed to destroy setting in master DB:", e.message);
  }
  return envManager.deleteEnvVar(projectDir, normalizedKey);
}

module.exports = {
  getVars,
  setVar,
  delVar
};
