const { Schema, model } = require("mongoose");

// Vectors are kept apart from products so catalogue queries never load them,
// and so a product can carry several (multiple images + confirmed scans).
const embeddingSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
    model: { type: String, required: true, index: true },
    vector: { type: [Number], required: true },
    phash: String,
    imageUrl: String,
    source: { type: String, enum: ["catalog", "feedback"], default: "catalog" },
    job: { type: Schema.Types.ObjectId, ref: "RecognitionJob" },
  },
  { timestamps: true },
);

embeddingSchema.index({ updatedAt: -1 });

module.exports = model("ProductEmbedding", embeddingSchema);
