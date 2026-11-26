# VisionCart AI Architecture

## Service boundaries
1. React/Vite frontend: presentation, upload UX, dashboard and search experience.
2. Express backend: identity, product catalogue, API orchestration, permissions and audit trail.
3. FastAPI AI service: image preprocessing, object detection, OCR, embeddings and ranking.
4. MongoDB Atlas: application records and vector search.
5. Cloudinary: product and user-uploaded image assets.

## Recognition flow
Image upload -> validation -> object detection -> crop extraction -> visual embedding + OCR/barcode -> vector retrieval -> candidate ranking -> result persistence -> UI response.

## Reliability
Use asynchronous jobs for inference. Persist job state (`queued`, `processing`, `completed`, `failed`), retry transient failures, and record model/version metadata with every result. Keep AI service private behind service-to-service authentication.
