const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { Session } = require("../models");
const { sha256, randomToken } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");

const REFRESH_COOKIE = "vc_rt";
const REUSE_GRACE_MS = 15 * 1000; // parallel refreshes (multiple tabs, StrictMode) are not treated as theft

const signAccessToken = (user) =>
  jwt.sign({ sub: String(user._id), role: user.role }, env.jwt.accessSecret, { expiresIn: env.jwt.accessTtl, issuer: "visioncart" });

const verifyAccessToken = (token) => jwt.verify(token, env.jwt.accessSecret, { issuer: "visioncart" });

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? "none" : "lax",
    path: "/api/v1/auth",
    maxAge: env.jwt.refreshTtlDays * 24 * 60 * 60 * 1000,
  };
}

async function issueSession(user, req, family, signedInAt) {
  const token = randomToken();
  const session = await Session.create({
    user: user._id,
    tokenHash: sha256(token),
    family: family || randomToken(12),
    signedInAt: signedInAt || new Date(),
    expiresAt: new Date(Date.now() + env.jwt.refreshTtlDays * 86400000),
    userAgent: (req.get("user-agent") || "").slice(0, 300),
    ip: req.ip,
  });
  return { token, session };
}

async function rotateSession(token, req) {
  if (!token) throw ApiError.unauthorized("No refresh token");
  const session = await Session.findOne({ tokenHash: sha256(token) });
  if (!session || session.expiresAt < new Date()) throw ApiError.unauthorized("Session expired");
  if (session.revokedAt) {
    const recentlyRotated = session.revokedReason === "rotated" && Date.now() - session.revokedAt.getTime() < REUSE_GRACE_MS;
    if (!recentlyRotated) {
      // A revoked token was replayed: assume theft and kill the whole token family.
      await Session.updateMany({ family: session.family, revokedAt: null }, { revokedAt: new Date(), revokedReason: "reuse_detected" });
    }
    throw ApiError.unauthorized("Session is no longer valid");
  }
  const next = await issueSession({ _id: session.user }, req, session.family, session.signedInAt || session.createdAt);
  session.revokedAt = new Date();
  session.revokedReason = "rotated";
  session.replacedBy = next.session._id;
  await session.save();
  return { userId: session.user, ...next };
}

async function revokeByToken(token, reason = "logout") {
  if (!token) return;
  await Session.updateOne({ tokenHash: sha256(token), revokedAt: null }, { revokedAt: new Date(), revokedReason: reason });
}

module.exports = { REFRESH_COOKIE, signAccessToken, verifyAccessToken, cookieOptions, issueSession, rotateSession, revokeByToken };
