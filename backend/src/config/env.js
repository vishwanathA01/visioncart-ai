const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

const nodeEnv = process.env.NODE_ENV || "development";
const isProd = nodeEnv === "production";

function required(name, fallback) {
  const value = process.env[name] || fallback;
  if (isProd && (!value || value.startsWith("replace_with"))) {
    throw new Error(`${name} must be set to a strong value in production`);
  }
  return value;
}

const env = {
  nodeEnv,
  isProd,
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI || (isProd ? "" : "mongodb://127.0.0.1:27017/visioncart_ai"),
  frontendUrls: (process.env.FRONTEND_URL || "http://localhost:5173").split(",").map((s) => s.trim()).filter(Boolean),
  publicApiUrl: (process.env.PUBLIC_API_URL || "").replace(/\/$/, ""),
  jwt: {
    accessSecret: required("JWT_ACCESS_SECRET", isProd ? "" : "dev_access_secret_change_me"),
    refreshSecret: required("JWT_REFRESH_SECRET", isProd ? "" : "dev_refresh_secret_change_me"),
    accessTtl: process.env.JWT_ACCESS_TTL || "15m",
    refreshTtlDays: Number(process.env.JWT_REFRESH_TTL_DAYS) || 7,
  },
  ai: {
    url: (process.env.AI_SERVICE_URL || "http://localhost:8000").replace(/\/$/, ""),
    secret: process.env.AI_SERVICE_SECRET || "",
    timeoutMs: Number(process.env.AI_SERVICE_TIMEOUT_MS) || 20000,
  },
  vision: {
    // Which LLM reads brands / model numbers / printed text: gemini | claude | off
    provider: (process.env.VISION_PROVIDER || "gemini").toLowerCase(),
    gemini: {
      apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "",
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      thinkingLevel: process.env.GEMINI_THINKING_LEVEL || "minimal",
      timeoutMs: Number(process.env.GEMINI_TIMEOUT_MS) || 30000,
    },
  },
  claude: {
    // auto: enabled when ANTHROPIC_API_KEY is present; on/off force it.
    mode: (process.env.CLAUDE_VISION || "auto").toLowerCase(),
    model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
    effort: process.env.CLAUDE_EFFORT || "low",
    timeoutMs: Number(process.env.CLAUDE_TIMEOUT_MS) || 60000,
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || "",
    apiKey: process.env.CLOUDINARY_API_KEY || "",
    apiSecret: process.env.CLOUDINARY_API_SECRET || "",
  },
  // Vercel functions have a read-only filesystem except /tmp.
  serverless: Boolean(process.env.VERCEL),
  uploadDir: process.env.VERCEL ? "/tmp/visioncart-uploads" : path.resolve(__dirname, "../../uploads"),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 10,
  recognition: {
    concurrency: Number(process.env.RECOGNITION_CONCURRENCY) || 2,
    maxAttempts: 3,
  },
};

// In development, accept both localhost and 127.0.0.1 spellings of each allowed origin.
if (!isProd) {
  const variants = env.frontendUrls.flatMap((u) => [u, u.replace("://localhost", "://127.0.0.1"), u.replace("://127.0.0.1", "://localhost")]);
  env.frontendUrls = [...new Set(variants)];
}

env.cloudinary.enabled = Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret);
env.blob = { enabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN) };
env.claude.enabled = env.claude.mode === "on" || (env.claude.mode === "auto" && Boolean(process.env.ANTHROPIC_API_KEY));
env.vision.enabled =
  env.vision.provider === "gemini" ? Boolean(env.vision.gemini.apiKey) : env.vision.provider === "claude" ? env.claude.enabled : false;

module.exports = env;
