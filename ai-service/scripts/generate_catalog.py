"""Generate the VisionCart demo catalogue and sample scan photos.

Run from the repository root:
    ai-service/venv/bin/python ai-service/scripts/generate_catalog.py

Outputs
  backend/seed-data/catalog.json        brands, categories and products
  backend/seed-data/images/*.jpg        one studio shot per product
  frontend/public/samples/*.jpg         "real world" variants used by the scanner's sample tray
  frontend/src/data/samples.json        manifest for the sample tray

All brands and products are fictional. Barcodes use the GS1 200-299 prefix
range reserved for restricted/in-store circulation, so they never collide
with real retail products.
"""
from __future__ import annotations

import json
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
SEED_DIR = ROOT / "backend" / "seed-data"
IMG_DIR = SEED_DIR / "images"
SAMPLE_DIR = ROOT / "frontend" / "public" / "samples"
SAMPLE_MANIFEST = ROOT / "frontend" / "src" / "data" / "samples.json"
SIZE = 640
SS = 2  # supersampling factor


def font(size: int):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # very old Pillow
        return ImageFont.load_default()


def shade(c, f):
    return tuple(max(0, min(255, int(v * f))) for v in c[:3])


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def S(*vals):
    return [v * SS for v in vals]


# ----------------------------------------------------------------- shapes

def draw_sneaker(d, P, A, label):
    d.rounded_rectangle(S(105, 398, 545, 452), radius=24 * SS, fill=(246, 246, 244))
    d.rectangle(S(108, 438, 542, 452), fill=A)
    d.polygon(S(118, 402, 126, 330, 196, 300, 258, 246, 330, 236, 362, 282, 432, 318, 520, 348, 542, 402), fill=P)
    d.polygon(S(436, 326, 520, 348, 542, 402, 436, 402), fill=shade(P, 0.82))
    d.polygon(S(222, 388, 300, 296, 334, 298, 266, 392), fill=A)
    d.polygon(S(118, 402, 126, 330, 160, 318, 156, 402), fill=shade(P, 0.75))
    for i in range(5):
        x = 268 + i * 18
        d.line(S(x, 262 + i * 8, x + 26, 278 + i * 8), fill=(250, 250, 250), width=5 * SS)
    d.text(S(450, 362), label[:3].upper(), fill=(250, 250, 250), font=font(18 * SS))


def draw_bottle(d, P, A, label):
    d.rounded_rectangle(S(282, 160, 358, 222), radius=10 * SS, fill=P)
    d.rounded_rectangle(S(272, 108, 368, 166), radius=12 * SS, fill=A)
    d.rounded_rectangle(S(238, 200, 402, 524), radius=46 * SS, fill=P)
    d.rectangle(S(238, 300, 402, 420), fill=mix(A, (255, 255, 255), 0.35))
    d.rounded_rectangle(S(256, 228, 270, 500), radius=7 * SS, fill=(255, 255, 255, 80))
    f = font(22 * SS)
    tw = d.textlength(label.upper(), font=f)
    d.text(((320 * SS) - tw / 2, 345 * SS), label.upper(), fill=shade(P, 0.6), font=f)


def draw_headphones(d, P, A, label):
    d.arc(S(178, 120, 462, 470), start=180, end=360, fill=P, width=34 * SS)
    for x0 in (158, 398):
        d.rectangle(S(x0 + 30, 270, x0 + 50, 310), fill=(150, 152, 158))
        d.rounded_rectangle(S(x0, 296, x0 + 84, 448), radius=34 * SS, fill=P)
        inner = (x0 + 26, 310, x0 + 84, 434) if x0 < 300 else (x0, 310, x0 + 58, 434)
        d.rounded_rectangle(S(*inner), radius=26 * SS, fill=A)
    d.text(S(296, 150), label[:6], fill=shade(P, 0.6), font=font(14 * SS))


