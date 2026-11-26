const router = require("express").Router();
const crypto = require("crypto");
const { z } = require("zod");
const { RecognitionJob, Product } = require("../models");
const validate = require("../middleware/validate");
const { authenticate, userSessionOnly } = require("../middleware/auth");
const { upload, verifyImages } = require("../middleware/upload");
const { recognitionLimiter, recognitionDailyLimiter } = require("../middleware/rateLimits");
const { asyncHandler, paginate, pageMeta } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");
const recognition = require("../services/recognition.service");
const storage = require("../services/storage.service");
const { PRODUCT_FIELDS } = require("../services/matching.service");
const { audit } = require("../services/audit.service");

const bool = z.preprocess((v) => (v === "true" ? true : v === "false" ? false : v), z.boolean().optional());
const optionsSchema = z.object({ topK: z.coerce.number().int().min(1).max(20).optional(), useAI: bool });
const TERMINAL = new Set(["completed", "failed"]);

async function loadJob(id, user) {
  if (!/^[a-f0-9]{24}$/i.test(id)) throw ApiError.notFound("Job not found");
  const job = await RecognitionJob.findById(id)
    .populate("results.product", PRODUCT_FIELDS)
    .populate("bestMatch", "name slug images brandName price currency")
    .populate("feedback.product", "name slug")
    .populate("owner", "name email")
    .lean();
  if (!job) throw ApiError.notFound("Job not found");
  if (user.role !== "admin" && String(job.owner?._id) !== String(user._id)) throw ApiError.notFound("Job not found");
  return recognition.failIfStale(job);
}

async function waitForJob(id, timeoutMs) {
  let settle;
  const done = new Promise((resolve) => { settle = resolve; });
  const timer = setTimeout(() => settle(false), timeoutMs);
  const stop = recognition.subscribe(id, (evt) => { if (TERMINAL.has(evt.status)) settle(true); });
  // Subscribe first, then check: avoids missing a completion that already happened.
  const current = await RecognitionJob.findById(id).select("status").lean();
  if (TERMINAL.has(current?.status)) settle(true);
  const finished = await done;
  clearTimeout(timer);
  stop();
  return finished;
}

router.post(
  "/identify",
  authenticate({ apiKeyScope: "recognition:write" }),
  recognitionDailyLimiter,
  recognitionLimiter,
  upload.single("image"),
  verifyImages,
  validate({ body: optionsSchema }),
  asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest("Attach an image in the `image` field");
    const job = await recognition.createJob({
      user: req.user, file: req.file, options: req.body, apiKey: req.apiKey, channel: req.apiKey ? "api" : "web",
    });
    // API clients can ask to block until the job finishes (up to 30 s).
    if (req.query.wait === "true") {
      await waitForJob(job._id, 30000);
      return res.json({ success: true, data: await loadJob(String(job._id), req.user) });
    }
    res.status(202).json({ success: true, data: job });
  }),
);

router.post(
  "/batch",
  authenticate(),
  userSessionOnly,
  recognitionDailyLimiter,
  recognitionLimiter,
  upload.array("images", 10),
  verifyImages,
  validate({ body: optionsSchema }),
  asyncHandler(async (req, res) => {
    if (!req.files?.length) throw ApiError.badRequest("Attach up to 10 images in the `images` field");
    const batchId = crypto.randomUUID();
    const jobs = [];
    for (const file of req.files) {
      jobs.push(await recognition.createJob({ user: req.user, file, options: req.body, channel: "batch", batchId }));
    }
    res.status(202).json({ success: true, data: jobs, batchId });
  }),
);

const historyQuery = z.object({
  status: z.enum(["queued", "processing", "completed", "failed"]).optional(),
  matched: z.enum(["true", "false"]).optional(),
  batchId: z.string().uuid().optional(),
  scope: z.enum(["mine", "all"]).default("mine"),
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
});

router.get("/history", authenticate({ apiKeyScope: "recognition:read" }), validate({ query: historyQuery }), asyncHandler(async (req, res) => {
  const { page, limit, skip } = paginate(req.query, { defaultLimit: 20, maxLimit: 100 });
  const filter = req.query.scope === "all" && req.user.role === "admin" ? {} : { owner: req.user._id };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.batchId) filter.batchId = req.query.batchId;
  if (req.query.matched === "true") filter.bestMatch = { $ne: null };
  if (req.query.matched === "false") filter.bestMatch = null;
  const [items, total] = await Promise.all([
    RecognitionJob.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .select("status stage progress image.url image.filename bestScore channel batchId createdAt completedAt timings.totalMs feedback.verdict analysis.colors ai.productName ai.status error")
      .populate("bestMatch", "name slug images brandName price currency")
      .populate("owner", "name email")
      .lean(),
    RecognitionJob.countDocuments(filter),
  ]);
  res.json({ success: true, data: items, meta: pageMeta(page, limit, total) });
}));

