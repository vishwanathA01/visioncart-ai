const router = require("express").Router();
const { z } = require("zod");
const { Brand, Category, Product } = require("../models");
const validate = require("../middleware/validate");
const { authenticate, requireRole, userSessionOnly } = require("../middleware/auth");
const { asyncHandler, slugify } = require("../utils/helpers");
const { audit } = require("../services/audit.service");

router.use(authenticate({ apiKeyScope: "products:read" }));

async function withCounts(Model, field) {
  const [docs, counts] = await Promise.all([
    Model.find().sort({ name: 1 }).lean(),
    Product.aggregate([{ $match: { status: "active" } }, { $group: { _id: `$${field}`, count: { $sum: 1 } } }]),
  ]);
  const map = new Map(counts.map((c) => [String(c._id), c.count]));
  return docs.map((d) => ({ ...d, productCount: map.get(String(d._id)) || 0 }));
}

router.get("/brands", asyncHandler(async (_req, res) => res.json({ success: true, data: await withCounts(Brand, "brand") })));
router.get("/categories", asyncHandler(async (_req, res) => res.json({ success: true, data: await withCounts(Category, "category") })));

const brandSchema = z.object({ name: z.string().trim().min(1).max(80), website: z.string().trim().url().optional(), description: z.string().max(500).optional() });
const categorySchema = z.object({ name: z.string().trim().min(1).max(80), icon: z.string().trim().max(40).optional(), description: z.string().max(500).optional() });

router.post("/brands", userSessionOnly, requireRole("admin", "business"), validate({ body: brandSchema }), asyncHandler(async (req, res) => {
  const brand = await Brand.create({ ...req.body, slug: slugify(req.body.name) });
  audit(req, "brand.create", { resource: "brand", resourceId: brand._id });
  res.status(201).json({ success: true, data: brand });
}));

router.post("/categories", userSessionOnly, requireRole("admin", "business"), validate({ body: categorySchema }), asyncHandler(async (req, res) => {
  const category = await Category.create({ ...req.body, slug: slugify(req.body.name) });
  audit(req, "category.create", { resource: "category", resourceId: category._id });
  res.status(201).json({ success: true, data: category });
}));

module.exports = router;