def draw_watch(d, P, A, label):
    d.rounded_rectangle(S(268, 86, 372, 252), radius=22 * SS, fill=A)
    d.rounded_rectangle(S(268, 388, 372, 556), radius=22 * SS, fill=A)
    for y in (420, 450, 480, 510):
        d.ellipse(S(314, y, 326, y + 12), fill=shade(A, 0.7))
    d.rectangle(S(412, 280, 434, 322), fill=shade(P, 0.8))
    d.rounded_rectangle(S(222, 196, 418, 444), radius=54 * SS, fill=P)
    d.rounded_rectangle(S(242, 216, 398, 424), radius=38 * SS, fill=(18, 20, 26))
    d.arc(S(268, 238, 372, 342), start=-90, end=200, fill=A, width=9 * SS)
    d.arc(S(284, 254, 356, 326), start=-90, end=120, fill=mix(A, (255, 255, 255), 0.4), width=9 * SS)
    d.text(S(276, 356), "10:09", fill=(240, 240, 240), font=font(30 * SS))


def draw_phone(d, P, A, label):
    d.rounded_rectangle(S(212, 96, 428, 544), radius=40 * SS, fill=P)
    d.rounded_rectangle(S(226, 112, 414, 528), radius=28 * SS, fill=shade(A, 0.55))
    top, bottom = shade(A, 0.95), shade(A, 0.35)
    for i in range(0, 400, 4):
        d.rectangle(S(226, 112 + i, 414, 116 + i), fill=mix(top, bottom, i / 400))
    d.rounded_rectangle(S(290, 122, 350, 140), radius=9 * SS, fill=(10, 10, 12))
    for r in range(3):
        for c in range(4):
            x, y = 246 + c * 42, 190 + r * 52
            d.rounded_rectangle(S(x, y, x + 30, y + 30), radius=8 * SS, fill=(255, 255, 255, 150))
    d.text(S(270, 430), label[:8], fill=(255, 255, 255), font=font(22 * SS))


def draw_backpack(d, P, A, label):
    d.arc(S(278, 86, 362, 170), start=180, end=360, fill=shade(P, 0.7), width=14 * SS)
    d.rounded_rectangle(S(172, 230, 214, 420), radius=18 * SS, fill=shade(P, 0.8))
    d.rounded_rectangle(S(426, 230, 468, 420), radius=18 * SS, fill=shade(P, 0.8))
    d.rounded_rectangle(S(198, 126, 442, 544), radius=74 * SS, fill=P)
    d.arc(S(214, 142, 426, 340), start=200, end=340, fill=shade(P, 0.65), width=6 * SS)
    d.rounded_rectangle(S(234, 338, 406, 512), radius=42 * SS, fill=A)
    d.line(S(252, 372, 388, 372), fill=shade(A, 0.65), width=5 * SS)
    d.rectangle(S(302, 396, 338, 412), fill=shade(A, 0.5))
    d.text(S(282, 446), label[:9], fill=shade(A, 0.4), font=font(16 * SS))


def draw_mug(d, P, A, label):
    d.ellipse(S(366, 248, 474, 404), outline=P, width=26 * SS)
    d.rounded_rectangle(S(188, 190, 412, 474), radius=26 * SS, fill=P)
    d.ellipse(S(188, 172, 412, 212), fill=shade(P, 0.85))
    d.ellipse(S(202, 178, 398, 206), fill=(60, 38, 26))
    d.rectangle(S(188, 300, 412, 344), fill=A)
    f = font(20 * SS)
    tw = d.textlength(label, font=f)
    d.text((300 * SS - tw / 2, 312 * SS), label, fill=(255, 255, 255), font=f)


def draw_sunglasses(d, P, A, label):
    d.line(S(140, 284, 86, 268), fill=P, width=12 * SS)
    d.line(S(500, 284, 554, 268), fill=P, width=12 * SS)
    d.arc(S(286, 246, 354, 306), start=180, end=360, fill=P, width=12 * SS)
    for x0 in (136, 336):
        d.rounded_rectangle(S(x0, 256, x0 + 168, 388), radius=54 * SS, fill=P)
        d.rounded_rectangle(S(x0 + 12, 268, x0 + 156, 376), radius=44 * SS, fill=mix(A, (20, 20, 26), 0.55))
        d.ellipse(S(x0 + 34, 284, x0 + 70, 304), fill=(255, 255, 255, 90))


