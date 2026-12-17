// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Noise Filter
//  Filters out heavy libsignal decrypt/session logging from stdout/stderr.
// ─────────────────────────────────────────────────────────────────────────────

const NOISE_PATTERNS = [
  "Closing session", "Closing open session", "SessionEntry",
  "_chains:", "chainKey:", "messageKeys:", "chainType:",
  "registrationId:", "currentRatchet:", "ephemeralKeyPair:",
  "lastRemoteEphemeralKey:", "previousCounter:", "rootKey:",
  "indexInfo:", "baseKeyType:", "remoteIdentityKey:", "pendingPreKey:",
  "signedKeyId:", "preKeyId:", "baseKey:", "used:", "created:", "closed:",
  "Failed to decrypt message", "Session error:", "MessageCounterError",
  "Key used already or never filled", "pubKey:", "privKey:",
  "No sessions", "prekey bundle", "favor of incoming",
  "<Buffer ", "chainType: 1", "chainType: 2"
];

function isNoise(chunk) {
  const s = typeof chunk === "string" ? chunk : chunk?.toString("utf8") || "";
  return NOISE_PATTERNS.some(p => s.includes(p));
}

function setupNoiseFilter() {
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  const origStderrWrite = process.stderr.write.bind(process.stderr);

  process.stdout.write = function(chunk, enc, cb) {
    if (isNoise(chunk)) {
      if (typeof enc === "function") enc();
      else if (cb) cb();
      return true;
    }
    return origStdoutWrite(chunk, enc, cb);
  };

  process.stderr.write = function(chunk, enc, cb) {
    if (isNoise(chunk)) {
      if (typeof enc === "function") enc();
      else if (cb) cb();
      return true;
    }
    return origStderrWrite(chunk, enc, cb);
  };
}

module.exports = {
  setupNoiseFilter,
  NOISE_PATTERNS
};
