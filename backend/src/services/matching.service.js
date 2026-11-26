// Fuses visual, perceptual-hash, barcode and (optional) Claude text signals
// into a calibrated match score. Raw cosine similarity is never shown as a
// probability: it is calibrated against the catalogue's own distribution.
const { Product } = require("../models");
const vectorIndex = require("./vectorIndex.service");
const { clamp } = require("../utils/helpers");

// Calibrated on the bundled demo catalogue (see ai-service/scripts): genuine
// matches land at cos 0.77-0.99 with z >= 2.8; unrelated items top out near 0.78 / z 2.5.
const VISUAL = { floor: 0.7, ceil: 0.95, zFloor: 2.0, zSpan: 1.5, marginSpan: 0.12, minCatalog: 8 };
const WEIGHTS = { visual: 0.95, duplicate: 0.97, text: 0.9, barcode: 0.995 };
const THRESHOLDS = { high: 0.75, medium: 0.45, keep: 0.12 };
const PRODUCT_FIELDS = "name slug images brandName categoryName price currency compareAtPrice barcode sku modelNumber tags colors stats status";

const STOP = new Set(["the", "and", "for", "with", "a", "an", "of", "in", "on", "by", "to", "ml", "pro"]);
const tokens = (value) =>
  new Set(String(value || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t)));

function confidenceLabel(score) {
  if (score >= THRESHOLDS.high) return "high";
  if (score >= THRESHOLDS.medium) return "medium";
  return "low";
}

function calibrateVisual(similarity, z, margin, n) {
  const absolute = clamp((similarity - VISUAL.floor) / (VISUAL.ceil - VISUAL.floor));
  if (n < VISUAL.minCatalog) return absolute;
  const zScore = clamp((z - VISUAL.zFloor) / VISUAL.zSpan);
  const marginScore = clamp(margin / VISUAL.marginSpan);
  return 0.4 * absolute + 0.35 * zScore + 0.25 * marginScore;
}

function textSignal(ai, product) {
  if (!ai) return { score: 0, reasons: [] };
  const reasons = [];
  let score = 0;
  const brand = String(ai.brand || "").toLowerCase().trim();
  const productBrand = String(product.brandName || "").toLowerCase().trim();
  if (brand && productBrand && (brand === productBrand || brand.includes(productBrand) || productBrand.includes(brand))) {
    score += 0.45;
    reasons.push(`Brand “${product.brandName}” recognised`);
  }
  const seen = new Set([...tokens(ai.productName), ...[...(ai.keywords || []), ...(ai.visibleText || [])].flatMap((k) => [...tokens(k)])]);
  const nameTokens = [...tokens(product.name)].filter((t) => !tokens(product.brandName).has(t));
  const overlap = nameTokens.filter((t) => seen.has(t));
  if (nameTokens.length && overlap.length) {
    score += 0.35 * (overlap.length / nameTokens.length);
    reasons.push(`Name terms matched: ${overlap.slice(0, 4).join(", ")}`);
  }
  const category = tokens(ai.category);
  if ([...tokens(product.categoryName)].some((t) => category.has(t))) score += 0.1;
  const visible = [ai.modelNumber, ...(ai.visibleText || [])].join(" ").toLowerCase();
  for (const id of [product.modelNumber, product.sku]) {
    if (id && id.length >= 4 && visible.includes(id.toLowerCase())) {
      score += 0.3;
      reasons.push(`Model/SKU ${id} read from the image`);
      break;
    }
  }
  return { score: clamp(score), reasons };
}

async function textCandidates(ai) {
  const terms = [ai.brand, ai.productName, ai.modelNumber, ...(ai.keywords || []).slice(0, 8)].filter(Boolean).join(" ").slice(0, 300);
  if (!terms.trim()) return [];
  return Product.find({ $text: { $search: terms }, status: "active" }, { score: { $meta: "textScore" } })
    .sort({ score: { $meta: "textScore" } })
    .limit(25)
    .select("_id")
    .lean();
}

