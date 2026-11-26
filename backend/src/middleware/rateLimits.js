const rateLimit = require("express-rate-limit");

const json = (message) => ({ success: false, message });
const base = { standardHeaders: "draft-7", legacyHeaders: false };
const perUser = (req) => (req.user ? `user:${req.user._id}` : req.ip);

const globalLimiter = rateLimit({ ...base, windowMs: 60 * 1000, limit: 600, skip: (req) => req.path.startsWith("/v1/live/"), message: json("Too many requests, slow down.") });
const authLimiter = rateLimit({ ...base, windowMs: 15 * 60 * 1000, limit: 30, skipSuccessfulRequests: true, message: json("Too many authentication attempts. Try again in a few minutes.") });
const recognitionLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: 40,
  keyGenerator: (req) => (req.apiKey ? `key:${req.apiKey._id}` : req.user ? `user:${req.user._id}` : req.ip),
  message: json("Recognition rate limit reached (40/min). Please wait a moment."),
});

const liveFrameLimiter = rateLimit({ ...base, windowMs: 60 * 1000, limit: 480, keyGenerator: perUser, message: json("Live frame rate limit reached — slow down.") });
const liveAiLimiter = rateLimit({ ...base, windowMs: 60 * 1000, limit: 30, keyGenerator: perUser, message: json("AI identification limit reached (30/min).") });

// Anonymous "try it" demo on the home page: visual engine only, per-IP minute and day caps.
const publicTryLimiter = rateLimit({ ...base, windowMs: 60 * 1000, limit: 12, message: json("You're trying it fast! Wait a minute, or create a free account for unlimited scans.") });
const publicTryDailyLimiter = rateLimit({ ...base, windowMs: 24 * 60 * 60 * 1000, limit: 150, message: json("Daily demo limit reached — create a free account to keep scanning.") });

// Daily caps keep a public deployment's AI bill bounded per account.
const DAY = 24 * 60 * 60 * 1000;
const recognitionDailyLimiter = rateLimit({ ...base, windowMs: DAY, limit: 300, keyGenerator: perUser, message: json("Daily scan limit reached (300). Try again tomorrow.") });
const liveAiDailyLimiter = rateLimit({ ...base, windowMs: DAY, limit: 300, keyGenerator: perUser, message: json("Daily AI identification limit reached (300). Live catalogue matching still works.") });

module.exports = { globalLimiter, authLimiter, recognitionLimiter, recognitionDailyLimiter, liveFrameLimiter, liveAiLimiter, liveAiDailyLimiter, publicTryLimiter, publicTryDailyLimiter };
