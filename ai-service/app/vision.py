"""Classical computer-vision pipeline for VisionCart.

Everything here runs on numpy + Pillow, so the service works on a plain CPU
instance with no model downloads. The embedding combines colour, gradient,
texture and silhouette descriptors; each block is Hellinger-normalised and
weighted so cosine similarity behaves sensibly for product retrieval.
"""
from __future__ import annotations

import io
from time import perf_counter

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from .barcode import decode_barcode
from .colors import nearest_color_name, rgb_to_hex, rgb_to_lab

MODEL_VERSION = "vc-classic-v1"
EMBED_SIZE = 128
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "GIF", "BMP", "MPO", "TIFF"}
MAX_BYTES = 15 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 50_000_000

# Relative importance of each descriptor block in the final embedding.
BLOCK_WEIGHTS = {"color": 0.40, "spatial": 0.20, "hog": 0.30, "lbp": 0.10, "shape": 0.25}


class ImageError(ValueError):
    """Raised for payloads that are not safe, decodable images."""


# --------------------------------------------------------------------------- io

def load_image(data: bytes) -> tuple[Image.Image, str]:
    if not data:
        raise ImageError("Empty image payload")
    if len(data) > MAX_BYTES:
        raise ImageError("Image exceeds the 15 MB limit")
    try:
        probe = Image.open(io.BytesIO(data))
        fmt = probe.format or "UNKNOWN"
        probe.verify()
        img = Image.open(io.BytesIO(data))
        if getattr(img, "is_animated", False):
            img.seek(0)
        img.load()
    except Image.DecompressionBombError as exc:
        raise ImageError("Image dimensions are too large") from exc
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise ImageError("Unsupported or corrupt image") from exc
    if fmt not in ALLOWED_FORMATS:
        raise ImageError(f"Unsupported image format: {fmt}")
    img = ImageOps.exif_transpose(img)
    if img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        canvas = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        canvas.alpha_composite(rgba)
        img = canvas
    return img.convert("RGB"), fmt


def _resize_max(img: Image.Image, max_side: int) -> Image.Image:
    w, h = img.size
    scale = max_side / max(w, h)
    if scale < 1:
        img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.BILINEAR)
    return img


def _as_float(img: Image.Image) -> np.ndarray:
    return np.asarray(img, dtype=np.float32) / 255.0


# ---------------------------------------------------------------- primitives

def _box_blur(a: np.ndarray, r: int) -> np.ndarray:
    if r < 1:
        return a
    k = 2 * r + 1
    padded = np.pad(a, r, mode="edge")
    c = padded.cumsum(0).cumsum(1)
    c = np.pad(c, ((1, 0), (1, 0)))
    s = c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]
    return s / (k * k)


def _gradients(gray: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    gx = np.zeros_like(gray)
    gy = np.zeros_like(gray)
    gx[:, 1:-1] = gray[:, 2:] - gray[:, :-2]
    gy[1:-1, :] = gray[2:, :] - gray[:-2, :]
    return gx, gy


def _otsu(values: np.ndarray, bins: int = 64) -> float:
    hist, _ = np.histogram(values, bins=bins, range=(0.0, 1.0))
    total = hist.sum()
    if total == 0:
        return 0.5
    p = hist / total
    omega = np.cumsum(p)
    mu = np.cumsum(p * np.arange(bins))
    with np.errstate(divide="ignore", invalid="ignore"):
        sigma_b = (mu[-1] * omega - mu) ** 2 / (omega * (1 - omega))
    sigma_b = np.nan_to_num(sigma_b)
    return (int(sigma_b.argmax()) + 1) / bins


def _gray(rgb: np.ndarray) -> np.ndarray:
    return rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)


