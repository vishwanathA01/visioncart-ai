const { Schema, model } = require("mongoose");
const { JOB_STATUSES } = require("./constants");

const resultSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: "Product" },
    rank: Number,
    score: Number,
    confidence: { type: String, enum: ["high", "medium", "low"] },
    signals: { visual: Number, similarity: Number, duplicate: Number, barcode: Number, text: Number },
    reasons: [String],
  },
  { _id: false },
);

const jobSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    apiKey: { type: Schema.Types.ObjectId, ref: "ApiKey" },
    channel: { type: String, enum: ["web", "api", "batch"], default: "web" },
    batchId: { type: String, index: true },
    status: { type: String, enum: JOB_STATUSES, default: "queued", index: true },
    stage: { type: String, default: "queued" },
    progress: { type: Number, default: 0 },
    image: {
      url: String,
      publicId: String,
      provider: String,
      filename: String,
      mimetype: String,
      size: Number,
      width: Number,
      height: Number,
      localPath: { type: String, select: false },
    },
    options: { topK: { type: Number, default: 5 }, useAI: { type: Boolean, default: true } },
    analysis: {
      model: String,
      bbox: [Number],
      objectFound: Boolean,
      colors: [{ _id: false, hex: String, name: String, ratio: Number, lab: [Number] }],
      quality: { score: Number, sharpness: Number, brightness: Number, contrast: Number, resolution: Number, issues: [String] },
      phash: String,
      embedding: { type: [Number], select: false },
      barcode: { symbology: String, code: String, gtin: String, votes: Number },
      latencyMs: Number,
    },
    ai: {
      status: { type: String, enum: ["disabled", "skipped", "completed", "failed", "refused"], default: "skipped" },
      model: String,
      isProduct: Boolean,
      productName: String,
      brand: String,
      category: String,
      modelNumber: String,
      description: String,
      attributes: [{ _id: false, name: String, value: String }],
      visibleText: [String],
      keywords: [String],
      estimatedPriceRange: String,
      confidence: String,
      latencyMs: Number,
      error: String,
    },
    results: [resultSchema],
    bestMatch: { type: Schema.Types.ObjectId, ref: "Product", index: true },
    bestScore: Number,
    timings: { analyzeMs: Number, aiMs: Number, matchMs: Number, totalMs: Number },
    attempts: { type: Number, default: 0 },
    error: String,
    feedback: {
      verdict: { type: String, enum: ["correct", "incorrect", "partial"] },
      product: { type: Schema.Types.ObjectId, ref: "Product" },
      note: String,
      at: Date,
    },
    startedAt: Date,
    completedAt: Date,
  },
  { timestamps: true, toJSON: { virtuals: true, transform(_d, ret) { delete ret.__v; if (ret.image) delete ret.image.localPath; return ret; } } },
);

jobSchema.index({ owner: 1, createdAt: -1 });
jobSchema.index({ createdAt: -1 });

module.exports = model("RecognitionJob", jobSchema);
