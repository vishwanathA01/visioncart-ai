const { Schema, model } = require("mongoose");
const { USER_ROLES } = require("./constants");

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: USER_ROLES, default: "user", index: true },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    company: { type: String, trim: true, maxlength: 120 },
    savedProducts: [{ type: Schema.Types.ObjectId, ref: "Product" }],
    preferences: {
      theme: { type: String, enum: ["dark", "light", "system"], default: "dark" },
      defaultTopK: { type: Number, min: 1, max: 20, default: 5 },
      aiAssist: { type: Boolean, default: true },
    },
    stats: { scans: { type: Number, default: 0 } },
    lastLoginAt: Date,
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  },
);

module.exports = model("User", userSchema);