def _rgb_to_hsv(rgb: np.ndarray):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = rgb.max(-1)
    mn = rgb.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    chroma = d > 1e-6
    rc = chroma & (mx == r)
    gc = chroma & (mx == g) & ~rc
    bc = chroma & ~rc & ~gc
    h[rc] = ((g - b)[rc] / d[rc]) % 6
    h[gc] = ((b - r)[gc] / d[gc]) + 2
    h[bc] = ((r - g)[bc] / d[bc]) + 4
    h = h / 6.0
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    return h, s, mx


def _hellinger(block: np.ndarray) -> np.ndarray:
    block = np.maximum(block.astype(np.float64), 0)
    total = block.sum()
    if total <= 0:
        return np.zeros_like(block)
    block = np.sqrt(block / total)
    norm = np.linalg.norm(block)
    return block / norm if norm > 0 else block


# ------------------------------------------------------------ foreground

def detect_foreground(rgb: np.ndarray) -> dict:
    """Locate the main object using background-colour distance and edge energy."""
    h, w, _ = rgb.shape
    bw = max(2, int(round(min(h, w) * 0.04)))
    border = np.concatenate([
        rgb[:bw].reshape(-1, 3), rgb[-bw:].reshape(-1, 3),
        rgb[:, :bw].reshape(-1, 3), rgb[:, -bw:].reshape(-1, 3),
    ])
    bg = np.median(border, axis=0)
    border_spread = float(np.mean(np.linalg.norm(border - bg, axis=1)))
    uniform_bg = border_spread < 0.09

    dist = np.linalg.norm(rgb - bg, axis=2)
    gx, gy = _gradients(_gray(rgb))
    edge = _box_blur(np.hypot(gx, gy), max(1, min(h, w) // 40))
    dn = np.clip(dist / (np.percentile(dist, 99) + 1e-6), 0, 1)
    en = np.clip(edge / (np.percentile(edge, 99) + 1e-6), 0, 1)

    if uniform_bg:
        saliency = 0.8 * dn + 0.2 * en
    else:
        yy, xx = np.mgrid[0:h, 0:w]
        prior = np.exp(-(((yy - (h - 1) / 2) / (0.55 * h)) ** 2 + ((xx - (w - 1) / 2) / (0.55 * w)) ** 2))
        saliency = (0.45 * dn + 0.55 * en) * (0.45 + 0.55 * prior)
    saliency = _box_blur(np.clip(saliency, 0, 1), max(1, min(h, w) // 64))

    threshold = max(_otsu(saliency), 0.12)
    mask = saliency > threshold
    coverage = float(mask.mean())
    if coverage < 0.01 or coverage > 0.97:
        return {"mask": np.ones((h, w), np.float32), "bbox": (0, 0, w, h), "found": False,
                "background": bg, "uniform_background": uniform_bg, "coverage": 1.0}

    ys, xs = np.nonzero(mask)
    y0, y1 = np.percentile(ys, [1, 99])
    x0, x1 = np.percentile(xs, [1, 99])
    pad_y, pad_x = 0.04 * h, 0.04 * w
    x0 = int(max(0, x0 - pad_x)); y0 = int(max(0, y0 - pad_y))
    x1 = int(min(w, x1 + pad_x + 1)); y1 = int(min(h, y1 + pad_y + 1))
    soft = _box_blur(mask.astype(np.float32), max(1, min(h, w) // 80))
    return {"mask": soft, "bbox": (x0, y0, x1 - x0, y1 - y0), "found": True,
            "background": bg, "uniform_background": uniform_bg, "coverage": coverage}


def _square_crop(rgb: np.ndarray, mask: np.ndarray, bbox, bg) -> tuple[np.ndarray, np.ndarray]:
    x, y, bw, bh = bbox
    crop = rgb[y:y + bh, x:x + bw]
    cmask = mask[y:y + bh, x:x + bw]
    side = max(bw, bh)
    canvas = np.empty((side, side, 3), np.float32)
    canvas[:] = bg
    mcanvas = np.zeros((side, side), np.float32)
    oy, ox = (side - bh) // 2, (side - bw) // 2
    canvas[oy:oy + bh, ox:ox + bw] = crop
    mcanvas[oy:oy + bh, ox:ox + bw] = cmask
    rgb_img = Image.fromarray((canvas * 255).astype(np.uint8)).resize((EMBED_SIZE, EMBED_SIZE), Image.Resampling.BILINEAR)
    mask_img = Image.fromarray(mcanvas, mode="F").resize((EMBED_SIZE, EMBED_SIZE), Image.Resampling.BILINEAR)
    return _as_float(rgb_img), np.clip(np.asarray(mask_img, np.float32), 0, 1)


# ------------------------------------------------------------- descriptors

def _color_hist(rgb: np.ndarray, weights: np.ndarray) -> np.ndarray:
    """12 soft hue bins x 2 saturation x 2 value + 4 achromatic bins = 52 dims."""
    h, s, v = _rgb_to_hsv(rgb)
    h, s, v, wts = h.ravel(), s.ravel(), v.ravel(), weights.ravel()
    hist = np.zeros(52, np.float64)
    chromatic = (s > 0.18) & (v > 0.14)
    hc = h[chromatic] * 12
    lo = np.floor(hc).astype(int) % 12
    frac = hc - np.floor(hc)
    hi = (lo + 1) % 12
    sb = (s[chromatic] > 0.55).astype(int)
    vb = (v[chromatic] > 0.6).astype(int)
    base = sb * 2 + vb
    wc = wts[chromatic]
    np.add.at(hist, lo * 4 + base, wc * (1 - frac))
    np.add.at(hist, hi * 4 + base, wc * frac)
    gray_level = np.minimum((v[~chromatic] * 4).astype(int), 3)
    np.add.at(hist, 48 + gray_level, wts[~chromatic])
    return hist


def _hog(gray: np.ndarray, weights: np.ndarray, cells: int = 4, bins: int = 9) -> np.ndarray:
    gx, gy = _gradients(gray)
    mag = np.hypot(gx, gy) * (0.3 + 0.7 * weights)
    ang = (np.arctan2(gy, gx) % np.pi) / np.pi * bins
    b0 = np.floor(ang).astype(int) % bins
    frac = ang - np.floor(ang)
    b1 = (b0 + 1) % bins
    size = gray.shape[0] // cells
    out = np.zeros((cells, cells, bins), np.float64)
    for cy in range(cells):
        for cx in range(cells):
            sl = (slice(cy * size, (cy + 1) * size), slice(cx * size, (cx + 1) * size))
            m, f = mag[sl].ravel(), frac[sl].ravel()
            np.add.at(out[cy, cx], b0[sl].ravel(), m * (1 - f))
            np.add.at(out[cy, cx], b1[sl].ravel(), m * f)
    return out.ravel()


def _uniform_lbp_table() -> np.ndarray:
    table = np.full(256, 58, np.int64)
    idx = 0
    for code in range(256):
        bits = [(code >> i) & 1 for i in range(8)]
        transitions = sum(bits[i] != bits[(i + 1) % 8] for i in range(8))
        if transitions <= 2:
            table[code] = idx
            idx += 1
    return table


_LBP_TABLE = _uniform_lbp_table()


def _lbp(gray: np.ndarray, weights: np.ndarray) -> np.ndarray:
    g = np.asarray(Image.fromarray((gray * 255).astype(np.uint8)).resize((64, 64), Image.Resampling.BILINEAR), np.int16)
    wts = np.asarray(Image.fromarray(weights, mode="F").resize((64, 64), Image.Resampling.BILINEAR))[1:-1, 1:-1]
    c = g[1:-1, 1:-1]
    neighbours = [g[:-2, :-2], g[:-2, 1:-1], g[:-2, 2:], g[1:-1, 2:], g[2:, 2:], g[2:, 1:-1], g[2:, :-2], g[1:-1, :-2]]
    code = np.zeros_like(c, dtype=np.int64)
    for i, n in enumerate(neighbours):
        code |= ((n >= c).astype(np.int64) << i)
    hist = np.zeros(59, np.float64)
    np.add.at(hist, _LBP_TABLE[code].ravel(), (0.2 + 0.8 * wts).ravel())
    return hist


def _shape(mask: np.ndarray) -> np.ndarray:
    small = Image.fromarray(mask, mode="F").resize((8, 8), Image.Resampling.BILINEAR)
    return np.asarray(small, np.float64).ravel() + 0.02


def build_embedding(rgb: np.ndarray, mask: np.ndarray) -> np.ndarray:
    weights = 0.15 + 0.85 * mask
    gray = _gray(rgb)
    half = EMBED_SIZE // 2
    spatial = np.concatenate([
        _color_hist(rgb[y:y + half, x:x + half], weights[y:y + half, x:x + half])
        for y in (0, half) for x in (0, half)
    ])
    blocks = {
        "color": _color_hist(rgb, weights),
        "spatial": spatial,
        "hog": _hog(gray, mask),
        "lbp": _lbp(gray, mask),
        "shape": _shape(mask),
    }
    parts = [_hellinger(blocks[k]) * np.sqrt(BLOCK_WEIGHTS[k]) for k in BLOCK_WEIGHTS]
    vec = np.concatenate(parts)
    vec /= np.linalg.norm(vec) + 1e-12
    return vec.astype(np.float32)


EMBEDDING_DIM = 52 + 52 * 4 + 4 * 4 * 9 + 59 + 64


# ---------------------------------------------------------------- analysis

def dominant_colors(pixels: np.ndarray, k: int = 5, seed: int = 7) -> list[dict]:
    if len(pixels) == 0:
        return []
    rng = np.random.default_rng(seed)
    if len(pixels) > 4000:
        pixels = pixels[rng.choice(len(pixels), 4000, replace=False)]
    lab = rgb_to_lab(pixels)
    centers = [lab[rng.integers(len(lab))]]
    for _ in range(1, k):
        d2 = np.min(((lab[:, None, :] - np.array(centers)[None]) ** 2).sum(-1), axis=1)
        if d2.sum() <= 1e-9:
            break
        centers.append(lab[rng.choice(len(lab), p=d2 / d2.sum())])
    centers = np.array(centers)
    labels = np.zeros(len(lab), int)
    for _ in range(15):
        labels = ((lab[:, None, :] - centers[None]) ** 2).sum(-1).argmin(1)
        updated = np.array([lab[labels == i].mean(0) if np.any(labels == i) else centers[i] for i in range(len(centers))])
        if np.allclose(updated, centers, atol=0.05):
            break
        centers = updated
    counts = np.bincount(labels, minlength=len(centers))
    merged: list[dict] = []
    for i in np.argsort(-counts):
        ratio = counts[i] / len(lab)
        if ratio < 0.03:
            continue
        rgb = pixels[labels == i].mean(0)
        entry_lab = centers[i]
        for existing in merged:
            if np.linalg.norm(existing["_lab"] - entry_lab) < 12:
                existing["ratio"] += ratio
                break
        else:
            merged.append({"_lab": entry_lab, "rgb": rgb, "ratio": ratio})
    merged.sort(key=lambda e: -e["ratio"])
    return [{
        "hex": rgb_to_hex(e["rgb"] * 255),
        "rgb": [int(round(c * 255)) for c in e["rgb"]],
        "lab": [round(float(c), 2) for c in e["_lab"]],
        "name": nearest_color_name(e["rgb"]),
        "ratio": round(float(e["ratio"]), 4),
    } for e in merged]


def assess_quality(img: Image.Image) -> dict:
    gray = _as_float(_resize_max(img, 640).convert("L"))
    brightness = float(gray.mean())
    contrast = float(gray.std())
    lap = (-4 * gray[1:-1, 1:-1] + gray[:-2, 1:-1] + gray[2:, 1:-1] + gray[1:-1, :-2] + gray[1:-1, 2:])
    edge_strength = float(np.percentile(np.abs(lap), 99.5))
    sharpness = float(np.clip((edge_strength - 0.02) / 0.22, 0, 1) * 100)
    w, h = img.size
    resolution = float(np.clip(min(w, h) / 600, 0, 1) * 100)
    exposure = float(np.clip(1 - abs(brightness - 0.55) / 0.45, 0, 1) * 100)
    contrast_score = float(np.clip(contrast / 0.22, 0, 1) * 100)
    issues = []
    if sharpness < 30:
        issues.append("Image looks blurry — hold the camera steady or move closer.")
    if brightness < 0.18:
        issues.append("Image is very dark — add more light.")
    if brightness > 0.93 and contrast < 0.08:
        issues.append("Image is overexposed.")
    if contrast < 0.05:
        issues.append("Very low contrast — the product may blend into the background.")
    if min(w, h) < 240:
        issues.append("Low resolution — use an image at least 240px on the short side.")
    score = 0.4 * sharpness + 0.2 * resolution + 0.2 * exposure + 0.2 * contrast_score
    return {
        "score": round(score, 1), "sharpness": round(sharpness, 1), "brightness": round(brightness * 100, 1),
        "contrast": round(contrast_score, 1), "resolution": round(resolution, 1), "issues": issues,
    }


def dhash(img: Image.Image) -> str:
    g = np.asarray(img.convert("L").resize((9, 8), Image.Resampling.BILINEAR), np.int16)
    bits = (g[:, 1:] > g[:, :-1]).ravel()
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return f"{value:016x}"


def analyze(data: bytes, include_barcode: bool = True) -> dict:
    started = perf_counter()
    img, fmt = load_image(data)
    width, height = img.size
    work = _resize_max(img, 256)
    rgb = _as_float(work)
    fg = detect_foreground(rgb)
    x, y, bw, bh = fg["bbox"]
    emb_rgb, emb_mask = _square_crop(rgb, fg["mask"], fg["bbox"], fg["background"])
    embedding = build_embedding(emb_rgb, emb_mask)

    crop = rgb[y:y + bh, x:x + bw].reshape(-1, 3)
    cmask = fg["mask"][y:y + bh, x:x + bw].ravel()
    object_pixels = crop[cmask > 0.5] if fg["found"] and (cmask > 0.5).sum() > 50 else crop
    colors = dominant_colors(object_pixels)

    crop_img = Image.fromarray((emb_rgb * 255).astype(np.uint8))
    barcode = decode_barcode(img) if include_barcode else None
    wh, hh = work.size
    return {
        "model": MODEL_VERSION,
        "dimensions": int(embedding.shape[0]),
        "embedding": [round(float(v), 6) for v in embedding],
        "phash": dhash(crop_img),
        "image": {"width": width, "height": height, "format": fmt},
        "object": {
            "found": bool(fg["found"]),
            "bbox": [round(x / wh, 4), round(y / hh, 4), round(bw / wh, 4), round(bh / hh, 4)],
            "coverage": round(float(fg["coverage"]), 4),
            "uniformBackground": bool(fg["uniform_background"]),
        },
        "colors": colors,
        "quality": assess_quality(img),
        "barcode": barcode,
        "latencyMs": round((perf_counter() - started) * 1000, 1),
    }


def embed(data: bytes) -> dict:
    result = analyze(data, include_barcode=False)
    return {k: result[k] for k in ("model", "dimensions", "embedding", "phash", "colors", "object", "image")}


def resize_jpeg(data: bytes, max_side: int = 1568, quality: int = 85) -> bytes:
    """Re-encode an image as a bounded-size JPEG (used before sending to vision LLMs)."""
    img, _ = load_image(data)
    w, h = img.size
    scale = max_side / max(w, h)
    if scale < 1:
        img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=quality, optimize=True)
    return out.getvalue()
