const router = require("express").Router();
const os = require("os");
const { z } = require("zod");
const mongoose = require("mongoose");
const { User, Product, Brand, Category, RecognitionJob, ApiKey, AuditLog, ProductEmbedding } = require("../models");
const { USER_ROLES } = require("../models/constants");
const validate = require("../middleware/validate");
const { authenticate, requireRole, userSessionOnly } = require("../middleware/auth");
const { asyncHandler, paginate, pageMeta, escapeRegex } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");
const ai = require("../services/ai.service");
const vision = require("../services/vision.service");
const recognition = require("../services/recognition.service");
const vectorIndex = require("../services/vectorIndex.service");
const storage = require("../services/storage.service");
const productService = require("../services/product.service");
const { audit } = require("../services/audit.service");
const { scansByDay, latencyStats, statusCounts } = require("./analytics");

router.use(authenticate(), userSessionOnly, requireRole("admin"));

router.get("/dashboard", validate({ query: z.object({ days: z.coerce.number().int().min(7).max(90).default(14) }) }), asyncHandler(async (req, res) => {
  const { days } = req.query;
  const [users, products, brands, categories, apiKeys, embeddings, series, latency, counts, feedback, topMatched, categoryMix, confidence, recent, roles] = await Promise.all([
    User.countDocuments(),
    Product.countDocuments({ status: "active" }),
    Brand.countDocuments(),
    Category.countDocuments(),
    ApiKey.countDocuments({ revokedAt: null }),
    ProductEmbedding.countDocuments(),
    scansByDay({}, days),
    latencyStats({}),
    statusCounts({}),
    RecognitionJob.aggregate([{ $match: { "feedback.verdict": { $exists: true } } }, { $group: { _id: "$feedback.verdict", count: { $sum: 1 } } }]),
    RecognitionJob.aggregate([
      { $match: { bestMatch: { $ne: null } } },
      { $group: { _id: "$bestMatch", count: { $sum: 1 }, avgScore: { $avg: "$bestScore" } } },
      { $sort: { count: -1 } }, { $limit: 6 },
      { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product", pipeline: [{ $project: { name: 1, slug: 1, images: { $slice: ["$images", 1] }, brandName: 1 } }] } },
      { $unwind: "$product" },
    ]),
    Product.aggregate([{ $match: { status: "active" } }, { $group: { _id: "$categoryName", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    RecognitionJob.aggregate([
      { $match: { status: "completed" } },
      { $group: { _id: { $ifNull: [{ $arrayElemAt: ["$results.confidence", 0] }, "none"] }, count: { $sum: 1 } } },
    ]),
    RecognitionJob.find().sort({ createdAt: -1 }).limit(8).select("status image.url bestScore createdAt timings.totalMs channel")
      .populate("owner", "name email").populate("bestMatch", "name slug").lean(),
    User.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]),
  ]);
  const fb = Object.fromEntries(feedback.map((f) => [f._id, f.count]));
  const rated = (fb.correct || 0) + (fb.incorrect || 0) + (fb.partial || 0);
  res.json({
    success: true,
    data: {
      totals: { users, products, brands, categories, apiKeys, embeddings, scans: counts.total },
      scans: counts,
      series,
      latency,
      feedback: { correct: fb.correct || 0, incorrect: fb.incorrect || 0, partial: fb.partial || 0, accuracy: rated ? ((fb.correct || 0) + 0.5 * (fb.partial || 0)) / rated : null },
      topMatched: topMatched.map((t) => ({ product: t.product, count: t.count, avgScore: t.avgScore })),
      categoryMix: categoryMix.map((c) => ({ name: c._id || "Uncategorised", count: c.count })),
      confidence: Object.fromEntries(confidence.map((c) => [c._id, c.count])),
      roles: Object.fromEntries(roles.map((r) => [r._id, r.count])),
      recent,
    },
  });
}));

const usersQuery = z.object({ q: z.string().trim().max(80).optional(), role: z.enum(USER_ROLES).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() });

router.get("/users", validate({ query: usersQuery }), asyncHandler(async (req, res) => {
  const { page, limit, skip } = paginate(req.query, { defaultLimit: 20 });
  const filter = {};
  if (req.query.role) filter.role = req.query.role;
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(req.query.q), "i");
    filter.$or = [{ name: rx }, { email: rx }, { company: rx }];
  }
  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  res.json({ success: true, data: items.map(({ passwordHash, ...u }) => u), meta: pageMeta(page, limit, total) });
}));

router.patch("/users/:id", validate({ body: z.object({ role: z.enum(USER_ROLES).optional(), status: z.enum(["active", "suspended"]).optional() }) }), asyncHandler(async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) throw ApiError.badRequest("You cannot change your own role or status");
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound("User not found");
  const before = { role: user.role, status: user.status };
  Object.assign(user, req.body);
  await user.save();
  if (req.body.status === "suspended") {
    await mongoose.model("Session").updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date(), revokedReason: "suspended" });
  }
  audit(req, "admin.user_update", { resource: "user", resourceId: user._id, metadata: { before, after: req.body, email: user.email } });
  res.json({ success: true, data: user });
}));

