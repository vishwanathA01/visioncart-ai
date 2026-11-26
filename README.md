# VisionCart AI

Identify any product from a photo. VisionCart localises the product in an image, extracts a visual embedding, reads barcodes and (optionally) asks Gemini 3.5 Flash-Lite to read brands and printed text, then fuses those signals into one calibrated match score against your catalogue.

## Features

**Recognition**
- Visual product matching: a 527-dimension embedding built from colour, spatial colour, gradient (HOG), texture (LBP) and silhouette descriptors. It runs in about 50 ms on a CPU, with no model downloads.
- Object localisation: the product is found and cropped before matching, and the frontend draws the detected box.
- EAN-13 / UPC-A / EAN-8 barcode decoding in pure numpy. An exact barcode match outranks everything else.
- Optional AI vision with Google Gemini 3.5 Flash-Lite, which reads brand, model number and packaging text and returns schema-validated JSON. Its findings are fused into the score. Claude can be selected instead with `VISION_PROVIDER=claude`.
- Calibrated confidence. Scores are normalised against the catalogue's own similarity distribution, so raw cosine similarity is never shown as a probability. Results come labelled high, medium or low, with a per-signal breakdown and the reasons behind it.
- Async job queue with retries, plus live progress over Server-Sent Events. Batch scans take up to 10 images.
- Feedback learning. A confirmed scan is added to the visual index, so similar photos match better next time.
- Image quality scoring (sharpness, exposure, contrast, resolution) with actionable warnings, dominant-colour extraction in CIELAB, and perceptual-hash near-duplicate detection.

**Live recognition**
- Live scan: point the camera at anything and predictions update continuously, at about 5 frames per second and about 30 ms per frame, with no photo needed. A tracking box follows the object, catalogue matches are smoothed across frames, barcodes are read live, and "Save scan" turns the current view into a full scan.
- Any object: Gemini names whatever is in view (products, food, plants, gadgets…). It is called only when the scene changes and the camera holds still, so a steady view never triggers repeat calls. Items that aren't in the catalogue get "Shop online" and "Learn more" links.
- Frames are analysed in memory and never stored.

**Product**
- Upload scanner with drag-and-drop, clipboard paste, batch upload (up to 10 images) and a sample tray.
- Catalogue with full-text search, faceted filters (category, brand, colour, price), sorting, product CRUD with multi-image upload, duplicate warnings and CSV export.
- Visual discovery: shop by colour (perceptual ΔE ranking) and search by image.
- "Visually similar" recommendations on every product, plus saved products.
- ⌘K command palette, dark and light themes, a responsive mobile layout, and lazy-loaded routes.

**Platform**
- Auth with short-lived JWTs and rotating httpOnly refresh tokens. Replaying a stolen token revokes the whole session chain.
- Roles (user / business / admin), session management, and password change that signs out other sessions.
- Developer API: scoped, hashed API keys with monthly quotas and usage metering, plus `?wait=true` synchronous recognition.
- Admin console: analytics dashboard, user management, audit log (including failed logins) and system health, with a one-click catalogue re-index.
- Security: magic-byte upload validation, rate limits, Helmet, shared-secret protection for the internal AI service, and CSV formula-injection guards.

## Architecture

| Service | Stack | Port |
|---|---|---|
| `frontend/` | React 18 + Vite + Zustand | 5173 (proxies `/api` and `/uploads` to the backend) |
| `backend/` | Express + MongoDB (Mongoose) | 5300 |
| `ai-service/` | FastAPI + numpy + Pillow | 8000 |

The browser talks only to the backend. The backend calls the AI service using a shared secret (`AI_SERVICE_SECRET`), and calls Gemini when AI vision is enabled.

> Port 5300 is used because macOS reserves port 5000 for AirPlay Receiver.

## Quick start

Requirements: Node 20+, Python 3.11+, and MongoDB running locally (`brew services start mongodb-community`) or a `MONGODB_URI`.

