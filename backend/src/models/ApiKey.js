const { Schema, model } = require("mongoose");
const { API_SCOPES } = require("./constants");

const apiKeySchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    prefix: { type: String, required: true, unique: true },
    keyHash: { type: String, required: true, select: false },
    scopes: [{ type: String, enum: API_SCOPES }],
    quotaMonthly: { type: Number, default: 1000, min: 1 },
    usage: { month: String, count: { type: Number, default: 0 } },
    totalRequests: { type: Number, default: 0 },
    lastUsedAt: Date,
    expiresAt: Date,
    revokedAt: Date,
  },
  { timestamps: true, toJSON: { transform(_d, ret) { delete ret.keyHash; delete ret.__v; return ret; } } },
);

module.exports = model("ApiKey", apiKeySchema);
