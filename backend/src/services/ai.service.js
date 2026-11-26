const env = require("../config/env");
const ApiError = require("../utils/ApiError");
const { sleep } = require("../utils/helpers");

function headers(contentType) {
  const h = { "X-Service-Secret": env.ai.secret };
  if (contentType) h["Content-Type"] = contentType;
  return h;
}

async function call(path, { method = "GET", body, contentType, timeoutMs = env.ai.timeoutMs, raw = false } = {}) {
  let res;
  try {
    res = await fetch(`${env.ai.url}${path}`, { method, body, headers: headers(contentType), signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const err = new ApiError(503, `AI service unreachable (${error.name === "TimeoutError" ? "timeout" : error.cause?.code || error.message})`);
    err.retryable = true;
    throw err;
  }
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    const err = new ApiError(res.status === 422 ? 422 : 502, payload.detail || `AI service error (${res.status})`);
    err.retryable = res.status >= 500;
    throw err;
  }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
}

async function withRetry(fn, attempts = env.recognition.maxAttempts) {
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (!error.retryable || i === attempts - 1) break;
      await sleep(400 * 3 ** i);
    }
  }
  throw lastError;
}

const analyze = (buffer, mimetype, { barcode = true, retry = true, timeoutMs } = {}) => {
  const run = () => call(`/api/v1/analyze?barcode=${barcode}`, { method: "POST", body: buffer, contentType: mimetype || "application/octet-stream", timeoutMs });
  return retry ? withRetry(run) : run();
};

const resize = (buffer, maxSide = 1568) =>
  withRetry(() => call(`/api/v1/resize?max_side=${maxSide}`, { method: "POST", body: buffer, contentType: "application/octet-stream", raw: true }));

async function health() {
  const started = Date.now();
  try {
    const data = await call("/health", { timeoutMs: 2500 });
    return { status: "healthy", latencyMs: Date.now() - started, model: data.model, version: data.version, requests: data.requests, avgLatencyMs: data.avgLatencyMs };
  } catch (error) {
    return { status: "offline", latencyMs: Date.now() - started, error: error.message };
  }
}

const models = () => call("/api/v1/models", { timeoutMs: 4000 });

module.exports = { analyze, resize, health, models, withRetry };
