const crypto = require("crypto");
const { User, ApiKey } = require("../models");
const ApiError = require("../utils/ApiError");
const { sha256, monthKey } = require("../utils/helpers");
const { verifyAccessToken } = require("../services/token.service");

async function loadUser(id) {
  const user = await User.findById(id);
  if (!user) throw ApiError.unauthorized("Account not found");
  if (user.status !== "active") throw ApiError.forbidden("Account suspended");
  return user;
}

async function fromBearer(req) {
  const header = req.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return false;
  let payload;
  try {
    payload = verifyAccessToken(header.slice(7));
  } catch (error) {
    throw ApiError.unauthorized(error.name === "TokenExpiredError" ? "Access token expired" : "Invalid access token");
  }
  req.user = await loadUser(payload.sub);
  req.authMethod = "jwt";
  return true;
}

// API keys look like vc_<prefix>_<secret>. Only the hash is stored.
async function fromApiKey(req, scope) {
  const raw = req.get("x-api-key");
  if (!raw) return false;
  const match = /^vc_([a-z0-9]{10})_([A-Za-z0-9_-]{20,})$/.exec(raw.trim());
  if (!match) throw ApiError.unauthorized("Malformed API key");
  const key = await ApiKey.findOne({ prefix: match[1] }).select("+keyHash");
  const expected = key ? Buffer.from(key.keyHash, "hex") : Buffer.alloc(32);
  const actual = Buffer.from(sha256(raw.trim()), "hex");
  if (!key || !crypto.timingSafeEqual(expected, actual)) throw ApiError.unauthorized("Invalid API key");
  if (key.revokedAt) throw ApiError.unauthorized("API key revoked");
  if (key.expiresAt && key.expiresAt < new Date()) throw ApiError.unauthorized("API key expired");
  if (scope && !key.scopes.includes(scope)) throw ApiError.forbidden(`API key is missing the ${scope} scope`);

  const month = monthKey();
  const used = key.usage?.month === month ? key.usage.count : 0;
  if (used >= key.quotaMonthly) throw new ApiError(429, `Monthly quota of ${key.quotaMonthly} requests exhausted`);
  await ApiKey.updateOne(
    { _id: key._id },
    { $set: { "usage.month": month, "usage.count": used + 1, lastUsedAt: new Date() }, $inc: { totalRequests: 1 } },
  );
  req.user = await loadUser(key.owner);
  req.apiKey = key;
  req.authMethod = "api_key";
  return true;
}

const authenticate = ({ apiKeyScope } = {}) => async (req, _res, next) => {
  try {
    const ok = (apiKeyScope && (await fromApiKey(req, apiKeyScope))) || (await fromBearer(req));
    if (!ok) throw ApiError.unauthorized();
    next();
  } catch (error) {
    next(error);
  }
};

const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
  next();
};

// Mutations and account features require an interactive user session, not an API key.
const userSessionOnly = (req, _res, next) =>
  req.authMethod === "api_key" ? next(ApiError.forbidden("This endpoint requires a signed-in user, not an API key")) : next();

module.exports = { authenticate, requireRole, userSessionOnly };
