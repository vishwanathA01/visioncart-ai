// Real-time recognition for the live camera view. Nothing here is persisted:
//   POST /live/frame     fast path (~50 ms): object box, colours, barcode, catalogue matches
//   POST /live/identify  AI path: the vision model names whatever is in view, fused with catalogue matches
const router = require("express").Router();
const { authenticate, userSessionOnly } = require("../middleware/auth");
const { upload, verifyImages } = require("../middleware/upload");
const { liveFrameLimiter, liveAiLimiter, liveAiDailyLimiter } = require("../middleware/rateLimits");
const { asyncHandler } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");
const ai = require("../services/ai.service");
const vision = require("../services/vision.service");
const matching = require("../services/matching.service");
const { categoryNames } = require("../services/recognition.service");

router.use(authenticate(), userSessionOnly);

const { slim } = matching;

router.post("/frame", liveFrameLimiter, upload.single("frame"), verifyImages, asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest("Attach a JPEG frame in the `frame` field");
  const started = Date.now();
  const analysis = await ai.analyze(req.file.buffer, req.file.detected.mime, { barcode: req.query.barcode !== "false", retry: false, timeoutMs: 6000 });
  const results = await matching.rank({ analysis, topK: 3 });
  res.json({
    success: true,
    data: {
      bbox: analysis.object.bbox,
      objectFound: analysis.object.found,
      colors: analysis.colors.slice(0, 4).map(({ hex, name, ratio }) => ({ hex, name, ratio })),
      quality: { score: analysis.quality.score, issues: analysis.quality.issues },
      barcode: analysis.barcode,
      phash: analysis.phash,
      results: slim(results),
      analysisMs: analysis.latencyMs,
      latencyMs: Date.now() - started,
    },
  });
}));

router.post("/identify", liveAiDailyLimiter, liveAiLimiter, upload.single("frame"), verifyImages, asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest("Attach a JPEG frame in the `frame` field");
  const status = vision.status();
  if (!status.enabled) return res.json({ success: true, data: { ai: { status: "disabled" }, results: [], vision: status } });
  const started = Date.now();
  const [analysisRes, aiRes] = await Promise.allSettled([
    ai.analyze(req.file.buffer, req.file.detected.mime, { barcode: false, retry: false, timeoutMs: 6000 }),
    vision.identifyProduct(req.file.buffer, { categories: await categoryNames() }),
  ]);
  const analysis = analysisRes.status === "fulfilled" ? analysisRes.value : null;
  const aiResult = aiRes.status === "fulfilled" ? aiRes.value : { status: "failed", error: aiRes.reason?.message };
  const results = await matching.rank({ analysis, ai: aiResult.status === "completed" ? aiResult : null, topK: 3 });
  res.json({ success: true, data: { ai: aiResult, results: slim(results), phash: analysis?.phash, latencyMs: Date.now() - started } });
}));

module.exports = router;
