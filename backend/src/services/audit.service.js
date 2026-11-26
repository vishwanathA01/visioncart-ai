const { AuditLog } = require("../models");

// Fire-and-forget: auditing must never break the request it describes.
function audit(req, action, { resource, resourceId, metadata } = {}) {
  AuditLog.create({
    actor: req.user?._id,
    actorEmail: req.user?.email,
    action,
    resource,
    resourceId: resourceId ? String(resourceId) : undefined,
    metadata,
    ip: req.ip,
    userAgent: (req.get("user-agent") || "").slice(0, 300),
  }).catch((error) => console.error("audit log failed", error.message));
}

module.exports = { audit };
