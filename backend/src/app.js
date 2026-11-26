const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const env = require("./config/env");
const { globalLimiter } = require("./middleware/rateLimits");
const { notFound, errorHandler } = require("./middleware/error.middleware");

const app = express();
app.disable("x-powered-by");
if (env.isProd) app.set("trust proxy", 1);

// Images are served to the SPA on another origin, so allow cross-origin resource loads.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.frontendUrls, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static(env.uploadDir, { maxAge: "7d", index: false, dotfiles: "deny", fallthrough: false }));
app.use("/api", globalLimiter);

app.get("/", (_req, res) =>
  res.json({
    name: "VisionCart AI API",
    version: "2.0.0",
    health: "/api/v1/health",
    resources: ["/api/v1/auth", "/api/v1/products", "/api/v1/catalog", "/api/v1/recognition", "/api/v1/search", "/api/v1/insights", "/api/v1/keys", "/api/v1/admin"],
    docs: "docs/api-documentation.md",
  }),
);

app.use("/api/v1/health", require("./routes/health.routes"));
app.use("/api/v1/auth", require("./routes/auth.routes"));
app.use("/api/v1/products", require("./routes/products.routes"));
app.use("/api/v1/catalog", require("./routes/catalog.routes"));
app.use("/api/v1/recognition", require("./routes/recognition.routes"));
app.use("/api/v1/search", require("./routes/search.routes"));
app.use("/api/v1/live", require("./routes/live.routes"));
app.use("/api/v1/public", require("./routes/public.routes"));
app.use("/api/v1/insights", require("./routes/insights.routes"));
app.use("/api/v1/keys", require("./routes/keys.routes"));
app.use("/api/v1/admin", require("./routes/admin.routes"));
app.use(notFound);
app.use(errorHandler);

module.exports = app;
