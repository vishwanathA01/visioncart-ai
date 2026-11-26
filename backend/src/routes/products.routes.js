const router = require("express").Router();
const { z } = require("zod");
const { Product, ProductEmbedding, User } = require("../models");
const { PRODUCT_STATUSES } = require("../models/constants");
const validate = require("../middleware/validate");
const { authenticate, requireRole, userSessionOnly } = require("../middleware/auth");
const { upload, verifyImages } = require("../middleware/upload");
const { asyncHandler, paginate, pageMeta, escapeRegex, savedSet } = require("../utils/helpers");
const ApiError = require("../utils/ApiError");
const productService = require("../services/product.service");
const matching = require("../services/matching.service");
const vectorIndex = require("../services/vectorIndex.service");
const storage = require("../services/storage.service");
const { audit } = require("../services/audit.service");

const csvList = z.union([z.array(z.string()), z.string()]).optional()
  .transform((v) => (v == null ? undefined : (Array.isArray(v) ? v : v.split(",")).map((s) => s.trim().toLowerCase()).filter(Boolean)));
const optionalNumber = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().min(0).max(1e7).optional());

const listQuery = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  brand: z.string().trim().max(80).optional(),
  color: z.string().trim().max(40).optional(),
  tags: csvList,
  minPrice: optionalNumber,
  maxPrice: optionalNumber,
  status: z.enum(PRODUCT_STATUSES).optional(),
  sort: z.enum(["relevance", "newest", "price_asc", "price_desc", "popular", "name"]).default("relevance"),
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
});

const attributesField = z.preprocess((v) => {
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch { return v; }
}, z.array(z.object({ name: z.string().trim().min(1).max(60), value: z.string().trim().max(200) })).max(30).optional());

const productBody = z.object({
  name: z.string().trim().min(2, "Name is too short").max(160),
  description: z.string().trim().max(4000).optional(),
  brand: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
  price: optionalNumber,
  compareAtPrice: optionalNumber,
  currency: z.string().trim().length(3).optional(),
  sku: z.string().trim().max(60).optional(),
  barcode: z.string().trim().regex(/^(\d{8}|\d{12,14})?$/, "Barcode must be 8, 12, 13 or 14 digits").optional(),
  modelNumber: z.string().trim().max(60).optional(),
  tags: csvList,
  attributes: attributesField,
  status: z.enum(PRODUCT_STATUSES).optional(),
  removeImages: csvList,
});

const sortMap = {
  newest: { createdAt: -1 },
  price_asc: { price: 1 },
  price_desc: { price: -1 },
  popular: { "stats.scanMatches": -1, "stats.views": -1 },
  name: { name: 1 },
};

const ownerId = (product) => String(product.createdBy?._id ?? product.createdBy);
const canManage = (user, product) => user.role === "admin" || (user.role === "business" && ownerId(product) === String(user._id));

async function findProduct(idOrSlug) {
  const query = /^[a-f0-9]{24}$/i.test(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug };
  return Product.findOne(query);
}

router.use(authenticate({ apiKeyScope: "products:read" }));

