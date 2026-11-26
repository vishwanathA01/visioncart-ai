export function money(value, currency = "USD") {
  if (value == null || Number.isNaN(Number(value))) return "—";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: value % 1 ? 2 : 0 }).format(value);
  } catch {
    return `${currency} ${Number(value).toFixed(2)}`;
  }
}

export const compact = (n) => (n == null ? "—" : new Intl.NumberFormat(undefined, { notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n));
export const pct = (v, digits = 0) => (v == null ? "—" : `${(v * 100).toFixed(digits)}%`);
export const ms = (v) => (v == null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`);

export function timeAgo(date) {
  if (!date) return "—";
  const s = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (s < 45) return "just now";
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, secs] of units) if (s >= secs) return rtf.format(-Math.floor(s / secs), unit);
  return rtf.format(-s, "second");
}

export const dateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
export const shortDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
export const initials = (name = "") => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "VC";

export const confidenceTone = (c) => ({ high: "good", medium: "warn", low: "bad" }[c] || "neutral");
export const statusTone = (s) => ({ completed: "good", processing: "info", queued: "neutral", failed: "bad" }[s] || "neutral");

export function describeUA(ua = "") {
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /curl/i.test(ua) ? "curl" : "Browser";
  const os = /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** Human-readable model name: gemini-3.5-flash-lite → "Gemini 3.5 Flash-Lite", claude-opus-5-5 → "Claude Opus 5.5". */
export function modelLabel(id) {
  if (!id) return "AI vision";
  if (id.startsWith("gemini-")) {
    const words = id.slice(7).split("-").map((w) => (/^\d/.test(w) ? w : `${w[0].toUpperCase()}${w.slice(1)}`));
    return `Gemini ${words.join(" ").replace("Flash Lite", "Flash-Lite")}`;
  }
  if (id.startsWith("claude-")) {
    const [, family, ...version] = id.split("-");
    return `Claude ${family[0].toUpperCase()}${family.slice(1)} ${version.join(".")}`;
  }
  return id;
}
