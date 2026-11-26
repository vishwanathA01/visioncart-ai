// Shared aggregation helpers for the admin dashboard and the user overview.
const { RecognitionJob } = require("../models");

function dayRange(days) {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));
  return since;
}

async function scansByDay(match, days) {
  const since = dayRange(days);
  const rows = await RecognitionJob.aggregate([
    { $match: { ...match, createdAt: { $gte: since } } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
        matched: { $sum: { $cond: [{ $ifNull: ["$bestMatch", false] }, 1, 0] } },
      },
    },
  ]);
  const byDay = new Map(rows.map((r) => [r._id, r]));
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(since.getTime() + i * 86400000).toISOString().slice(0, 10);
    const r = byDay.get(d) || {};
    return { date: d, total: r.total || 0, completed: r.completed || 0, failed: r.failed || 0, matched: r.matched || 0 };
  });
}

async function latencyStats(match) {
  const jobs = await RecognitionJob.find({ ...match, status: "completed", "timings.totalMs": { $gt: 0 } })
    .sort({ completedAt: -1 }).limit(500).select("timings.totalMs").lean();
  const values = jobs.map((j) => j.timings.totalMs).sort((a, b) => a - b);
  const pct = (p) => (values.length ? values[Math.min(values.length - 1, Math.floor((p / 100) * values.length))] : null);
  return { samples: values.length, avg: values.length ? Math.round(values.reduce((s, v) => s + v, 0) / values.length) : null, p50: pct(50), p95: pct(95) };
}

async function statusCounts(match) {
  const rows = await RecognitionJob.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
        matched: { $sum: { $cond: [{ $ifNull: ["$bestMatch", false] }, 1, 0] } },
        avgScore: { $avg: { $cond: [{ $eq: ["$status", "completed"] }, "$bestScore", null] } },
      },
    },
  ]);
  const r = rows[0] || { total: 0, completed: 0, failed: 0, matched: 0, avgScore: null };
  delete r._id;
  return {
    ...r,
    successRate: r.completed + r.failed ? r.completed / (r.completed + r.failed) : null,
    matchRate: r.completed ? r.matched / r.completed : null,
  };
}

module.exports = { scansByDay, latencyStats, statusCounts };