def draw_camera(d, P, A, label):
    d.rounded_rectangle(S(248, 166, 392, 232), radius=16 * SS, fill=P)
    d.ellipse(S(420, 180, 456, 212), fill=A)
    d.rounded_rectangle(S(138, 206, 502, 452), radius=32 * SS, fill=P)
    d.rounded_rectangle(S(138, 206, 204, 452), radius=32 * SS, fill=shade(P, 0.7))
    d.rectangle(S(420, 228, 472, 252), fill=(225, 228, 232))
    d.ellipse(S(240, 240, 400, 400), fill=(36, 36, 42))
    d.ellipse(S(262, 262, 378, 378), fill=shade(A, 0.6))
    d.ellipse(S(288, 288, 352, 352), fill=(14, 14, 18))
    d.ellipse(S(298, 292, 322, 312), fill=(255, 255, 255, 140))
    d.text(S(420, 410), label[:7].upper(), fill=(235, 235, 235), font=font(14 * SS))


def draw_speaker(d, P, A, label):
    d.rounded_rectangle(S(226, 132, 414, 528), radius=94 * SS, fill=P)
    d.ellipse(S(252, 140, 388, 182), fill=A)
    for r in range(11):
        for c in range(6):
            x, y = 262 + c * 22 + (11 if r % 2 else 0), 212 + r * 26
            if x < 384:
                d.ellipse(S(x, y, x + 8, y + 8), fill=shade(P, 0.72))
    d.text(S(290, 494), label[:6].lower(), fill=shade(P, 0.6), font=font(14 * SS))


def draw_lamp(d, P, A, label):  # only used for the "not in catalogue" sample
    d.ellipse(S(220, 500, 420, 540), fill=shade(P, 0.7))
    d.line(S(320, 520, 280, 330), fill=P, width=16 * SS)
    d.line(S(280, 330, 380, 210), fill=P, width=16 * SS)
    d.polygon(S(340, 160, 460, 220, 420, 290, 320, 250), fill=A)


SHAPES = {
    "sneaker": draw_sneaker, "bottle": draw_bottle, "headphones": draw_headphones, "watch": draw_watch,
    "phone": draw_phone, "backpack": draw_backpack, "mug": draw_mug, "sunglasses": draw_sunglasses,
    "camera": draw_camera, "speaker": draw_speaker, "lamp": draw_lamp,
}

# --------------------------------------------------------------- catalogue

CATEGORIES = [
    {"name": "Footwear", "slug": "footwear", "icon": "footprints"},
    {"name": "Drinkware", "slug": "drinkware", "icon": "cup-soda"},
    {"name": "Audio", "slug": "audio", "icon": "headphones"},
    {"name": "Wearables", "slug": "wearables", "icon": "watch"},
    {"name": "Smartphones", "slug": "smartphones", "icon": "smartphone"},
    {"name": "Bags", "slug": "bags", "icon": "backpack"},
    {"name": "Eyewear", "slug": "eyewear", "icon": "glasses"},
    {"name": "Cameras", "slug": "cameras", "icon": "camera"},
    {"name": "Smart Home", "slug": "smart-home", "icon": "speaker"},
]