router.get("/audit", validate({ query: z.object({ action: z.string().max(60).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() }) }), asyncHandler(async (req, res) => {
  const { page, limit, skip } = paginate(req.query, { defaultLimit: 30 });
  const filter = req.query.action ? { action: new RegExp(`^${escapeRegex(req.query.action)}`) } : {};
  const [items, total, actions] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter),
    AuditLog.distinct("action"),
  ]);
  res.json({ success: true, data: items, meta: pageMeta(page, limit, total), actions: actions.sort() });
}));

router.get("/system", asyncHandler(async (_req, res) => {
  const [aiHealth, aiModels, dbStats] = await Promise.all([
    ai.health(),
    ai.models().catch((e) => ({ error: e.message })),
    mongoose.connection.db.stats().catch(() => null),
  ]);
  const mem = process.memoryUsage();
  res.json({
    success: true,
    data: {
      aiService: { ...aiHealth, models: aiModels.models || [], active: aiModels.active, error: aiModels.error },
      visionAI: vision.status(),
      index: vectorIndex.stats(),
      queue: recognition.queueStats(),
      storage: storage.provider,
      database: dbStats ? { name: dbStats.db, collections: dbStats.collections, objects: dbStats.objects, dataSizeMb: +(dbStats.dataSize / 1048576).toFixed(2) } : null,
      runtime: { node: process.version, platform: `${os.platform()} ${os.arch()}`, uptimeSeconds: Math.round(process.uptime()), rssMb: +(mem.rss / 1048576).toFixed(1), heapMb: +(mem.heapUsed / 1048576).toFixed(1) },
    },
  });
}));

let reindexing = null;
router.post("/reindex", asyncHandler(async (req, res) => {
  if (reindexing) return res.status(409).json({ success: false, message: "A reindex is already running", progress: reindexing });
  const products = await Product.find({ status: { $ne: "archived" } });
  reindexing = { total: products.length, done: 0, failed: 0, startedAt: new Date() };
  audit(req, "admin.reindex", { metadata: { products: products.length } });
  res.status(202).json({ success: true, message: `Re-indexing ${products.length} products in the background`, progress: reindexing });
  (async () => {
    for (const product of products) {
      const { warnings } = await productService.reindexProduct(product).catch((e) => ({ warnings: [{ type: "embedding_failed", message: e.message }] }));
      if (warnings.some((w) => w.type === "embedding_failed")) reindexing.failed += 1;
      reindexing.done += 1;
    }
    vectorIndex.invalidate();
    reindexing = null;
  })();
}));

router.get("/reindex", (_req, res) => res.json({ success: true, running: Boolean(reindexing), progress: reindexing }));

module.exports = router;
