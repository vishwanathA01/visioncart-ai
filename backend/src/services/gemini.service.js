// Open-world product identification with Google Gemini (default: gemini-3.5-flash-lite).
// Uses the Interactions API of the official @google/genai SDK with JSON-schema output.
const { GoogleGenAI } = require("@google/genai");
const env = require("../config/env");
const { SYSTEM_PROMPT, SCHEMA, userPrompt, normalise } = require("./visionPrompt");

let client;
const getClient = () => {
  client ??= new GoogleGenAI({ apiKey: env.vision.gemini.apiKey });
  return client;
};

// The Interactions API throws APIError subclasses (BadRequestError, RateLimitError…)
// carrying `status` and Google's structured error body — read those, not the class.
function describeError(error, model) {
  const status = error.status ?? error.statusCode;
  let payload = error.body;
  if (typeof payload === "string") {
    try { payload = JSON.parse(payload); } catch { payload = null; }
  }
  if (Array.isArray(payload)) payload = payload[0];
  const info = payload?.error || error.error || {};
  const reason = info.details?.find((d) => d.reason)?.reason;
  if (reason === "API_KEY_INVALID") return "Invalid Gemini API key — check GEMINI_API_KEY in backend/.env";
  if (status === 401 || status === 403) return "This Gemini API key is not allowed to use the model";
  if (status === 404) return `Gemini model "${model}" was not found — check GEMINI_MODEL`;
  if (status === 429) return "Gemini rate limit or quota reached — try again shortly";
  if (status >= 500) return `Gemini is temporarily unavailable (${status})`;
  if (status) return `Gemini API error ${status}: ${info.message || error.message}`;
  if (error.name === "AbortError" || /timed? ?out/i.test(error.message)) return "Gemini request timed out";
  return `Could not reach Gemini: ${error.message}`;
}

async function identifyProduct(jpegBuffer, { categories = [] } = {}) {
  const { model, thinkingLevel, timeoutMs } = env.vision.gemini;
  const started = Date.now();
  const base = { model };
  let interaction;
  try {
    interaction = await getClient().interactions.create(
      {
        model,
        system_instruction: SYSTEM_PROMPT,
        // The stable (v1) Interactions API takes a list of steps; the user's turn is a user_input step.
        input: [
          {
            type: "user_input",
            content: [
              { type: "image", data: jpegBuffer.toString("base64"), mime_type: "image/jpeg" },
              { type: "text", text: userPrompt(categories) },
            ],
          },
        ],
        response_format: { type: "text", mime_type: "application/json", schema: SCHEMA },
        // Flash-Lite defaults to "minimal" thinking — near-instant, ideal for extraction.
        generation_config: { thinking_level: thinkingLevel },
        // Scans are processed, not kept: don't store the request on Google's side.
        store: false,
      },
      { timeout_ms: timeoutMs },
    );
  } catch (error) {
    const message = describeError(error, model);
    return { ...base, status: "failed", error: message, latencyMs: Date.now() - started };
  }

  const latencyMs = Date.now() - started;
  if (interaction.status && interaction.status !== "completed") {
    return { ...base, status: "failed", error: `Gemini returned status "${interaction.status}"`, latencyMs };
  }
  let data;
  try {
    data = JSON.parse(interaction.output_text || "");
  } catch {
    return { ...base, status: "failed", error: "Gemini returned no parseable result (it may have been safety-filtered)", latencyMs };
  }
  return { ...normalise(data), status: "completed", model: interaction.model || model, latencyMs };
}

module.exports = { identifyProduct };