LINES = [
    {"shape": "sneaker", "brand": "Strider", "category": "Footwear", "line": "Run Pro", "price": 129, "material": "Engineered mesh",
     "desc": "Responsive daily trainer with a breathable engineered-mesh upper and a cushioned foam midsole.",
     "variants": [("Crimson", (196, 32, 48), (32, 32, 36)), ("Ocean", (37, 99, 235), (250, 204, 21)), ("Onyx", (34, 34, 38), (16, 185, 129))]},
    {"shape": "bottle", "brand": "HydroPeak", "category": "Drinkware", "line": "Insulated Bottle 750ml", "price": 34, "material": "Stainless steel",
     "desc": "Double-wall vacuum insulated bottle that keeps drinks cold for 24 hours and hot for 12.",
     "variants": [("Glacier", (56, 189, 248), (14, 116, 144)), ("Forest", (22, 101, 52), (190, 242, 100)), ("Sunset", (249, 115, 22), (127, 29, 29))]},
    {"shape": "headphones", "brand": "Sonora", "category": "Audio", "line": "Studio ANC Headphones", "price": 249, "material": "Aluminium & protein leather",
     "desc": "Over-ear wireless headphones with adaptive noise cancellation and 40-hour battery life.",
     "variants": [("Midnight", (30, 41, 59), (100, 116, 139)), ("Pearl", (226, 232, 240), (148, 163, 184)), ("Rose", (225, 112, 140), (136, 19, 55))]},
    {"shape": "watch", "brand": "Pulsewear", "category": "Wearables", "line": "Active Smartwatch", "price": 199, "material": "Aluminium case",
     "desc": "Fitness smartwatch with heart-rate, sleep and GPS tracking plus a 7-day battery.",
     "variants": [("Graphite", (64, 64, 70), (239, 68, 68)), ("Silver", (203, 213, 225), (14, 165, 233)), ("Sand", (214, 188, 150), (120, 53, 15))]},
    {"shape": "phone", "brand": "Nimbus", "category": "Smartphones", "line": "X 5G Smartphone", "price": 799, "material": "Glass & aluminium",
     "desc": "6.3-inch OLED smartphone with a triple camera array and all-day battery.",
     "variants": [("Aurora", (30, 30, 36), (139, 92, 246)), ("Coral", (251, 146, 120), (244, 63, 94)), ("Mint", (167, 243, 208), (16, 185, 129))]},
    {"shape": "backpack", "brand": "Trailhaus", "category": "Bags", "line": "Commuter Pack 22L", "price": 89, "material": "Recycled ripstop nylon",
     "desc": "Weather-resistant 22-litre commuter backpack with a padded laptop sleeve and quick-access pocket.",
     "variants": [("Olive", (85, 107, 47), (189, 183, 107)), ("Navy", (23, 37, 84), (96, 165, 250)), ("Mustard", (202, 138, 4), (68, 64, 60))]},
    {"shape": "mug", "brand": "Kettle & Co", "category": "Drinkware", "line": "Stoneware Mug", "price": 24, "material": "Glazed stoneware",
     "desc": "Hand-glazed 350ml stoneware mug, dishwasher and microwave safe.",
     "variants": [("Terracotta", (194, 98, 64), (68, 40, 30)), ("Sage", (132, 165, 132), (52, 78, 65)), ("Cobalt", (30, 64, 175), (219, 234, 254))]},
    {"shape": "sunglasses", "brand": "Lumen Optics", "category": "Eyewear", "line": "Wayfarer Polarized", "price": 149, "material": "Acetate frame",
     "desc": "Polarized sunglasses with UV400 protection and a lightweight acetate frame.",
     "variants": [("Tortoise", (120, 72, 36), (217, 119, 6)), ("Jet", (20, 20, 24), (71, 85, 105)), ("Clear Blue", (147, 197, 253), (37, 99, 235))]},
    {"shape": "camera", "brand": "Framewise", "category": "Cameras", "line": "M20 Mirrorless Camera", "price": 1099, "material": "Magnesium alloy",
     "desc": "24MP mirrorless camera with in-body stabilisation and 4K60 video.",
     "variants": [("Classic Black", (38, 38, 42), (220, 38, 38)), ("Heritage Silver", (190, 192, 196), (31, 41, 55)), ("Field Green", (63, 98, 18), (234, 179, 8))]},
    {"shape": "speaker", "brand": "Hearth Home", "category": "Smart Home", "line": "Smart Speaker", "price": 129, "material": "Fabric & polymer",
     "desc": "Room-filling smart speaker with far-field microphones and multi-room audio.",
     "variants": [("Charcoal", (55, 65, 81), (56, 189, 248)), ("Chalk", (231, 229, 228), (251, 146, 60)), ("Clay", (180, 110, 90), (254, 240, 138))]},
]

BACKGROUNDS = [(246, 247, 249), (243, 244, 246), (248, 246, 242), (241, 245, 249), (245, 245, 244)]


def slugify(text: str) -> str:
    out = "".join(ch.lower() if ch.isalnum() else "-" for ch in text)
    while "--" in out:
        out = out.replace("--", "-")
    return out.strip("-")


def ean13(body12: str) -> str:
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(body12))
    return body12 + str((10 - total % 10) % 10)


# --------------------------------------------------------------- rendering

def product_layer(shape: str, primary, accent, label: str) -> Image.Image:
    layer = Image.new("RGBA", (SIZE * SS, SIZE * SS), (0, 0, 0, 0))
    SHAPES[shape](ImageDraw.Draw(layer, "RGBA"), primary, accent, label)
    return layer.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def background(kind: str, base, seed: int = 0) -> Image.Image:
    rnd = random.Random(seed)
    bg = Image.new("RGB", (SIZE, SIZE), base)
    d = ImageDraw.Draw(bg)
    if kind == "studio":
        for y in range(SIZE):
            d.line([(0, y), (SIZE, y)], fill=mix(base, shade(base, 0.93), y / SIZE))
    elif kind == "wood":
        for y in range(0, SIZE, 3):
            tone = shade(base, 0.86 + 0.14 * math.sin(y / 11 + rnd.random()))
            d.line([(0, y), (SIZE, y)], fill=tone, width=3)
    elif kind == "noise":
        noise = Image.effect_noise((SIZE, SIZE), 28).convert("RGB")
        bg = Image.blend(bg, Image.composite(noise, bg, Image.new("L", (SIZE, SIZE), 80)), 0.5)
    return bg


