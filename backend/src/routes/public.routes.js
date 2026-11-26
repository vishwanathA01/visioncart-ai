// Unauthenticated endpoints for the public home page.
// The demo uses the visual engine only — no paid AI calls — and stores nothing.
const router = require("express").Router();
const { Product, Category } = require("../models");
const { upload, verifyImages } = require("../middleware/upload");
const { publicTryLimiter, publicTryDailyLimiter } = require("../middleware/rateLimits");
const { asyncHandler } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");
const ai = require("../services/ai.service");
const matching = require("../services/matching.service");
const vision = require("../services/vision.service");

router.post("/try", publicTryDailyLimiter, publicTryLimiter, upload.single("image"), verifyImages, asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest("Attach a photo in the `image` field");
  const started = Date.now();
  const analysis = await ai.analyze(req.file.buffer, req.file.detected.mime, { barcode: true, retry: false, timeoutMs: 8000 });
  const results = await matching.rank({ analysis, topK: 3 });
  res.json({
    success: true,
    data: {
      bbox: analysis.object.bbox,
      objectFound: analysis.object.found,
      colors: analysis.colors.slice(0, 5).map(({ hex, name, ratio }) => ({ hex, name, ratio })),
      quality: { score: analysis.quality.score, issues: analysis.quality.issues },
      barcode: analysis.barcode,
      image: analysis.image,
      results: matching.slim(results),
      analysisMs: analysis.latencyMs,
      latencyMs: Date.now() - started,
    },
  });
}));

// Small, cacheable facts for the home page (real counts, no personal data).
router.get("/overview", asyncHandler(async (_req, res) => {
  const [products, categories, showcase] = await Promise.all([
    Product.countDocuments({ status: "active" }),
    Category.countDocuments(),
    Product.find({ status: "active", "images.0": { $exists: true } }).sort({ "stats.scanMatches": -1, createdAt: 1 }).limit(8).select("name slug images brandName").lean(),
  ]);
  const v = vision.status();
  res.set("Cache-Control", "public, max-age=60");
  res.json({
    success: true,
    data: {
      products, categories,
      aiVision: { enabled: v.enabled, model: v.enabled ? v.model : null },
      showcase: showcase.map((p) => ({ name: p.name, slug: p.slug, brandName: p.brandName, image: p.images[0].url })),
    },
  });
}));

module.exports = router;
