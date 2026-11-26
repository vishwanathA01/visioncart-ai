// Vercel serverless entry: the whole Express API runs as one function (see vercel.json).
// The MongoDB connection and index setup happen once per warm instance and are reused.
const mongoose = require("mongoose");
const app = require("../src/app");
const connectDatabase = require("../src/config/database");

let ready = null;
async function init() {
  await connectDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

module.exports = async function handler(req, res) {
  ready ||= init().catch((error) => {
    ready = null;
    throw error;
  });
  try {
    await ready;
  } catch (error) {
    console.error("Database connection failed:", error.message);
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ success: false, message: "The service is starting up or the database is unreachable. Please try again shortly." }));
    return;
  }
  return app(req, res);
};