def compose(layer: Image.Image, bg: Image.Image, scale=1.0, angle=0.0, offset=(0, 0), shadow=True) -> Image.Image:
    obj = layer
    if scale != 1.0:
        obj = obj.resize((int(SIZE * scale), int(SIZE * scale)), Image.Resampling.LANCZOS)
    if angle:
        obj = obj.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
    canvas = bg.convert("RGBA")
    x = (SIZE - obj.width) // 2 + offset[0]
    y = (SIZE - obj.height) // 2 + offset[1]
    if shadow:
        alpha = obj.split()[-1]
        bbox = alpha.getbbox()
        if bbox:
            sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
            sd = ImageDraw.Draw(sh)
            cx = x + (bbox[0] + bbox[2]) / 2
            by = y + bbox[3]
            half = (bbox[2] - bbox[0]) * 0.42
            sd.ellipse([cx - half, by - 14, cx + half, by + 12], fill=(0, 0, 0, 70))
            canvas = Image.alpha_composite(canvas, sh.filter(ImageFilter.GaussianBlur(12)))
    canvas.paste(obj, (x, y), obj)  # paste clips safely when the object overflows the frame
    return canvas.convert("RGB")


L_CODES = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"]
PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLG", "LGLGLG", "LGLGGL", "LGGLGL"]


def ean13_bits(code: str) -> str:
    r_codes = ["".join("1" if b == "0" else "0" for b in c) for c in L_CODES]
    g_codes = [c[::-1] for c in r_codes]
    digits = [int(c) for c in code]
    bits = "101"
    for i, p in enumerate(PARITY[digits[0]]):
        bits += (L_CODES if p == "L" else g_codes)[digits[1 + i]]
    bits += "01010"
    for d in digits[7:]:
        bits += r_codes[d]
    return bits + "101"