router.get("/", validate({ query: listQuery }), asyncHandler(async (req, res) => {
  const q = req.query;
  if (q.status && q.status !== "active" && !["admin", "business"].includes(req.user.role)) throw ApiError.forbidden();
  const { page, limit, skip } = paginate(q, { defaultLimit: 24, maxLimit: 60 });
  const base = productService.buildFilter({ status: q.status, minPrice: q.minPrice, maxPrice: q.maxPrice, tags: q.tags });
  const narrowed = productService.buildFilter(q);

  let useText = false;
  if (q.q) {
    const textCount = await Product.countDocuments({ ...narrowed, $text: { $search: q.q } });
    if (textCount > 0) {
      useText = true;
      narrowed.$text = { $search: q.q };
      base.$text = { $search: q.q };
    } else {
      const rx = new RegExp(escapeRegex(q.q), "i");
      const or = [{ name: rx }, { brandName: rx }, { categoryName: rx }, { tags: rx }, { sku: rx }, { modelNumber: rx }, { barcode: q.q }];
      narrowed.$or = or;
      base.$or = or;
    }
  }

  const sort = q.sort === "relevance" ? (useText ? { score: { $meta: "textScore" } } : { "stats.scanMatches": -1, createdAt: -1 }) : sortMap[q.sort];
  const projection = useText ? { score: { $meta: "textScore" } } : {};
  const [items, total, facets] = await Promise.all([
    Product.find(narrowed, projection).sort(sort).skip(skip).limit(limit).select("-description -attributes").lean(),
    Product.countDocuments(narrowed),
    Product.aggregate([
      { $match: base },
      {
        $facet: {
          categories: [{ $group: { _id: "$categoryName", count: { $sum: 1 } } }, { $sort: { count: -1 } }],
          brands: [{ $group: { _id: "$brandName", count: { $sum: 1 } } }, { $sort: { count: -1 } }],
          colors: [{ $unwind: "$colors" }, { $match: { "colors.ratio": { $gte: 0.15 } } }, { $group: { _id: "$colors.name", hex: { $first: "$colors.hex" }, count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 14 }],
          price: [{ $group: { _id: null, min: { $min: "$price" }, max: { $max: "$price" } } }],
        },
      },
    ]),
  ]);
  const saved = savedSet(req.user);
  const f = facets[0];
  res.json({
    success: true,
    data: items.map((p) => ({ ...p, saved: saved.has(String(p._id)) })),
    meta: pageMeta(page, limit, total),
    facets: {
      categories: f.categories.filter((c) => c._id).map((c) => ({ name: c._id, count: c.count })),
      brands: f.brands.filter((b) => b._id).map((b) => ({ name: b._id, count: b.count })),
      colors: f.colors.map((c) => ({ name: c._id, hex: c.hex, count: c.count })),
      price: f.price[0] ? { min: f.price[0].min, max: f.price[0].max } : { min: 0, max: 0 },
    },
  });
}));

router.get("/saved", asyncHandler(async (req, res) => {
  const products = await Product.find({ _id: { $in: req.user.savedProducts || [] } }).select("-description -attributes").lean();
  res.json({ success: true, data: products.map((p) => ({ ...p, saved: true })) });
}));

router.get("/export.csv", userSessionOnly, requireRole("admin", "business"), asyncHandler(async (req, res) => {
  const filter = req.user.role === "admin" ? {} : { createdBy: req.user._id };
  const products = await Product.find(filter).sort({ createdAt: -1 }).lean();
  const cols = ["name", "slug", "brandName", "categoryName", "price", "currency", "sku", "barcode", "modelNumber", "status", "tags", "createdAt"];
  const cell = (v) => {
    let s = Array.isArray(v) ? v.join("|") : v instanceof Date ? v.toISOString() : String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="visioncart-products-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send([cols.join(","), ...products.map((p) => cols.map((c) => cell(p[c])).join(","))].join("\n"));
}));

router.get("/barcode/:code", asyncHandler(async (req, res) => {
  const code = String(req.params.code).replace(/\D/g, "");
  const candidates = [code, code.padStart(13, "0"), code.replace(/^0/, "")];
  const product = await Product.findOne({ barcode: { $in: candidates }, status: "active" }).lean();
  if (!product) throw ApiError.notFound(`No product with barcode ${code}`);
  res.json({ success: true, data: product });
}));

router.get("/:idOrSlug", asyncHandler(async (req, res) => {
  const product = await findProduct(req.params.idOrSlug);
  if (!product || (product.status !== "active" && !["admin", "business"].includes(req.user.role))) throw ApiError.notFound("Product not found");
  await Product.updateOne({ _id: product._id }, { $inc: { "stats.views": 1 } }, { timestamps: false });
  await product.populate([{ path: "brand", select: "name slug website" }, { path: "category", select: "name slug icon" }, { path: "createdBy", select: "name company" }]);
  const embeddings = await ProductEmbedding.countDocuments({ product: product._id });
  res.json({
    success: true,
    data: { ...product.toJSON(), saved: (req.user.savedProducts || []).some((id) => String(id) === String(product._id)), embeddings, canEdit: canManage(req.user, product) },
  });
}));

router.get("/:idOrSlug/similar", asyncHandler(async (req, res) => {
  const product = await findProduct(req.params.idOrSlug);
  if (!product) throw ApiError.notFound("Product not found");
  const embedding = await ProductEmbedding.findOne({ product: product._id, source: "catalog" }).lean();
  if (!embedding) return res.json({ success: true, data: [] });
  // "More like this" ranks purely by visual similarity (no match-confidence threshold).
  const limit = Math.min(Number(req.query.limit) || 8, 20);
  const { hits } = await vectorIndex.search(embedding.vector, embedding.model, { exclude: [product._id] });
  const top = hits.slice(0, limit);
  const products = await Product.find({ _id: { $in: top.map((h) => h.productId) }, status: "active" }).select(matching.PRODUCT_FIELDS).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const saved = savedSet(req.user);
  res.json({ success: true, data: top.filter((h) => byId.has(h.productId)).map((h) => ({ ...byId.get(h.productId), similarity: Number(h.similarity.toFixed(4)), saved: saved.has(h.productId) })) });
}));

router.post("/", userSessionOnly, requireRole("admin", "business"), upload.array("images", 6), verifyImages, validate({ body: productBody }), asyncHandler(async (req, res) => {
  const body = req.body;
  const [brand, category] = await Promise.all([productService.ensureBrand(body.brand), productService.ensureCategory(body.category)]);
  const stored = await productService.storeImages(req.files || []);
  const product = await Product.create({
    name: body.name,
    slug: await productService.uniqueSlug(body.name),
    description: body.description || "",
    brand: brand?._id, brandName: brand?.name || "",
    category: category?._id, categoryName: category?.name || "",
    price: body.price ?? 0, compareAtPrice: body.compareAtPrice, currency: body.currency || "USD",
    sku: body.sku || undefined, barcode: body.barcode || undefined, modelNumber: body.modelNumber,
    tags: body.tags || [], attributes: body.attributes || [], status: body.status || "active",
    images: stored.map((s) => s.image),
    embeddingStatus: stored.length ? "pending" : "failed",
    createdBy: req.user._id,
  });
  const { warnings } = await productService.embedProduct(product, stored);
  audit(req, "product.create", { resource: "product", resourceId: product._id, metadata: { name: product.name } });
  res.status(201).json({ success: true, data: product, warnings });
}));

router.patch("/:id", userSessionOnly, requireRole("admin", "business"), upload.array("images", 6), verifyImages, validate({ body: productBody.partial() }), asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw ApiError.notFound("Product not found");
  if (!canManage(req.user, product)) throw ApiError.forbidden("You can only edit products you created");
  const { brand, category, removeImages, ...fields } = req.body;
  if (brand !== undefined) {
    const b = await productService.ensureBrand(brand);
    product.brand = b?._id; product.brandName = b?.name || "";
  }
  if (category !== undefined) {
    const c = await productService.ensureCategory(category);
    product.category = c?._id; product.categoryName = c?.name || "";
  }
  if (fields.name && fields.name !== product.name) product.slug = await productService.uniqueSlug(fields.name, product._id);
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) product[k] = v === "" ? undefined : v;

  let imagesChanged = false;
  if (removeImages?.length) {
    const removing = product.images.filter((img) => removeImages.includes(String(img._id)));
    await Promise.all(removing.map((img) => storage.removeImage(img)));
    product.images = product.images.filter((img) => !removeImages.includes(String(img._id)));
    imagesChanged = removing.length > 0;
  }
  if (req.files?.length) {
    const stored = await productService.storeImages(req.files);
    product.images.push(...stored.map((s) => s.image));
    imagesChanged = true;
  }
  await product.save();
  let warnings = [];
  if (imagesChanged) ({ warnings } = await productService.reindexProduct(product));
  vectorIndex.invalidate();
  audit(req, "product.update", { resource: "product", resourceId: product._id, metadata: { fields: Object.keys(req.body) } });
  res.json({ success: true, data: product, warnings });
}));

