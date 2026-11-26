"""Colour-space helpers and a compact named-colour palette."""
from __future__ import annotations

import numpy as np

NAMED_COLORS: dict[str, str] = {
    "Black": "#111111", "Charcoal": "#36454f", "Graphite": "#4b4f54", "Gray": "#8a8d91",
    "Silver": "#c0c4c8", "White": "#f7f7f5", "Ivory": "#f3ecd8", "Beige": "#d9c7a3",
    "Sand": "#c2a878", "Tan": "#b08a5a", "Brown": "#6b4423", "Chocolate": "#3f2a1d",
    "Maroon": "#6d1a24", "Crimson": "#c0182f", "Red": "#e0262d", "Coral": "#f2735a",
    "Salmon": "#f5a08a", "Orange": "#f07a1a", "Amber": "#f2a51a", "Gold": "#d4a72c",
    "Mustard": "#c9a227", "Yellow": "#f5d90a", "Lime": "#a4d13a", "Olive": "#6b7a2a",
    "Green": "#2e9e4f", "Emerald": "#11845b", "Forest": "#1f4d2b", "Mint": "#98e0c0",
    "Teal": "#118a8a", "Turquoise": "#2fc4c4", "Cyan": "#22b8e0", "Sky": "#7cc4f0",
    "Blue": "#2563eb", "Royal": "#2a3fbf", "Navy": "#14244f", "Indigo": "#3f2a8c",
    "Violet": "#7a3fd1", "Purple": "#6a2c91", "Lavender": "#b9a6e8", "Magenta": "#c2187a",
    "Pink": "#f06aa6", "Blush": "#f4c2c9", "Rose": "#d45a7a",
}


def hex_to_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def rgb_to_hex(rgb) -> str:
    r, g, b = (int(round(max(0, min(255, c)))) for c in rgb)
    return f"#{r:02x}{g:02x}{b:02x}"


def rgb_to_lab(rgb: np.ndarray) -> np.ndarray:
    """Convert sRGB values in [0, 1] (shape (..., 3)) to CIE L*a*b* (D65)."""
    rgb = np.asarray(rgb, dtype=np.float64)
    linear = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    matrix = np.array([
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ])
    # einsum avoids spurious FP warnings from Accelerate-backed matmul on macOS.
    xyz = np.einsum("...j,ij->...i", linear, matrix)
    xyz = xyz / np.array([0.95047, 1.0, 1.08883])
    eps, kappa = 216 / 24389, 24389 / 27
    f = np.where(xyz > eps, np.cbrt(xyz), (kappa * xyz + 16) / 116)
    lightness = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([lightness, a, b], axis=-1)


_PALETTE_NAMES = list(NAMED_COLORS.keys())
_PALETTE_LAB = rgb_to_lab(np.array([hex_to_rgb(h) for h in NAMED_COLORS.values()], dtype=np.float64) / 255.0)


def nearest_color_name(rgb01) -> str:
    lab = rgb_to_lab(np.asarray(rgb01, dtype=np.float64).reshape(1, 3))
    distances = np.linalg.norm(_PALETTE_LAB - lab, axis=1)
    return _PALETTE_NAMES[int(distances.argmin())]
