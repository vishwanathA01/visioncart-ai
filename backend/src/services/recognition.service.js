// Asynchronous recognition pipeline: an in-process job queue with bounded
// concurrency, retries for transient AI failures, persisted job state and
// live progress events (consumed by the SSE endpoint).
const EventEmitter = require("events");
const env = require("../config/env");
const { RecognitionJob, Product, ProductEmbedding, User, Category } = require("../models");
const ai = require("./ai.service");
const vision = require("./vision.service");
const storage = require("./storage.service");
const matching = require("./matching.service");
const vectorIndex = require("./vectorIndex.service");
const { waitUntil } = require("@vercel/functions");

const STALE_MS = 2 * 60 * 1000;

const bus = new EventEmitter();
bus.setMaxListeners(0);
const pending = new Map();
const queue = [];
let active = 0;
let processed = 0;
let failed = 0;

const channel = (id) => `job:${id}`;

function publish(id, payload) {
  bus.emit(channel(id), { id: String(id), ...payload });
}

async function progress(id, fields) {
  await RecognitionJob.updateOne({ _id: id }, { $set: fields });
  publish(id, fields);
}

let categoryCache = { at: 0, names: [] };
async function categoryNames() {
  if (Date.now() - categoryCache.at > 60000) {
    categoryCache = { at: Date.now(), names: (await Category.find().select("name").lean()).map((c) => c.name) };
  }
  return categoryCache.names;
}

async function runVisionAI(payload) {
  let jpeg;
  try {
    jpeg = await ai.resize(payload.buffer);
  } catch {
    jpeg = payload.mimetype === "image/jpeg" && payload.buffer.length < 4.5e6 ? payload.buffer : null;
  }
  if (!jpeg) return { status: "failed", error: "Could not prepare the image for AI vision" };
  return vision.identifyProduct(jpeg, { categories: await categoryNames() });
}

async function fail(id, message) {
  failed += 1;
  await RecognitionJob.updateOne({ _id: id }, { $set: { status: "failed", stage: "failed", error: message, completedAt: new Date() } });
  publish(id, { status: "failed", stage: "failed", error: message });
  pending.delete(String(id));
}

async function processJob(id) {
  const job = await RecognitionJob.findById(id).select("+image.localPath");
  if (!job || job.status === "completed") return;
  let payload = pending.get(String(id));
  if (!payload) {
    const buffer = await storage.readLocal(job.image.localPath);
    if (buffer) payload = { buffer, mimetype: job.image.mimetype };
  }
  if (!payload) return fail(id, "The source image is no longer available");

  const started = Date.now();
  const timings = {};
  const useAI = vision.status().enabled && job.options?.useAI !== false;
  await progress(id, { status: "processing", stage: "analyzing", progress: 12, startedAt: new Date(), attempts: (job.attempts || 0) + 1, error: null });

  try {
    const analysisP = ai.analyze(payload.buffer, payload.mimetype).then(async (r) => {
      timings.analyzeMs = Date.now() - started;
      // Awaited so progress events always arrive in order.
      await progress(id, { stage: useAI ? "identifying" : "matching", progress: useAI ? 48 : 70 }).catch(() => {});
      return r;
    });
    const aiP = useAI
      ? runVisionAI(payload).then((r) => { timings.aiMs = r.latencyMs; return r; })
      : Promise.resolve({ status: vision.status().enabled ? "skipped" : "disabled" });

    const [analysisRes, aiRes] = await Promise.allSettled([analysisP, aiP]);
    const analysis = analysisRes.status === "fulfilled" ? analysisRes.value : null;
    const aiResult = aiRes.status === "fulfilled" ? aiRes.value : { status: "failed", error: aiRes.reason?.message };
    if (!analysis && aiResult.status !== "completed") throw analysisRes.reason;

    await progress(id, { stage: "matching", progress: 86 });
    const matchStarted = Date.now();
    const results = await matching.rank({ analysis, ai: aiResult.status === "completed" ? aiResult : null, topK: job.options?.topK || 5 });
    timings.matchMs = Date.now() - matchStarted;
    timings.totalMs = Date.now() - started;

    const best = results[0];
    const bestMatch = best && best.score >= matching.THRESHOLDS.medium ? best.product._id : null;
    const update = {
      status: "completed",
      stage: "completed",
      progress: 100,
      ai: aiResult,
      results: results.map((r) => ({ product: r.product._id, rank: r.rank, score: r.score, confidence: r.confidence, signals: r.signals, reasons: r.reasons })),
      bestMatch,
      bestScore: best?.score || 0,
      timings,
      completedAt: new Date(),
    };
    if (analysis) {
      update.analysis = {
        model: analysis.model, bbox: analysis.object.bbox, objectFound: analysis.object.found, colors: analysis.colors,
        quality: analysis.quality, phash: analysis.phash, embedding: analysis.embedding, barcode: analysis.barcode || undefined, latencyMs: analysis.latencyMs,
      };
      update["image.width"] = analysis.image.width;
      update["image.height"] = analysis.image.height;
    }
    await RecognitionJob.updateOne({ _id: id }, { $set: update });
    if (bestMatch) await Product.updateOne({ _id: bestMatch }, { $inc: { "stats.scanMatches": 1 } }, { timestamps: false });
    processed += 1;
    publish(id, { status: "completed", stage: "completed", progress: 100, bestScore: update.bestScore });
    pending.delete(String(id));
  } catch (error) {
    await fail(id, error.message || "Recognition failed");
  }
}

