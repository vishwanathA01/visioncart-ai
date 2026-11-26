const mongoose = require("mongoose");
const env = require("./config/env");
const app = require("./app");
const connectDatabase = require("./config/database");
const recognition = require("./services/recognition.service");
const vision = require("./services/vision.service");

async function start() {
  await connectDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  const server = app.listen(env.port, "0.0.0.0", () => {
    const ai = vision.status();
    console.log(`VisionCart API listening on http://localhost:${env.port}`);
    console.log(`  Vision engine: ${env.ai.url}  |  AI vision: ${ai.enabled ? `${ai.providerLabel} (${ai.model})` : ai.keyVariable ? `off — set ${ai.keyVariable} to enable ${ai.providerLabel} (${ai.configuredModel})` : "off"}`);
  });
  await recognition.resumePending();

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error) => {
  console.error("Startup failed:", error.message);
  process.exit(1);
});
