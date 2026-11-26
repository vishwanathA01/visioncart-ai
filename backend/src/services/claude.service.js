// Optional open-world product identification with Claude vision.
// Enabled when ANTHROPIC_API_KEY is set (CLAUDE_VISION=auto) or CLAUDE_VISION=on.
const { Anthropic } = require("@anthropic-ai/sdk");
const env = require("../config/env");
const { SYSTEM_PROMPT, STRICT_SCHEMA, userPrompt, normalise } = require("./visionPrompt");

let client;
const getClient = () => {
  client ??= new Anthropic({ timeout: env.claude.timeoutMs, maxRetries: 2 });
  return client;
};

async function identifyProduct(jpegBuffer, { categories = [] } = {}) {
  const started = Date.now();
  const base = { model: env.claude.model };

  let response;
  try {
    response = await getClient().beta.messages.create({
      model: env.claude.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: env.claude.effort, format: { type: "json_schema", schema: STRICT_SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpegBuffer.toString("base64") } },
            { type: "text", text: userPrompt(categories) },
          ],
        },
      ],
    });
  } catch (error) {
    let message = error.message;
    if (error instanceof Anthropic.AuthenticationError) message = "Invalid Anthropic API key";
    else if (error instanceof Anthropic.RateLimitError) message = "Anthropic rate limit reached";
    else if (error instanceof Anthropic.APIConnectionError) message = "Could not reach the Anthropic API";
    else if (error instanceof Anthropic.APIError) message = `Anthropic API error ${error.status}: ${error.message}`;
    return { ...base, status: "failed", error: message, latencyMs: Date.now() - started };
  }

  const latencyMs = Date.now() - started;
  if (response.stop_reason === "refusal") {
    return { ...base, status: "refused", error: response.stop_details?.explanation || "Request declined", latencyMs };
  }
  const text = response.content.find((block) => block.type === "text")?.text;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ...base, status: "failed", error: `Unparseable response (stop_reason: ${response.stop_reason})`, latencyMs };
  }
  return { ...normalise(data), status: "completed", model: response.model || env.claude.model, latencyMs };
}

module.exports = { identifyProduct };
