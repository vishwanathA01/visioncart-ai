// In-memory brute-force vector index over L2-normalised embeddings.
// Rebuilt lazily after catalogue changes; comfortably handles tens of
// thousands of vectors. Swap for Atlas Vector Search at larger scale.
const { ProductEmbedding, Product } = require("../models");
const { hammingHex } = require("../utils/helpers");

const state = { model: null, dim: 0, count: 0, matrix: new Float32Array(0), productIds: [], phashes: [], version: 0, builtVersion: -1, builtAt: null, building: null };

function invalidate() {
  state.version += 1;
}

async function build(model) {
  const version = state.version;
  const active = await Product.find({ status: "active" }).select("_id").lean();
  const activeIds = new Set(active.map((p) => String(p._id)));
  const docs = await ProductEmbedding.find({ model }).select("product vector phash").lean();
  const rows = docs.filter((d) => activeIds.has(String(d.product)) && d.vector?.length);
  const dim = rows[0]?.vector.length || 0;
  const usable = rows.filter((r) => r.vector.length === dim);
  const matrix = new Float32Array(usable.length * dim);
  usable.forEach((row, i) => matrix.set(row.vector, i * dim));
  Object.assign(state, {
    model, dim, count: usable.length, matrix,
    productIds: usable.map((r) => String(r.product)),
    phashes: usable.map((r) => r.phash),
    builtVersion: version, builtAt: new Date(),
  });
}

// Detect catalogue changes made by other processes (seed script, other API
// instances): a cheap signature check, throttled to once every few seconds.
let lastSignatureCheck = 0;
let signature = null;
async function checkExternalChanges() {
  if (Date.now() - lastSignatureCheck < 5000) return;
  lastSignatureCheck = Date.now();
  const [count, newestEmbedding, newestProduct] = await Promise.all([
    ProductEmbedding.estimatedDocumentCount(),
    ProductEmbedding.findOne().sort({ updatedAt: -1 }).select("updatedAt").lean(),
    Product.findOne().sort({ updatedAt: -1 }).select("updatedAt").lean(),
  ]);
  const next = `${count}|${newestEmbedding?.updatedAt?.getTime() || 0}|${newestProduct?.updatedAt?.getTime() || 0}`;
  if (signature !== null && next !== signature) invalidate();
  signature = next;
}

async function ensure(model) {
  await checkExternalChanges();
  while (state.model !== model || state.builtVersion !== state.version) {
    if (!state.building) state.building = build(model).finally(() => { state.building = null; });
    await state.building;
  }
}

function normalise(vector) {
  const q = Float32Array.from(vector);
  let norm = 0;
  for (let i = 0; i < q.length; i += 1) norm += q[i] * q[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < q.length; i += 1) q[i] /= norm;
  return q;
}

/** Returns per-product best similarity (max over that product's vectors) plus distribution stats. */
async function search(vector, model, { phash, exclude = [] } = {}) {
  await ensure(model);
  if (!state.count || vector.length !== state.dim) return { hits: [], stats: { n: 0, mean: 0, std: 0 } };
  const q = normalise(vector);
  const skip = new Set(exclude.map(String));
  const best = new Map();
  const { dim, matrix } = state;
  for (let i = 0; i < state.count; i += 1) {
    const productId = state.productIds[i];
    if (skip.has(productId)) continue;
    let dot = 0;
    const offset = i * dim;
    for (let j = 0; j < dim; j += 1) dot += matrix[offset + j] * q[j];
    const hamming = phash ? hammingHex(phash, state.phashes[i]) : 64;
    const current = best.get(productId);
    if (!current) best.set(productId, { productId, similarity: dot, hamming });
    else {
      if (dot > current.similarity) current.similarity = dot;
      if (hamming < current.hamming) current.hamming = hamming;
    }
  }
  const hits = [...best.values()].sort((a, b) => b.similarity - a.similarity);
  const n = hits.length;
  const mean = n ? hits.reduce((s, h) => s + h.similarity, 0) / n : 0;
  const std = n ? Math.sqrt(hits.reduce((s, h) => s + (h.similarity - mean) ** 2, 0) / n) : 0;
  return { hits, stats: { n, mean, std } };
}

function stats() {
  return {
    model: state.model, dimensions: state.dim, vectors: state.count,
    products: new Set(state.productIds).size, builtAt: state.builtAt, stale: state.builtVersion !== state.version,
  };
}

module.exports = { search, invalidate, stats, ensure };