router.delete("/:id", userSessionOnly, requireRole("admin", "business"), asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw ApiError.notFound("Product not found");
  if (!canManage(req.user, product)) throw ApiError.forbidden("You can only delete products you created");
  await Promise.all(product.images.map((img) => storage.removeImage(img)));
  await Promise.all([
    ProductEmbedding.deleteMany({ product: product._id }),
    User.updateMany({ savedProducts: product._id }, { $pull: { savedProducts: product._id } }),
    product.deleteOne(),
  ]);
  vectorIndex.invalidate();
  audit(req, "product.delete", { resource: "product", resourceId: product._id, metadata: { name: product.name } });
  res.json({ success: true });
}));

router.post("/:id/save", userSessionOnly, asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id).select("_id");
  if (!product) throw ApiError.notFound("Product not found");
  const result = await User.updateOne({ _id: req.user._id }, { $addToSet: { savedProducts: product._id } });
  if (result.modifiedCount) await Product.updateOne({ _id: product._id }, { $inc: { "stats.saves": 1 } }, { timestamps: false });
  res.json({ success: true, saved: true });
}));

router.delete("/:id/save", userSessionOnly, asyncHandler(async (req, res) => {
  const result = await User.updateOne({ _id: req.user._id }, { $pull: { savedProducts: req.params.id } });
  if (result.modifiedCount) await Product.updateOne({ _id: req.params.id }, { $inc: { "stats.saves": -1 } }, { timestamps: false });
  res.json({ success: true, saved: false });
}));

module.exports = router;
