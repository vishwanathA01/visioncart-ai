const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const env = require("../config/env");

const CONTENT_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", bmp: "image/bmp" };
let blob;
if (!env.cloudinary.enabled && env.blob.enabled) blob = require("@vercel/blob");

let cloudinary;
if (env.cloudinary.enabled) {
  cloudinary = require("cloudinary").v2;
  cloudinary.config({ cloud_name: env.cloudinary.cloudName, api_key: env.cloudinary.apiKey, api_secret: env.cloudinary.apiSecret, secure: true });
}

const SAFE_FOLDER = /^[a-z0-9-]+$/;

async function saveImage(buffer, { folder = "misc", ext = "jpg" } = {}) {
  if (!SAFE_FOLDER.test(folder)) throw new Error("Invalid storage folder");
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString("hex")}`;

  // A local copy is always written so the recognition queue can reprocess after a restart.
  const dir = path.join(env.uploadDir, folder);
  await fs.mkdir(dir, { recursive: true });
  const filename = `${id}.${ext}`;
  const localPath = path.join(dir, filename);
  await fs.writeFile(localPath, buffer);

  if (cloudinary) {
    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream({ folder: `visioncart/${folder}`, public_id: id, resource_type: "image" }, (err, res) => (err ? reject(err) : resolve(res)))
        .end(buffer);
    });
    return { url: result.secure_url, publicId: result.public_id, provider: "cloudinary", localPath };
  }
  if (blob) {
    const result = await blob.put(`${folder}/${filename}`, buffer, { access: "public", contentType: CONTENT_TYPES[ext] || "application/octet-stream", addRandomSuffix: false });
    return { url: result.url, publicId: result.pathname, provider: "blob", localPath };
  }
  return { url: `/uploads/${folder}/${filename}`, publicId: `${folder}/${filename}`, provider: "local", localPath };
}

async function removeImage(image) {
  if (!image) return;
  try {
    if (image.provider === "cloudinary" && cloudinary) await cloudinary.uploader.destroy(image.publicId);
    if (image.provider === "blob" && blob) await blob.del(image.url);
    if (image.provider === "local" && image.publicId) {
      const target = path.resolve(env.uploadDir, image.publicId);
      if (target.startsWith(env.uploadDir + path.sep)) await fs.unlink(target);
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Failed to remove image", image.publicId, error.message);
  }
}

async function readLocal(localPath) {
  if (!localPath) return null;
  const target = path.resolve(localPath);
  if (!target.startsWith(env.uploadDir + path.sep)) return null;
  try {
    return await fs.readFile(target);
  } catch {
    return null;
  }
}

/** Downloads an image we stored remotely (never arbitrary URLs: avoids SSRF). */
const TRUSTED_REMOTE = /^https:\/\/(res\.cloudinary\.com|[a-z0-9]+\.public\.blob\.vercel-storage\.com)\//;
async function readRemote(url) {
  if (!TRUSTED_REMOTE.test(url || "")) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

module.exports = { saveImage, removeImage, readLocal, readRemote, provider: cloudinary ? "cloudinary" : blob ? "vercel-blob" : "local" };
