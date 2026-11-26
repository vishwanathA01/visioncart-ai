const { Schema, model } = require("mongoose");

const auditSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: "User", index: true },
    actorEmail: String,
    action: { type: String, required: true, index: true },
    resource: String,
    resourceId: String,
    metadata: Schema.Types.Mixed,
    ip: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditSchema.index({ createdAt: -1 });

module.exports = model("AuditLog", auditSchema);
