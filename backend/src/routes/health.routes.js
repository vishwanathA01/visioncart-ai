const router = require("express").Router();
const mongoose = require("mongoose");
const ai = require("../services/ai.service");
const vision = require("../services/vision.service");
const recognition = require("../services/recognition.service");
const vectorIndex = require("../services/vectorIndex.service");
const storage = require("../services/storage.service");
const { asyncHandler } = require("../utils/helpers");

const started = Date.now();

router.get("/", asyncHandler(async (_req, res) => {
  const aiHealth = await ai.health();
  const database = mongoose.connection.readyState === 1 ? "connected" : "disconnected";
  const status = database === "connected" && aiHealth.status === "healthy" ? "healthy" : database === "connected" ? "degraded" : "unhealthy";
  res.status(status === "unhealthy" ? 503 : 200).json({
    success: true,
    service: "VisionCart Backend",
    version: "2.0.0",
    status,
    database,
    aiService: aiHealth,
    visionAI: vision.status(),
    queue: recognition.queueStats(),
    index: vectorIndex.stats(),
    storage: storage.provider,
    uptimeSeconds: Math.round((Date.now() - started) / 1000),
    timestamp: new Date().toISOString(),
  });
}));

module.exports = router;
