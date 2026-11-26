const router = require("express").Router();
const { z } = require("zod");
const { Product, Brand, Category } = require("../models");
const validate = require("../middleware/validate");
const { authenticate } = require("../middleware/auth");
const { upload, verifyImages } = require("../middleware/upload");
const { recognitionLimiter } = require("../middleware/rateLimits");
const { asyncHandler, escapeRegex, savedSet } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");
const ai = require("../services/ai.service");
const matching = require("../services/matching.service");

router.use(authenticate({ apiKeyScope: "search:read" }));

// Autocomplete for the command palette and search boxes.
router.get("/suggest", validate({ query: z.object({ q: z.string().trim().min(1).max(80) }) }), asyncHandler(async (req, res) => {
  const rx = new RegExp(escapeRegex(req.query.q), "i");
  const [products, brands, categories] = await Promise.all([
    Product.find({ status: "active", $or: [{ name: rx }, { brandName: rx }, { tags: rx }, { sku: rx }, { barcode: req.query.q }] })
      .sort({ "stats.scanMatches": -1 }).limit(6).select("name slug images brandName price currency").lean(),
    Brand.find({ name: rx }).limit(4).select("name slug").lean(),
    Category.find({ name: rx }).limit(4).select("name slug icon").lean(),
  ]);
  res.json({ success: true, data: { products, brands, categories } });
}));

// Synchronous "search by image": no job is persisted.
router.post("/visual", recognitionLimiter, upload.single("image"), verifyImages, asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest("Attach an image in the `image` field");
  const started = Date.now();
  const analysis = await ai.analyze(req.file.buffer, req.file.detected.mime);
  const saved = savedSet(req.user);
  const results = (await matching.rank({ analysis, topK: Math.min(Number(req.query.limit) || 12, 30) }))
    .map((r) => ({ ...r, product: { ...r.product, saved: saved.has(String(r.product._id)) } }));
  res.json({
    success: true,
    data: {
      results,
      analysis: { colors: analysis.colors, bbox: analysis.object.bbox, quality: analysis.quality, barcode: analysis.barcode, image: analysis.image },
      latencyMs: Date.now() - started,
    },
  });
}));

function hexToLab(hex) {
  const v = hex.replace("#", "");
  const rgb = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [x, y, z] = [
    (0.4124564 * rgb[0] + 0.3575761 * rgb[1] + 0.1804375 * rgb[2]) / 0.95047,
    0.2126729 * rgb[0] + 0.7151522 * rgb[1] + 0.072175 * rgb[2],
    (0.0193339 * rgb[0] + 0.119192 * rgb[1] + 0.9503041 * rgb[2]) / 1.08883,
  ];
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

// Shop by colour: perceptual (CIELAB ΔE) distance to each product's dominant colours.
router.get("/color", validate({ query: z.object({ hex: z.string().regex(/^#?[0-9a-fA-F]{6}$/), limit: z.coerce.number().int().min(1).max(60).default(24) }) }), asyncHandler(async (req, res) => {
  const target = hexToLab(req.query.hex);
  const saved = savedSet(req.user);
  const products = await Product.find({ status: "active", "colors.0": { $exists: true } }).select("name slug images brandName categoryName price currency colors").lean();
  const scored = products.map((p) => {
    let best = 0;
    let swatch = null;
    for (const c of p.colors) {
      const lab = c.lab?.length === 3 ? c.lab : hexToLab(c.hex);
      const dE = Math.hypot(lab[0] - target[0], lab[1] - target[1], lab[2] - target[2]);
      const s = Math.sqrt(c.ratio || 0) * Math.exp(-dE / 18);
      if (s > best) { best = s; swatch = { ...c, deltaE: Number(dE.toFixed(1)) }; }
    }
    return { ...p, colorScore: Number(best.toFixed(4)), matchedColor: swatch, saved: saved.has(String(p._id)) };
  });
  res.json({ success: true, data: scored.filter((p) => p.colorScore > 0.05).sort((a, b) => b.colorScore - a.colorScore).slice(0, req.query.limit) });
}));

module.exports = router;
