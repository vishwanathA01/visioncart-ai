# Render
Create two independent web services:
- Node service rooted at `backend/`, start command `npm start`.
- Python service rooted at `ai-service/`, start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.

Set service environment variables in Render. Never commit production secrets.