const { Schema, model } = require("mongoose");

// One document per issued refresh token. Rotation marks the old one revoked
// and links it to its replacement so token reuse can be detected.
const sessionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    family: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    revokedReason: String,
    replacedBy: { type: Schema.Types.ObjectId, ref: "Session" },
    userAgent: String,
    ip: String,
    signedInAt: { type: Date, default: Date.now }, // carried across rotations
    lastUsedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = model("Session", sessionSchema);