function pump() {
  while (active < env.recognition.concurrency && queue.length) {
    const id = queue.shift();
    active += 1;
    const run = processJob(id)
      .catch((error) => console.error(`job ${id} crashed`, error))
      .finally(() => { active -= 1; pump(); });
    // Serverless: the response is sent before the job finishes, so ask Vercel to keep the instance alive.
    if (env.serverless) waitUntil(run);
  }
}

function enqueue(id) {
  queue.push(String(id));
  pump();
}

async function createJob({ user, file, options = {}, apiKey, channel: source = "web", batchId }) {
  const stored = await storage.saveImage(file.buffer, { folder: "scans", ext: file.detected.ext });
  const job = await RecognitionJob.create({
    owner: user._id,
    apiKey: apiKey?._id,
    channel: source,
    batchId,
    image: {
      url: stored.url, publicId: stored.publicId, provider: stored.provider, localPath: stored.localPath,
      filename: file.originalname?.slice(0, 200), mimetype: file.detected.mime, size: file.size,
    },
    options: { topK: options.topK || user.preferences?.defaultTopK || 5, useAI: options.useAI ?? user.preferences?.aiAssist ?? true },
    progress: 3,
  });
  pending.set(String(job._id), { buffer: file.buffer, mimetype: file.detected.mime });
  await User.updateOne({ _id: user._id }, { $inc: { "stats.scans": 1 } });
  enqueue(job._id);
  return job;
}

async function retryJob(job) {
  await RecognitionJob.updateOne({ _id: job._id }, { $set: { status: "queued", stage: "queued", progress: 3, error: null, results: [] } });
  publish(job._id, { status: "queued", stage: "queued", progress: 3 });
  enqueue(job._id);
}

/** Confirmed matches teach the index: the scan becomes an extra vector for that product. */
async function learnFromFeedback(job, productId) {
  const withVector = await RecognitionJob.findById(job._id).select("+analysis.embedding analysis.model analysis.phash image.url").lean();
  if (!withVector?.analysis?.embedding?.length) return false;
  await ProductEmbedding.findOneAndUpdate(
    { job: job._id, source: "feedback" },
    { product: productId, model: withVector.analysis.model, vector: withVector.analysis.embedding, phash: withVector.analysis.phash, imageUrl: withVector.image.url, source: "feedback", job: job._id },
    { upsert: true },
  );
  vectorIndex.invalidate();
  return true;
}

async function resumePending() {
  const stuck = await RecognitionJob.find({ status: { $in: ["queued", "processing"] } }).select("_id").lean();
  if (stuck.length) {
    await RecognitionJob.updateMany({ _id: { $in: stuck.map((j) => j._id) } }, { $set: { status: "queued", stage: "queued" } });
    stuck.forEach((j) => enqueue(j._id));
    console.log(`Re-queued ${stuck.length} unfinished recognition job(s)`);
  }
}

/** A job stuck in queued/processing (e.g. its function was stopped) is marked failed so clients don't wait forever. */
async function failIfStale(job) {
  if (!["queued", "processing"].includes(job.status)) return job;
  if (Date.now() - new Date(job.updatedAt || job.createdAt).getTime() < STALE_MS) return job;
  const message = "Processing was interrupted — please re-run this scan";
  await RecognitionJob.updateOne({ _id: job._id, status: job.status }, { $set: { status: "failed", stage: "failed", error: message } });
  return { ...job, status: "failed", stage: "failed", error: message };
}

function subscribe(id, listener) {
  bus.on(channel(id), listener);
  return () => bus.off(channel(id), listener);
}

const queueStats = () => ({ waiting: queue.length, active, concurrency: env.recognition.concurrency, processed, failed });

module.exports = { createJob, retryJob, learnFromFeedback, resumePending, subscribe, queueStats, categoryNames, failIfStale };
