const router = require("express").Router();
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const { User, Session } = require("../models");
const validate = require("../middleware/validate");
const { authenticate } = require("../middleware/auth");
const { authLimiter } = require("../middleware/rateLimits");
const { asyncHandler, sha256 } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");
const { audit } = require("../services/audit.service");
const tokens = require("../services/token.service");

const DUMMY_HASH = bcrypt.hashSync("timing-equaliser", 10);
const password = z.string().min(8, "Use at least 8 characters").max(128)
  .regex(/[A-Za-z]/, "Include at least one letter").regex(/[0-9]/, "Include at least one number");
const email = z.string().trim().toLowerCase().email("Enter a valid email");

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  email,
  password,
  company: z.string().trim().max(120).optional(),
  accountType: z.enum(["user", "business"]).default("user"),
});
const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
const profileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  company: z.string().trim().max(120).optional(),
  preferences: z.object({
    theme: z.enum(["dark", "light", "system"]).optional(),
    defaultTopK: z.number().int().min(1).max(20).optional(),
    aiAssist: z.boolean().optional(),
  }).optional(),
});
const passwordSchema = z.object({ currentPassword: z.string().min(1), newPassword: password });

async function startSession(req, res, user) {
  const { token } = await tokens.issueSession(user, req);
  res.cookie(tokens.REFRESH_COOKIE, token, tokens.cookieOptions());
  return { user, accessToken: tokens.signAccessToken(user) };
}

router.post("/register", authLimiter, validate({ body: registerSchema }), asyncHandler(async (req, res) => {
  const { name, email: mail, password: pass, company, accountType } = req.body;
  if (await User.exists({ email: mail })) throw ApiError.conflict("An account with this email already exists");
  const isFirstUser = (await User.estimatedDocumentCount()) === 0;
  const user = await User.create({
    name, email: mail, company, passwordHash: await bcrypt.hash(pass, 12),
    role: isFirstUser ? "admin" : accountType, lastLoginAt: new Date(),
  });
  req.user = user;
  audit(req, "auth.register", { resource: "user", resourceId: user._id, metadata: { role: user.role } });
  res.status(201).json({ success: true, data: await startSession(req, res, user) });
}));

router.post("/login", authLimiter, validate({ body: loginSchema }), asyncHandler(async (req, res) => {
  const user = await User.findOne({ email: req.body.email }).select("+passwordHash");
  const valid = await bcrypt.compare(req.body.password, user?.passwordHash || DUMMY_HASH);
  if (!user || !valid) {
    audit(req, "auth.login_failed", { resource: "user", resourceId: user?._id, metadata: { email: req.body.email } });
    throw ApiError.unauthorized("Incorrect email or password");
  }
  if (user.status !== "active") throw ApiError.forbidden("This account has been suspended");
  user.lastLoginAt = new Date();
  await user.save();
  req.user = user;
  audit(req, "auth.login", { resource: "user", resourceId: user._id });
  res.json({ success: true, data: await startSession(req, res, user) });
}));

router.post("/refresh", asyncHandler(async (req, res) => {
  // No cookie simply means "not signed in" — answer quietly instead of erroring.
  if (!req.cookies?.[tokens.REFRESH_COOKIE]) return res.json({ success: true, data: null });
  try {
    const { userId, token } = await tokens.rotateSession(req.cookies?.[tokens.REFRESH_COOKIE], req);
    const user = await User.findById(userId);
    if (!user || user.status !== "active") throw ApiError.unauthorized("Account unavailable");
    res.cookie(tokens.REFRESH_COOKIE, token, tokens.cookieOptions());
    res.json({ success: true, data: { user, accessToken: tokens.signAccessToken(user) } });
  } catch (error) {
    res.clearCookie(tokens.REFRESH_COOKIE, { ...tokens.cookieOptions(), maxAge: undefined });
    throw error;
  }
}));

router.post("/logout", asyncHandler(async (req, res) => {
  await tokens.revokeByToken(req.cookies?.[tokens.REFRESH_COOKIE]);
  res.clearCookie(tokens.REFRESH_COOKIE, { ...tokens.cookieOptions(), maxAge: undefined });
  res.json({ success: true });
}));

router.get("/me", authenticate(), (req, res) => res.json({ success: true, data: req.user }));

router.patch("/me", authenticate(), validate({ body: profileSchema }), asyncHandler(async (req, res) => {
  const { preferences, ...rest } = req.body;
  Object.assign(req.user, rest);
  if (preferences) Object.entries(preferences).forEach(([k, v]) => { req.user.preferences[k] = v; });
  await req.user.save();
  res.json({ success: true, data: req.user });
}));

router.post("/change-password", authenticate(), validate({ body: passwordSchema }), asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("+passwordHash");
  if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) throw ApiError.badRequest("Current password is incorrect");
  user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
  await user.save();
  await Session.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date(), revokedReason: "password_changed" });
  audit(req, "auth.password_changed", { resource: "user", resourceId: user._id });
  res.json({ success: true, data: await startSession(req, res, user), message: "Password updated. Other sessions were signed out." });
}));

router.get("/sessions", authenticate(), asyncHandler(async (req, res) => {
  const currentHash = req.cookies?.[tokens.REFRESH_COOKIE] ? sha256(req.cookies[tokens.REFRESH_COOKIE]) : null;
  const sessions = await Session.find({ user: req.user._id, revokedAt: null, expiresAt: { $gt: new Date() } })
    .select("tokenHash userAgent ip createdAt signedInAt lastUsedAt expiresAt").sort({ createdAt: -1 }).lean();
  res.json({
    success: true,
    data: sessions.map(({ tokenHash, ...s }) => ({ ...s, current: tokenHash === currentHash })),
  });
}));

router.delete("/sessions/:id", authenticate(), asyncHandler(async (req, res) => {
  const result = await Session.updateOne({ _id: req.params.id, user: req.user._id, revokedAt: null }, { revokedAt: new Date(), revokedReason: "user_revoked" });
  if (!result.matchedCount) throw ApiError.notFound("Session not found");
  res.json({ success: true });
}));

module.exports = router;
