"""Pure-numpy EAN-13 / UPC-A / EAN-8 barcode decoder.

Scans many horizontal and vertical lines, run-length encodes each one,
and matches the bar/space widths against the EAN symbol tables. A result is
only reported when the guard patterns, parity pattern and checksum all agree,
and it is confirmed on more than one scanline.
"""
from __future__ import annotations

from collections import Counter

import numpy as np
from PIL import Image

L_WIDTHS = {
    0: (3, 2, 1, 1), 1: (2, 2, 2, 1), 2: (2, 1, 2, 2), 3: (1, 4, 1, 1), 4: (1, 1, 3, 2),
    5: (1, 2, 3, 1), 6: (1, 1, 1, 4), 7: (1, 3, 1, 2), 8: (1, 2, 1, 3), 9: (3, 1, 1, 2),
}
PARITY_TO_FIRST = {
    "LLLLLL": 0, "LLGLGG": 1, "LLGGLG": 2, "LLGGGL": 3, "LGLLGG": 4,
    "LGGLLG": 5, "LGGGLG": 6, "LGLGLG": 7, "LGLGGL": 8, "LGGLGL": 9,
}
_PATTERNS = np.array([L_WIDTHS[d] for d in range(10)] + [tuple(reversed(L_WIDTHS[d])) for d in range(10)], float)
MAX_DIGIT_ERROR = 1.9


def _match_digit(widths: np.ndarray, allow_g: bool):
    w = widths * (7.0 / widths.sum())
    candidates = _PATTERNS if allow_g else _PATTERNS[:10]
    err = np.abs(candidates - w).sum(1)
    i = int(err.argmin())
    return i % 10, ("G" if i >= 10 else "L"), float(err[i])


def _guard_ok(runs: np.ndarray, module: float) -> bool:
    return bool(np.all(runs > 0.45 * module) and np.all(runs < 1.8 * module))


def _checksum_ok(digits: list[int]) -> bool:
    body, check = digits[:-1], digits[-1]
    # Weights alternate 3,1,3,... from the digit nearest the check digit.
    total = sum(d * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


def _decode_ean13(seg: np.ndarray):
    module = seg.sum() / 95.0
    if not (_guard_ok(seg[0:3], module) and _guard_ok(seg[27:32], module) and _guard_ok(seg[56:59], module)):
        return None
    digits, parity = [], ""
    for k in range(6):
        d, p, e = _match_digit(seg[3 + 4 * k:7 + 4 * k], True)
        if e > MAX_DIGIT_ERROR:
            return None
        digits.append(d)
        parity += p
    for k in range(6):
        d, _, e = _match_digit(seg[32 + 4 * k:36 + 4 * k], False)
        if e > MAX_DIGIT_ERROR:
            return None
        digits.append(d)
    first = PARITY_TO_FIRST.get(parity)
    if first is None:
        return None
    code = [first] + digits
    return "".join(map(str, code)) if _checksum_ok(code) else None


def _decode_ean8(seg: np.ndarray):
    module = seg.sum() / 67.0
    if not (_guard_ok(seg[0:3], module) and _guard_ok(seg[19:24], module) and _guard_ok(seg[40:43], module)):
        return None
    digits = []
    for k in range(4):
        d, p, e = _match_digit(seg[3 + 4 * k:7 + 4 * k], False)
        if e > MAX_DIGIT_ERROR:
            return None
        digits.append(d)
    for k in range(4):
        d, _, e = _match_digit(seg[24 + 4 * k:28 + 4 * k], False)
        if e > MAX_DIGIT_ERROR:
            return None
        digits.append(d)
    return "".join(map(str, digits)) if _checksum_ok(digits) else None


SYMBOLOGIES = (("EAN-13", 59, 95, _decode_ean13), ("EAN-8", 43, 67, _decode_ean8))


def _runs(line: np.ndarray, threshold) -> tuple[np.ndarray, np.ndarray]:
    dark = line < threshold
    change = np.flatnonzero(np.diff(dark.astype(np.int8))) + 1
    starts = np.concatenate([[0], change])
    ends = np.concatenate([change, [len(dark)]])
    return (ends - starts).astype(float), dark[starts]


def _scan_line(line: np.ndarray, hits: Counter) -> None:
    lo, hi = np.percentile(line, [3, 97])
    if hi - lo < 35:
        return
    window = max(15, len(line) // 12)
    kernel = np.ones(window) / window
    local = np.convolve(np.pad(line, window // 2, mode="edge"), kernel, mode="valid")[: len(line)]
    for threshold in ((lo + hi) / 2, np.minimum(local, (lo + hi) / 2 + 25)):
        lengths, colors = _runs(line, threshold)
        n = len(lengths)
        for i in np.flatnonzero(colors):
            for name, nruns, modules, decoder in SYMBOLOGIES:
                if i + nruns > n:
                    continue
                seg = lengths[i:i + nruns]
                module = seg.sum() / modules
                if i > 0 and lengths[i - 1] < 3 * module:
                    continue
                if i + nruns < n and lengths[i + nruns] < 3 * module:
                    continue
                code = decoder(seg) or decoder(seg[::-1])
                if code:
                    hits[(name, code)] += 1


def decode_barcode(img: Image.Image) -> dict | None:
    gray = img.convert("L")
    w, h = gray.size
    scale = min(1.0, 1600 / max(w, h))
    if scale < 1:
        gray = gray.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.BILINEAR)
    arr = np.asarray(gray, np.float32)
    hits: Counter = Counter()
    for plane in (arr, arr.T):
        rows = plane.shape[0]
        for y in np.unique(np.linspace(rows * 0.05, rows * 0.95, 48).astype(int)):
            _scan_line(plane[max(0, y - 1):y + 2].mean(0), hits)
    if not hits:
        return None
    (symbology, code), votes = hits.most_common(1)[0]
    if votes < 2:
        return None
    if symbology == "EAN-13" and code.startswith("0"):
        symbology, display = "UPC-A", code[1:]
    else:
        display = code
    total = sum(hits.values())
    return {
        "symbology": symbology,
        "code": display,
        "gtin": code.zfill(13) if symbology != "EAN-8" else code,
        "votes": votes,
        "agreement": round(votes / total, 3),
    }
