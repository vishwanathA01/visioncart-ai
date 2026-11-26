const { Schema, model } = require("mongoose");

const brandSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true },
    website: { type: String, trim: true },
    description: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);

module.exports = model("Brand", brandSchema);
