const router = require("express").Router();
const { Product, Brand, Category, RecognitionJob } = require("../models");
const { authenticate } = require("../middleware/auth");
const { asyncHandler, savedSet } = require("../utils/helpers");
const vision = require("../services/vision.service");
const ai = require("../services/ai.service");
const { scansByDay, latencyStats, statusCounts } = require("./analytics");

router.get("/overview", authenticate(), asyncHandler(async (req, res) => {
  const mine = { owner: req.user._id };
  const [products, brands, categories, counts, series, latency, recent, trending, aiHealth] = await Promise.all([
    Product.countDocuments({ status: "active" }),
    Brand.countDocuments(),
    Category.countDocuments(),
    statusCounts(mine),
    scansByDay(mine, 14),
    latencyStats(mine),
    RecognitionJob.find(mine).sort({ createdAt: -1 }).limit(6)
      .select("status image.url bestScore createdAt timings.totalMs ai.productName")
      .populate("bestMatch", "name slug brandName").lean(),
    Product.find({ status: "active" }).sort({ "stats.scanMatches": -1, "stats.views": -1 }).limit(6)
      .select("name slug images brandName price currency stats").lean(),
    ai.health(),
  ]);
  res.json({
    success: true,
    data: {
      catalog: { products, brands, categories, saved: req.user.savedProducts?.length || 0 },
      scans: counts,
      series,
      latency,
      recent,
      trending: trending.map((p) => ({ ...p, saved: savedSet(req.user).has(String(p._id)) })),
      system: { ai: aiHealth, vision: vision.status() },
    },
  });
}));

module.exports = router;
