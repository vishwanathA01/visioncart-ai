# Deployment: Vercel + Render

## Vercel frontend
- Root directory: `frontend`
- Build command: `npm run build`
- Output directory: `dist`
- Environment: `VITE_API_URL`, `VITE_AI_URL` (only if the browser directly needs AI health; production inference should normally go through Express).

## Render Node API
- Root directory: `backend`
- Build command: `npm install`
- Start command: `npm start`
- Environment: `NODE_ENV`, `PORT`, `MONGODB_URI`, `FRONTEND_URL`, JWT secrets, Cloudinary credentials, `AI_SERVICE_URL`, `AI_SERVICE_SECRET`.

## Render Python AI
- Root directory: `ai-service`
- Build command: `pip install -r requirements.txt`
- Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Environment: `ENVIRONMENT`, `AI_SERVICE_SECRET`, model configuration.

## Production notes
- Use separate service URLs and health checks.
- Restrict CORS to approved frontend origins.
- Do not expose the internal AI service publicly without authentication or network controls.
- Configure MongoDB Atlas IP access and least-privilege credentials.
- Use persistent object storage; do not rely on Render local disk for uploaded images.
- CPU-only Render instances may be insufficient for large vision models. Benchmark and choose a suitable inference host/instance.