/**
 * @param {{analysis?: object, ai?: object, topK?: number, exclude?: string[]}} input
 */
async function rank({ analysis, ai, topK = 5, exclude = [] }) {
  const candidates = new Map();
  const get = (id) => {
    const key = String(id);
    if (!candidates.has(key)) candidates.set(key, { productId: key, visual: 0, similarity: 0, duplicate: 0, barcode: 0, text: 0, reasons: [] });
    return candidates.get(key);
  };

  if (analysis?.embedding?.length) {
    const { hits, stats } = await vectorIndex.search(analysis.embedding, analysis.model, { phash: analysis.phash, exclude });
    hits.slice(0, 40).forEach((hit, i) => {
      const competitor = i === 0 ? hits[1]?.similarity ?? stats.mean : hits[0].similarity;
      const z = stats.std > 1e-6 ? (hit.similarity - stats.mean) / stats.std : 0;
      const c = get(hit.productId);
      c.similarity = hit.similarity;
      c.visual = calibrateVisual(hit.similarity, z, hit.similarity - competitor, stats.n);
      if (hit.hamming <= 8 && hit.similarity >= 0.9) c.duplicate = clamp(1 - hit.hamming / 10);
    });
  }

  const code = analysis?.barcode?.code;
  if (code) {
    const ids = [...new Set([code, analysis.barcode.gtin].filter(Boolean))];
    const matches = await Product.find({ barcode: { $in: ids }, status: "active" }).select("_id").lean();
    matches.forEach((p) => { get(p._id).barcode = 1; });
  }

  if (ai?.isProduct) (await textCandidates(ai)).forEach((p) => get(p._id));

  const ids = [...candidates.keys()].filter((id) => !exclude.map(String).includes(id));
  if (!ids.length) return [];
  const products = await Product.find({ _id: { $in: ids }, status: "active" }).select(PRODUCT_FIELDS).lean();

  const results = products.map((product) => {
    const c = candidates.get(String(product._id));
    const text = textSignal(ai, product);
    c.text = text.score;
    const reasons = [];
    if (c.barcode) reasons.push(`Barcode ${code} matched exactly`);
    if (c.duplicate) reasons.push("Near-identical to a catalogue photo");
    if (c.similarity) reasons.push(`Visual similarity ${(c.similarity * 100).toFixed(0)}% (calibrated ${(c.visual * 100).toFixed(0)}%)`);
    reasons.push(...text.reasons);
    const miss = (w, s) => 1 - w * s;
    const score = 1 - miss(WEIGHTS.visual, c.visual) * miss(WEIGHTS.duplicate, c.duplicate) * miss(WEIGHTS.text, c.text) * miss(WEIGHTS.barcode, c.barcode);
    return {
      product,
      score: Number(score.toFixed(4)),
      confidence: confidenceLabel(score),
      signals: {
        visual: Number(c.visual.toFixed(4)),
        similarity: Number(c.similarity.toFixed(4)),
        duplicate: Number(c.duplicate.toFixed(4)),
        barcode: c.barcode,
        text: Number(c.text.toFixed(4)),
      },
      reasons,
    };
  });

  return results
    .filter((r) => r.score >= THRESHOLDS.keep)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Compact result shape for real-time and public endpoints. */
const slim = (results) =>
  results.map((r) => ({
    product: {
      _id: r.product._id, name: r.product.name, slug: r.product.slug, brandName: r.product.brandName,
      categoryName: r.product.categoryName, price: r.product.price, currency: r.product.currency, image: r.product.images?.[0]?.url,
    },
    score: r.score,
    confidence: r.confidence,
    signals: { visual: r.signals.visual, similarity: r.signals.similarity, barcode: r.signals.barcode, text: r.signals.text },
  }));

module.exports = { rank, slim, confidenceLabel, THRESHOLDS, PRODUCT_FIELDS };
