const path = require("path");
const env = require("../config/env");
const { Product, ProductEmbedding, Brand, Category } = require("../models");
const ai = require("./ai.service");
const storage = require("./storage.service");
const vectorIndex = require("./vectorIndex.service");
const { slugify, escapeRegex } = require("../utils/helpers");

async function ensureBrand(name) {
  if (!name) return null;
  const slug = slugify(name);
  return Brand.findOneAndUpdate({ slug }, { $setOnInsert: { name: name.trim(), slug } }, { upsert: true, new: true });
}

async function ensureCategory(name) {
  if (!name) return null;
  const slug = slugify(name);
  return Category.findOneAndUpdate({ slug }, { $setOnInsert: { name: name.trim(), slug } }, { upsert: true, new: true });
}

async function uniqueSlug(name, excludeId) {
  const base = slugify(name) || "product";
  let slug = base;
  for (let i = 2; await Product.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }); i += 1) slug = `${base}-${i}`;
  return slug;
}

/** Stores uploaded files and returns image descriptors + buffers for embedding. */
async function storeImages(files) {
  const stored = [];
  for (const file of files) {
    const saved = await storage.saveImage(file.buffer, { folder: "products", ext: file.detected?.ext || "jpg" });
    stored.push({ image: { url: saved.url, publicId: saved.publicId, provider: saved.provider }, buffer: file.buffer, mimetype: file.detected?.mime || file.mimetype });
  }
  return stored;
}

/**
 * Embeds images for a product, replaces its catalogue vectors and returns
 * near-duplicate warnings against other products.
 */
async function embedProduct(product, items) {
  const warnings = [];
  if (!items.length) return { warnings };
  try {
    const analyses = [];
    for (const item of items) analyses.push({ item, result: await ai.analyze(item.buffer, item.mimetype, { barcode: false }) });
    await ProductEmbedding.deleteMany({ product: product._id, source: "catalog" });
    await ProductEmbedding.insertMany(analyses.map(({ item, result }) => ({
      product: product._id, model: result.model, vector: result.embedding, phash: result.phash, imageUrl: item.image.url, source: "catalog",
    })));
    const first = analyses[0].result;
    product.colors = first.colors.map(({ hex, name, ratio, lab }) => ({ hex, name, ratio, lab }));
    product.embeddingStatus = "ready";
    analyses.forEach(({ result }, i) => {
      if (product.images[i]) { product.images[i].width = result.image.width; product.images[i].height = result.image.height; }
    });
    await product.save();
    vectorIndex.invalidate();

    const { hits } = await vectorIndex.search(first.embedding, first.model, { phash: first.phash, exclude: [product._id] });
    const dupes = hits.filter((h) => h.similarity >= 0.97 || (h.hamming <= 4 && h.similarity >= 0.9)).slice(0, 3);
    if (dupes.length) {
      const others = await Product.find({ _id: { $in: dupes.map((d) => d.productId) } }).select("name slug").lean();
      others.forEach((o) => warnings.push({ type: "possible_duplicate", product: o, message: `Looks very similar to “${o.name}”` }));
    }
  } catch (error) {
    product.embeddingStatus = "failed";
    await product.save();
    warnings.push({ type: "embedding_failed", message: `Visual index not updated: ${error.message}` });
  }
  return { warnings };
}

async function reindexProduct(product) {
  const items = [];
  for (const image of product.images) {
    let buffer = image.provider === "local" ? await storage.readLocal(path.join(env.uploadDir, image.publicId)) : null;
    if (!buffer && image.provider === "cloudinary" && /^https:\/\/res\.cloudinary\.com\//.test(image.url)) {
      const res = await fetch(image.url, { signal: AbortSignal.timeout(15000) });
      if (res.ok) buffer = Buffer.from(await res.arrayBuffer());
    }
    if (buffer) items.push({ image, buffer, mimetype: "application/octet-stream" });
  }
  if (!items.length) {
    product.embeddingStatus = "failed";
    await product.save();
    return { warnings: [{ type: "embedding_failed", message: "No readable images" }] };
  }
  return embedProduct(product, items);
}

function buildFilter(q) {
  const filter = { status: q.status || "active" };
  if (q.category) filter.categoryName = new RegExp(`^${escapeRegex(q.category)}$`, "i");
  if (q.brand) filter.brandName = new RegExp(`^${escapeRegex(q.brand)}$`, "i");
  if (q.minPrice != null || q.maxPrice != null) {
    filter.price = {};
    if (q.minPrice != null) filter.price.$gte = q.minPrice;
    if (q.maxPrice != null) filter.price.$lte = q.maxPrice;
  }
  if (q.tags?.length) filter.tags = { $all: q.tags };
  if (q.color) filter["colors.name"] = new RegExp(`^${escapeRegex(q.color)}$`, "i");
  return filter;
}

module.exports = { ensureBrand, ensureCategory, uniqueSlug, storeImages, embedProduct, reindexProduct, buildFilter };
