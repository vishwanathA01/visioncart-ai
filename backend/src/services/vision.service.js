// Routes AI vision requests to the configured provider (VISION_PROVIDER).
const env = require("../config/env");

const LABELS = { gemini: "Google Gemini", claude: "Anthropic Claude" };
const KEY_VAR = { gemini: "GEMINI_API_KEY", claude: "ANTHROPIC_API_KEY" };

function model() {
  if (env.vision.provider === "gemini") return env.vision.gemini.model;
  if (env.vision.provider === "claude") return env.claude.model;
  return null;
}

function status() {
  const { provider, enabled } = env.vision;
  return { enabled, provider, providerLabel: LABELS[provider] || "Off", model: enabled ? model() : null, configuredModel: model(), keyVariable: KEY_VAR[provider] || null };
}

async function identifyProduct(jpegBuffer, options) {
  if (!env.vision.enabled) return { status: "disabled" };
  const impl = env.vision.provider === "claude" ? require("./claude.service") : require("./gemini.service");
  return impl.identifyProduct(jpegBuffer, options);
}

module.exports = { status, identifyProduct };
