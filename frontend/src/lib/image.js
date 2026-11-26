// Shrinks photos in the browser before upload. Hosting platforms cap request
// bodies (Vercel: 4.5 MB), and recognition doesn't need more than ~2K pixels.
export async function prepareImage(file, { maxSide = 2048, maxBytes = 3 * 1024 * 1024, quality = 0.88 } = {}) {
  if (!file?.type?.startsWith("image/")) return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file); // honours EXIF orientation
  } catch {
    return file;
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= maxBytes) {
    bitmap.close?.();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff"; // transparent PNGs become white, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) return file;
  return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "image"}.jpg`, { type: "image/jpeg" });
}

/** Splits files into groups whose combined size stays under `limit` bytes. */
export function chunkBySize(files, limit = 3.5 * 1024 * 1024) {
  const groups = [];
  let current = [];
  let size = 0;
  for (const f of files) {
    if (current.length && size + f.size > limit) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(f);
    size += f.size;
  }
  if (current.length) groups.push(current);
  return groups;
}