def barcode_label(code: str, title: str, brand: str) -> Image.Image:
    img = background("wood", (196, 160, 120), seed=3)
    label = Image.new("RGB", (460, 330), (255, 255, 255))
    d = ImageDraw.Draw(label)
    d.text((26, 20), brand.upper(), fill=(30, 30, 30), font=font(22))
    d.text((26, 52), title, fill=(70, 70, 70), font=font(17))
    module, x0, y0 = 4, 40, 96
    for i, bit in enumerate(ean13_bits(code)):
        if bit == "1":
            d.rectangle([x0 + i * module, y0, x0 + (i + 1) * module - 1, y0 + 170], fill=(0, 0, 0))
    d.text((x0 + 4, y0 + 178), f"{code[0]}  {code[1:7]}  {code[7:]}", fill=(0, 0, 0), font=font(22))
    label = label.rotate(2.5, expand=True, fillcolor=(196, 160, 120), resample=Image.Resampling.BICUBIC)
    img.paste(label, ((SIZE - label.width) // 2, (SIZE - label.height) // 2))
    return img


def main():
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    SAMPLE_DIR.mkdir(parents=True, exist_ok=True)
    SAMPLE_MANIFEST.parent.mkdir(parents=True, exist_ok=True)

    brands = sorted({line["brand"] for line in LINES})
    products, layers = [], {}
    seq = 0
    for li, line in enumerate(LINES):
        for vi, (variant, primary, accent) in enumerate(line["variants"]):
            seq += 1
            name = f"{line['brand']} {line['line']} — {variant}"
            slug = slugify(f"{line['brand']} {line['line']} {variant}")
            layer = product_layer(line["shape"], primary, accent, line["brand"])
            layers[slug] = (line, layer)
            img = compose(layer, background("studio", BACKGROUNDS[(li + vi) % len(BACKGROUNDS)]))
            img.save(IMG_DIR / f"{slug}.jpg", quality=90, optimize=True)
            barcode = ean13(f"2{li + 1:02d}{vi + 1:02d}{seq:07d}"[:12])
            price = round(line["price"] * (1 + 0.04 * vi) - 0.01, 2)
            products.append({
                "name": name,
                "slug": slug,
                "brand": line["brand"],
                "category": line["category"],
                "description": f"{line['desc']} Finished in {variant.lower()}.",
                "price": price,
                "compareAtPrice": round(price * 1.18, 2) if vi == 0 else None,
                "currency": "USD",
                "sku": f"{line['brand'][:3].upper()}-{line['shape'][:3].upper()}-{vi + 1:02d}{li + 1:02d}",
                "modelNumber": f"{line['brand'][:2].upper()}{100 + li * 10 + vi}",
                "barcode": barcode,
                "tags": [line["shape"], variant.lower(), line["category"].lower(), line["brand"].lower()],
                "attributes": [{"name": "Colour", "value": variant}, {"name": "Material", "value": line["material"]}],
                "image": f"images/{slug}.jpg",
            })

    (SEED_DIR / "catalog.json").write_text(json.dumps({
        "brands": [{"name": b, "slug": slugify(b)} for b in brands],
        "categories": CATEGORIES,
        "products": products,
    }, indent=2, ensure_ascii=False))

    def bslug(name):
        return next(p for p in products if p["name"].startswith(name))["slug"]

    samples = []

    def add_sample(file, title, hint, img, expected=None):
        img.save(SAMPLE_DIR / file, quality=88, optimize=True)
        samples.append({"file": f"/samples/{file}", "title": title, "hint": hint, "expected": expected})

    s = bslug("Strider Run Pro — Crimson")
    add_sample("sneaker-street.jpg", "Sneaker on concrete", "Rotated, textured background",
               compose(layers[s][1], background("noise", (120, 124, 130), 1), scale=0.82, angle=-9, offset=(10, 20)), s)
    s = bslug("Sonora Studio ANC Headphones — Midnight")
    img = compose(layers[s][1], background("studio", (226, 222, 214)), scale=0.9, offset=(-30, 10))
    add_sample("headphones-desk.jpg", "Headphones, low light", "Darker and slightly blurred",
               ImageEnhance.Brightness(img.filter(ImageFilter.GaussianBlur(1.2))).enhance(0.78), s)
    s = bslug("HydroPeak Insulated Bottle 750ml — Forest")
    add_sample("bottle-table.jpg", "Bottle on a wooden table", "Warm background, tilted",
               compose(layers[s][1], background("wood", (170, 120, 80), 2), scale=0.86, angle=6), s)
    s = bslug("Pulsewear Active Smartwatch — Silver")
    zoom = compose(layers[s][1], background("studio", (232, 236, 240)), scale=1.22, offset=(0, -12))
    add_sample("watch-closeup.jpg", "Smartwatch close-up", "Tightly cropped, higher contrast",
               ImageEnhance.Contrast(zoom).enhance(1.25), s)
    s = bslug("Trailhaus Commuter Pack 22L — Navy")
    add_sample("backpack-park.jpg", "Backpack outdoors", "Green background, off-centre",
               compose(layers[s][1], background("noise", (92, 128, 84), 4), scale=0.78, offset=(60, 30)), s)
    s = bslug("Framewise M20 Mirrorless Camera — Classic Black")
    add_sample("camera-small.jpg", "Camera, far away", "Small object in a large frame",
               compose(layers[s][1], background("studio", (214, 218, 224)), scale=0.55, angle=4, offset=(-80, 60)), s)
    bottle = next(p for p in products if p["name"].startswith("HydroPeak Insulated Bottle 750ml — Glacier"))
    add_sample("barcode-label.jpg", "Barcode label", "EAN-13 shelf label",
               barcode_label(bottle["barcode"], bottle["name"], bottle["brand"]), bottle["slug"])
    lamp = product_layer("lamp", (71, 85, 105), (250, 204, 21), "")
    add_sample("unknown-lamp.jpg", "Desk lamp (not in catalogue)", "Shows how unknown items are handled",
               compose(lamp, background("studio", (240, 240, 236))), None)

    SAMPLE_MANIFEST.write_text(json.dumps(samples, indent=2))
    print(f"Wrote {len(products)} products, {len(samples)} samples")


if __name__ == "__main__":
    main()
