const multer = require("multer");
const env = require("../config/env");
const ApiError = require("../utils/ApiError");

const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 10 },
  fileFilter(_req, file, cb) {
    if (!ACCEPTED.includes(file.mimetype)) {
      return cb(ApiError.badRequest(`Unsupported file type ${file.mimetype}. Use JPEG, PNG, WEBP, GIF or BMP.`));
    }
    cb(null, true);
  },
});

// Inspect magic bytes: never trust the client-declared MIME type alone.
function sniff(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (buffer.subarray(0, 4).toString("ascii") === "GIF8") return { mime: "image/gif", ext: "gif" };
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return { mime: "image/bmp", ext: "bmp" };
  return null;
}

function verifyImages(req, _res, next) {
  const files = req.files ? (Array.isArray(req.files) ? req.files : Object.values(req.files).flat()) : req.file ? [req.file] : [];
  for (const file of files) {
    const detected = sniff(file.buffer);
    if (!detected) return next(ApiError.badRequest(`${file.originalname} is not a valid image`));
    file.detected = detected;
  }
  next();
}

module.exports = { upload, verifyImages, sniff };