router.get("/jobs/:id", authenticate({ apiKeyScope: "recognition:read" }), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await loadJob(req.params.id, req.user) });
}));

// Server-Sent Events stream of job progress.
router.get("/jobs/:id/events", authenticate({ apiKeyScope: "recognition:read" }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const buffered = [];
  let ready = false;
  let closed = false;
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const unsubscribe = recognition.subscribe(id, (evt) => {
    if (!ready) return buffered.push(evt);
    send(evt);
    if (TERMINAL.has(evt.status)) finish();
  });
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 15000);
  // The job may be processed by another instance (serverless), so also poll the database.
  let lastSent = "";
  const poller = setInterval(async () => {
    if (!ready || closed) return;
    try {
      const doc = await RecognitionJob.findById(id).select("status stage progress error bestScore updatedAt").lean();
      if (!doc) return;
      const current = await recognition.failIfStale(doc);
      const evt = { id, status: current.status, stage: current.stage, progress: current.progress, error: current.error, bestScore: current.bestScore };
      const key = JSON.stringify(evt);
      if (key !== lastSent) { lastSent = key; send(evt); }
      if (TERMINAL.has(current.status)) finish();
    } catch { /* transient — keep streaming */ }
  }, 1000);
  function finish() {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearInterval(poller);
    unsubscribe();
    res.end();
  }
  req.on("close", finish);

  let job;
  try {
    job = await loadJob(id, req.user);
  } catch (error) {
    clearInterval(heartbeat);
    clearInterval(poller);
    unsubscribe();
    throw error;
  }
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  send({ id, status: job.status, stage: job.stage, progress: job.progress, error: job.error });
  ready = true;
  if (TERMINAL.has(job.status)) return finish();
  for (const evt of buffered) {
    send(evt);
    if (TERMINAL.has(evt.status)) return finish();
  }
}));

const feedbackSchema = z.object({
  verdict: z.enum(["correct", "incorrect", "partial"]),
  productId: z.string().regex(/^[a-f0-9]{24}$/i).optional(),
  note: z.string().trim().max(500).optional(),
});

router.post("/jobs/:id/feedback", authenticate(), userSessionOnly, validate({ body: feedbackSchema }), asyncHandler(async (req, res) => {
  const job = await loadJob(req.params.id, req.user);
  if (job.status !== "completed") throw ApiError.badRequest("Feedback can only be left on completed scans");
  const { verdict, productId, note } = req.body;
  const confirmed = productId || (verdict === "correct" ? job.bestMatch?._id || job.results?.[0]?.product?._id : null);
  if (confirmed && !(await Product.exists({ _id: confirmed }))) throw ApiError.badRequest("Unknown product");
  await RecognitionJob.updateOne({ _id: job._id }, { $set: { feedback: { verdict, product: confirmed || undefined, note, at: new Date() } } });
  let learned = false;
  if (confirmed && (verdict === "correct" || productId)) learned = await recognition.learnFromFeedback(job, confirmed);
  audit(req, "recognition.feedback", { resource: "recognition_job", resourceId: job._id, metadata: { verdict, product: confirmed, learned } });
  res.json({
    success: true,
    learned,
    message: learned ? "Thanks! This scan was added to the visual index so similar photos match better next time." : "Thanks for the feedback.",
    data: await loadJob(req.params.id, req.user),
  });
}));

router.post("/jobs/:id/retry", authenticate(), userSessionOnly, asyncHandler(async (req, res) => {
  const job = await loadJob(req.params.id, req.user);
  if (!TERMINAL.has(job.status)) throw ApiError.badRequest("Job is still running");
  await recognition.retryJob(job);
  res.status(202).json({ success: true });
}));

router.delete("/jobs/:id", authenticate(), userSessionOnly, asyncHandler(async (req, res) => {
  const job = await loadJob(req.params.id, req.user);
  if (!TERMINAL.has(job.status)) throw ApiError.badRequest("Wait for the job to finish before deleting it");
  await storage.removeImage(job.image);
  await RecognitionJob.deleteOne({ _id: job._id });
  res.json({ success: true });
}));

module.exports = router;
