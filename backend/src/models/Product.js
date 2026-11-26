const { Schema, model } = require("mongoose");
const { PRODUCT_STATUSES } = require("./constants");

const imageSchema = new Schema(
  { url: String, publicId: String, provider: String, width: Number, height: Number },
  { _id: true },
);

const colorSchema = new Schema({ hex: String, name: String, ratio: Number, lab: [Number] }, { _id: false });

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true },
    description: { type: String, maxlength: 4000, default: "" },
    brand: { type: Schema.Types.ObjectId, ref: "Brand", index: true },
    category: { type: Schema.Types.ObjectId, ref: "Category", index: true },
    brandName: { type: String, default: "" },
    categoryName: { type: String, default: "" },
    price: { type: Number, min: 0, default: 0, index: true },
    compareAtPrice: { type: Number, min: 0 },
    currency: { type: String, default: "USD", uppercase: true, maxlength: 3 },
    sku: { type: String, trim: true, index: true, sparse: true },
    barcode: { type: String, trim: true, index: true, sparse: true },
    modelNumber: { type: String, trim: true },
    tags: [{ type: String, lowercase: true, trim: true }],
    attributes: [{ _id: false, name: String, value: String }],
    images: [imageSchema],
    colors: [colorSchema],
    status: { type: String, enum: PRODUCT_STATUSES, default: "active", index: true },
    embeddingStatus: { type: String, enum: ["pending", "ready", "failed"], default: "pending" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    stats: {
      views: { type: Number, default: 0 },
      scanMatches: { type: Number, default: 0 },
      saves: { type: Number, default: 0 },
    },
  },
  { timestamps: true, toJSON: { virtuals: true, transform(_d, ret) { delete ret.__v; return ret; } } },
);

productSchema.index(
  { name: "text", brandName: "text", categoryName: "text", tags: "text", modelNumber: "text", sku: "text", description: "text" },
  { weights: { name: 10, brandName: 8, modelNumber: 8, sku: 6, tags: 5, categoryName: 4, description: 1 }, name: "product_text" },
);
productSchema.index({ status: 1, createdAt: -1 });
productSchema.index({ "stats.scanMatches": -1 });
productSchema.index({ updatedAt: -1 });

module.exports = model("Product", productSchema);