```bash
# 1. Install dependencies
npm install
npm --prefix backend install
npm --prefix frontend install
python3 -m venv ai-service/venv
ai-service/venv/bin/pip install -r ai-service/requirements.txt

# 2. Configure (then edit the secrets)
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
cp ai-service/.env.example ai-service/.env   # AI_SERVICE_SECRET must match backend/.env

# 3. Run all three services
npm run dev

# 4. In another terminal, load the demo catalogue, accounts and sample scans
npm run seed          # idempotent; use `npm run seed:reset` to start fresh
```

Open http://localhost:5173 and sign in with a demo account:

| Role | Email | Password |
|---|---|---|
| Admin | admin@visioncart.ai | Admin@12345 |
| Business | business@visioncart.ai | Business@12345 |
| Shopper | demo@visioncart.ai | Demo@12345 |

On a fresh database without seeding, the first account to register becomes the admin.

### Enable Gemini AI vision (optional)

1. Create an API key at https://aistudio.google.com/apikey.
2. Put it in `backend/.env` as `GEMINI_API_KEY=...`.
3. Restart the backend.

The relevant settings in `backend/.env`:

| Variable | Default | Meaning |
|---|---|---|
| `VISION_PROVIDER` | `gemini` | `gemini`, `claude` or `off` |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Any Gemini model ID that accepts images |
| `GEMINI_THINKING_LEVEL` | `minimal` | `minimal`, `low`, `medium` or `high`. Minimal is fastest and fine for reading labels. |

Requests are sent with `store: false`, so Google doesn't keep them for later retrieval. Each scan with AI assist makes one Gemini API call, which is billed to your Google account. Without a key, scans still work using visual matching, barcodes and colour. To use Claude instead, set `VISION_PROVIDER=claude` and `ANTHROPIC_API_KEY`.

## Useful scripts

| Command | What it does |
|---|---|
| `npm run dev` | AI service, API and web app together |
| `npm run seed` / `npm run seed:reset` | Demo data (reset wipes VisionCart collections and uploads) |
| `npm run generate:catalog` | Regenerate the demo product images and sample photos |
| `npm run build` | Production build of the frontend |

## Demo data

The demo brands and products are fictional, and their images are generated by `ai-service/scripts/generate_catalog.py`. Barcodes use the GS1 200–299 range (restricted circulation), so they never collide with real products. The scanner's sample tray contains real-world variants (rotated, darker, cropped, on textured backgrounds), a barcode label, and one item that is deliberately not in the catalogue.

## Deployment (Vercel)

The app runs as three Vercel projects, each deployed from its own folder:

| Project | Folder | What it is | Production URL |
|---|---|---|---|
| `visioncart` | `frontend/` | Static Vite build. `vercel.json` rewrites `/api/*` and `/uploads/*` to the API, so cookies stay first-party | https://visioncart-pi.vercel.app |
| `visioncart-api` | `backend/` | Express as one serverless function (`api/index.js`) | https://visioncart-api-blush.vercel.app |
| `visioncart-vision` | `ai-service/` | FastAPI as a Python function (`api/index.py`) | https://visioncart-vision.vercel.app |

To deploy, run `npx vercel deploy --prod` inside each folder.

**API environment variables:**
- `NODE_ENV=production`
- `MONGODB_URI`: MongoDB Atlas, which must allow `0.0.0.0/0`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`
- `AI_SERVICE_URL`, `AI_SERVICE_SECRET`
- `FRONTEND_URL`
- `VISION_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_THINKING_LEVEL`
- `BLOB_READ_WRITE_TOKEN`: added automatically when a Vercel Blob store is connected; product and scan images are stored there

**Vision environment variables:** `ENVIRONMENT=production` and the same `AI_SERVICE_SECRET` as the API.

**Seeding production:** run the seed locally with production settings:
```bash
NODE_ENV=production MONGODB_URI=... BLOB_READ_WRITE_TOKEN=... AI_SERVICE_URL=https://visioncart-vision.vercel.app AI_SERVICE_SECRET=... npm run seed
```
Generated account passwords are written to `.logs/production-accounts.txt`, which is gitignored.

**Serverless notes:**
- Scans keep running after the response via `waitUntil`.
- Live progress also polls MongoDB, so it works across instances.
- Interrupted jobs are marked failed after 2 minutes.
- Uploads are downscaled in the browser to stay under Vercel's 4.5 MB request limit.

See `docs/` for architecture, the API reference, security and deployment notes.
