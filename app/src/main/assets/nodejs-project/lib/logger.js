// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Logger
//  Configures silent pino loggers to keep console clean and readable.
// ─────────────────────────────────────────────────────────────────────────────

const pino = require("pino");

const logger = pino({ level: "warn" });
const filteredLogger = pino({ level: "warn" });

// Mock child logging method to prevent noise and crashes from nested Baileys calls
filteredLogger.child = () => filteredLogger;

module.exports = {
  logger,
  filteredLogger
};
