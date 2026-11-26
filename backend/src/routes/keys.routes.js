const router = require("express").Router();
const crypto = require("crypto");
const { z } = require("zod");
const { ApiKey } = require("../models");
const { API_SCOPES } = require("../models/constants");
const validate = require("../middleware/validate");
const { authenticate, userSessionOnly } = require("../middleware/auth");
const { asyncHandler, sha256, monthKey } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");
const { audit } = require("../services/audit.service");

const QUOTA_CAP = { user: 1000, business: 50000, admin: 1000000 };
const MAX_ACTIVE_KEYS = 10;

router.use(authenticate(), userSessionOnly);

router.get("/", asyncHandler(async (req, res) => {
  const keys = await ApiKey.find({ owner: req.user._id }).sort({ createdAt: -1 }).lean();
  const month = monthKey();
  res.json({
    success: true,
    data: keys.map((k) => ({ ...k, usedThisMonth: k.usage?.month === month ? k.usage.count : 0 })),
    limits: { maxQuota: QUOTA_CAP[req.user.role], scopes: API_SCOPES },
  });
}));

const createSchema = z.object({
  name: z.string().trim().min(2).max(60),
  scopes: z.array(z.enum(API_SCOPES)).min(1).default(["recognition:write", "recognition:read"]),
  quotaMonthly: z.number().int().min(1).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

router.post("/", validate({ body: createSchema }), asyncHandler(async (req, res) => {
  const activeCount = await ApiKey.countDocuments({ owner: req.user._id, revokedAt: null });
  if (activeCount >= MAX_ACTIVE_KEYS) throw ApiError.badRequest(`You can have at most ${MAX_ACTIVE_KEYS} active keys`);
  const cap = QUOTA_CAP[req.user.role];
  const quota = Math.min(req.body.quotaMonthly || Math.min(cap, 1000), cap);
  const prefix = crypto.randomBytes(8).toString("hex").slice(0, 10);
  const secret = crypto.randomBytes(24).toString("base64url");
  const plaintext = `vc_${prefix}_${secret}`;
  const key = await ApiKey.create({
    owner: req.user._id, name: req.body.name, prefix, keyHash: sha256(plaintext), scopes: req.body.scopes, quotaMonthly: quota,
    expiresAt: req.body.expiresInDays ? new Date(Date.now() + req.body.expiresInDays * 86400000) : undefined,
  });
  audit(req, "apikey.create", { resource: "api_key", resourceId: key._id, metadata: { name: key.name, scopes: key.scopes } });
  res.status(201).json({ success: true, data: key, key: plaintext, message: "Copy this key now — it will not be shown again." });
}));

router.delete("/:id", asyncHandler(async (req, res) => {
  const key = await ApiKey.findOneAndUpdate({ _id: req.params.id, owner: req.user._id, revokedAt: null }, { revokedAt: new Date() }, { new: true });
  if (!key) throw ApiError.notFound("Key not found");
  audit(req, "apikey.revoke", { resource: "api_key", resourceId: key._id, metadata: { name: key.name } });
  res.json({ success: true, data: key });
}));

module.exports = router;
