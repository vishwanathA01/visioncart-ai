# AI Model Strategy

Recommended pipeline:
- Object detection: Ultralytics YOLO family, selected after licensing and benchmark review.
- Image embeddings: OpenCLIP or SigLIP; pin model and preprocessing versions.
- OCR: PaddleOCR for visible text and model identifiers.
- Classification: EfficientNet or ConvNeXt for domain-specific attributes.
- Barcode: ZXing or pyzbar-compatible decoder.

## Matching signals
Combine visual similarity, category agreement, OCR brand/model evidence, and barcode/identifier evidence. Calibrate ranking scores on a labelled validation set. Do not present raw cosine similarity as a probability.

## Evaluation
Track top-1/top-5 retrieval accuracy, precision/recall for detection, OCR character error rate, latency percentiles, and failure rates. Split train/validation/test by product identity to avoid image leakage.
