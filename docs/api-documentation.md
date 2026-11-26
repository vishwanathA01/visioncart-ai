# API reference

Base URL: `/api/v1`. Responses use `{ success, data, meta? }`, and errors use `{ success: false, message, errors? }`.

Authentication works in one of two ways:
- `Authorization: Bearer <accessToken>` (from login, register or refresh), or
- `x-api-key: vc_<prefix>_<secret>`, on endpoints that list an API-key scope below.

## Health
- `GET /health`: backend, database, AI service, AI vision provider/model (`visionAI`), queue and index stats

## Auth
- `POST /auth/register` `{ name, email, password, company?, accountType: user|business }`. The first account on an empty database becomes admin.
- `POST /auth/login` `{ email, password }` returns `{ user, accessToken }` and sets an httpOnly refresh cookie.
- `POST /auth/refresh` rotates the refresh cookie and returns a new access token. Returns `data: null` when there is no session.
- `POST /auth/logout`
- `GET /auth/me` · `PATCH /auth/me` `{ name?, company?, preferences? }`
- `POST /auth/change-password` `{ currentPassword, newPassword }` revokes all other sessions.
- `GET /auth/sessions` · `DELETE /auth/sessions/:id`

## Recognition
- `POST /recognition/identify` (scope `recognition:write`): multipart `image`, plus `topK`, `useAI`. Returns 202 with a job. `?wait=true` blocks for up to 30 s and returns the finished job.
- `POST /recognition/batch`: multipart `images` (up to 10). Returns the jobs and a `batchId`.
- `GET /recognition/jobs/:id` (`recognition:read`): job status, image analysis, AI vision result (`ai`), and ranked results with `signals` and `reasons`.
- `GET /recognition/jobs/:id/events` (`recognition:read`): Server-Sent Events progress stream.
- `GET /recognition/history` (`recognition:read`): `status`, `matched`, `batchId`, `scope=all` (admin only), `page`, `limit`.
- `POST /recognition/jobs/:id/feedback` `{ verdict: correct|incorrect|partial, productId?, note? }`. A confirmed product is added to the visual index.
- `POST /recognition/jobs/:id/retry` · `DELETE /recognition/jobs/:id`

## Live recognition (signed-in users; nothing is stored)
- `POST /live/frame`: multipart `frame` (a JPEG, about 512 px). Returns the object bbox, colours, quality, barcode, a perceptual hash and the top 3 catalogue matches. Takes about 30 ms. Limited to 480 requests per minute.
- `POST /live/identify`: multipart `frame`. The AI vision model names the object, and that is fused with the catalogue matches. Limited to 30 requests per minute because each call is billed.

## Products (scope `products:read` for GET)
- `GET /products`: `q, category, brand, color, tags, minPrice, maxPrice, status, sort (relevance|popular|newest|price_asc|price_desc|name), page, limit`. Returns items, `meta` and `facets`.
- `GET /products/:idOrSlug` · `GET /products/:idOrSlug/similar?limit=`
- `GET /products/barcode/:code`
- `GET /products/saved` · `POST /products/:id/save` · `DELETE /products/:id/save`
- `POST /products` (business/admin): multipart fields plus `images[]`. Returns the product and duplicate `warnings`.
- `PATCH /products/:id` (owner or admin): multipart fields, new `images[]`, `removeImages`.
- `DELETE /products/:id` (owner or admin)
- `GET /products/export.csv` (business/admin)

## Catalogue
- `GET /catalog/brands` · `GET /catalog/categories` (with product counts)
- `POST /catalog/brands` · `POST /catalog/categories` (business/admin)

## Search (scope `search:read`)
- `GET /search/suggest?q=`: products, brands and categories
- `GET /search/color?hex=%23d01f2f&limit=`: CIELAB ΔE ranking
- `POST /search/visual`: multipart `image`. Synchronous; nothing is persisted.

## Insights
- `GET /insights/overview`: the current user's scan stats, 14-day series, recent jobs and trending products

## API keys (signed-in users)
- `GET /keys` · `POST /keys` `{ name, scopes[], quotaMonthly?, expiresInDays? }` (the plaintext key is returned once) · `DELETE /keys/:id`

## Admin
- `GET /admin/dashboard?days=7..90`
- `GET /admin/users` · `PATCH /admin/users/:id` `{ role?, status? }`
- `GET /admin/audit?action=&page=`
- `GET /admin/system`
- `POST /admin/reindex` · `GET /admin/reindex`

## Internal AI service (FastAPI, `X-Service-Secret` header)
- `GET /health` (public)
- `GET /api/v1/models`
- `POST /api/v1/analyze?barcode=true`: raw image bytes. Returns the embedding, object bbox, colours, quality, perceptual hash and barcode.
- `POST /api/v1/embed`: raw image bytes. Returns the embedding only.
- `POST /api/v1/resize?max_side=1568`: returns a JPEG
- `POST /api/v1/similarity` `{ query, candidates, top_k }`
