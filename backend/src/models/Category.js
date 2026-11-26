const { Schema, model } = require("mongoose");

const categorySchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true },
    icon: { type: String, default: "package" },
    parent: { type: Schema.Types.ObjectId, ref: "Category" },
    description: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);

module.exports = model("Category", categorySchema);
