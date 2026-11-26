import hmac
import os
import time
from datetime import datetime, timezone

import numpy as np
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from . import vision

load_dotenv()

SERVICE_SECRET = os.getenv("AI_SERVICE_SECRET", "")
ENVIRONMENT = os.getenv("ENVIRONMENT", "development")
STARTED_AT = time.time()
STATS = {"analyze": 0, "embed": 0, "errors": 0, "total_ms": 0.0}

app = FastAPI(
    title="VisionCart AI Engine",
    description="Product recognition engine: visual embeddings, object localisation, colour, quality and barcode analysis.",
    version="2.0.0",
)


def require_service_secret(x_service_secret: str | None = Header(default=None)):
    """Internal endpoints are protected by a shared secret when one is configured."""
    if not SERVICE_SECRET:
        if ENVIRONMENT == "production":
            raise HTTPException(status_code=503, detail="AI_SERVICE_SECRET must be configured in production")
        return
    if not x_service_secret or not hmac.compare_digest(x_service_secret, SERVICE_SECRET):
        raise HTTPException(status_code=401, detail="Invalid service credentials")


async def _read_image(request: Request) -> bytes:
    body = await request.body()
    if not body:
        raise HTTPException(status_code=400, detail="Send the image bytes as the request body")
    return body


async def _run(fn, *args):
    started = time.perf_counter()
    try:
        return await run_in_threadpool(fn, *args)
    except vision.ImageError as exc:
        STATS["errors"] += 1
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        STATS["total_ms"] += (time.perf_counter() - started) * 1000


@app.get("/")
async def root():
    return {"success": True, "service": "VisionCart AI Engine", "version": app.version, "docs": "/docs"}


@app.get("/health")
async def health():
    calls = STATS["analyze"] + STATS["embed"]
    return {
        "success": True,
        "status": "healthy",
        "service": "visioncart-ai",
        "version": app.version,
        "model": vision.MODEL_VERSION,
        "uptimeSeconds": round(time.time() - STARTED_AT),
        "requests": calls,
        "avgLatencyMs": round(STATS["total_ms"] / calls, 1) if calls else None,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/v1/models", dependencies=[Depends(require_service_secret)])
async def models():
    return {
        "success": True,
        "active": vision.MODEL_VERSION,
        "models": [
            {"name": vision.MODEL_VERSION, "purpose": "Visual product embedding (colour, spatial colour, HOG, LBP, silhouette)",
             "dimensions": vision.EMBEDDING_DIM, "status": "active"},
            {"name": "saliency-localizer-v1", "purpose": "Foreground object localisation", "status": "active"},
            {"name": "kmeans-lab-palette", "purpose": "Dominant colour extraction in CIELAB", "status": "active"},
            {"name": "ean-upc-decoder", "purpose": "EAN-13 / UPC-A / EAN-8 barcode decoding", "status": "active"},
            {"name": "dhash-64", "purpose": "Perceptual hash for near-duplicate detection", "status": "active"},
        ],
    }


@app.post("/api/v1/analyze", dependencies=[Depends(require_service_secret)])
async def analyze(request: Request, barcode: bool = Query(True)):
    data = await _read_image(request)
    result = await _run(vision.analyze, data, barcode)
    STATS["analyze"] += 1
    return {"success": True, **result}


@app.post("/api/v1/embed", dependencies=[Depends(require_service_secret)])
async def embed(request: Request):
    data = await _read_image(request)
    result = await _run(vision.embed, data)
    STATS["embed"] += 1
    return {"success": True, **result}


@app.post("/api/v1/resize", dependencies=[Depends(require_service_secret)])
async def resize(request: Request, max_side: int = Query(1568, ge=64, le=4096), quality: int = Query(85, ge=40, le=95)):
    data = await _read_image(request)
    return Response(content=await _run(vision.resize_jpeg, data, max_side, quality), media_type="image/jpeg")


class SimilarityRequest(BaseModel):
    query: list[float] = Field(min_length=1)
    candidates: list[list[float]] = Field(min_length=1)
    top_k: int = Field(default=10, ge=1, le=1000)


@app.post("/api/v1/similarity", dependencies=[Depends(require_service_secret)])
async def similarity(payload: SimilarityRequest):
    q = np.asarray(payload.query, np.float32)
    c = np.asarray(payload.candidates, np.float32)
    if c.ndim != 2 or c.shape[1] != q.shape[0]:
        raise HTTPException(status_code=422, detail="All candidate vectors must match the query dimension")
    q /= np.linalg.norm(q) + 1e-12
    c /= np.linalg.norm(c, axis=1, keepdims=True) + 1e-12
    scores = c @ q
    order = np.argsort(-scores)[: payload.top_k]
    return {"success": True, "results": [{"index": int(i), "similarity": round(float(scores[i]), 6)} for i in order]}
