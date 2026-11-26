import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, Barcode, Bot, Camera, CircleCheck, CircleX, Clock, Crosshair, ExternalLink, Layers, PackagePlus, RefreshCw, Search, Sparkles, ThumbsDown, ThumbsUp, Trash2, TriangleAlert } from "lucide-react";
import api, { assetUrl, errorMessage, watchJob } from "../lib/api";
import { useDebounced } from "../hooks/useFetch";
import { dateTime, modelLabel, money, ms, pct } from "../lib/format";
import { hasRole, useAuth } from "../store/auth";
import { toast } from "../store/ui";
import Modal from "../components/Modal";
import ProductForm from "../components/ProductForm";
import { Alert, Badge, ConfidenceBadge, Empty, ScoreRing, Skeleton, Spinner, StatusBadge } from "../components/ui";

const STAGES = [
  { key: "queued", label: "Queued", icon: Clock },
  { key: "analyzing", label: "Localising & extracting features", icon: Crosshair },
  { key: "identifying", label: "AI vision identification", icon: Bot, ai: true },
  { key: "matching", label: "Ranking catalogue candidates", icon: Layers },
  { key: "completed", label: "Done", icon: Sparkles },
];

function Progress({ live, aiEnabled }) {
  const stages = STAGES.filter((s) => !s.ai || aiEnabled);
  const current = stages.findIndex((s) => s.key === live.stage);
  return (
    <div className="card card-pad stack">
      <div className="row-between"><h3 style={{ fontSize: 15 }}>Recognising…</h3><span className="tabular subtle">{live.progress || 0}%</span></div>
      <div className="progress"><div style={{ width: `${Math.max(4, live.progress || 0)}%` }} /></div>
      <div className="pipeline">
        {stages.map((s, i) => {
          const Icon = s.icon;
          const state = i < current ? "done" : i === current ? "active" : "";
          return (
            <div key={s.key} className={`pipeline-step ${state}`}>
              <span className="step-icon">{state === "active" ? <Spinner size={14} /> : state === "done" ? <CircleCheck size={15} /> : <Icon size={15} />}</span>
              {s.label}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const searchUrl = (q, shop) => `https://www.google.com/search?${shop ? "tbm=shop&" : ""}q=${encodeURIComponent(q)}`;

const SIGNALS = [
  { key: "visual", label: "Visual" },
  { key: "text", label: "AI text" },
  { key: "barcode", label: "Barcode" },
  { key: "duplicate", label: "Duplicate" },
];

function MatchCard({ result, top, onConfirm }) {
  const p = result.product;
  if (!p) return null;
  return (
    <div className={`match-card ${top ? "top" : ""}`}>
      <Link to={`/catalog/${p.slug}`}><img src={assetUrl(p.images?.[0]?.url)} alt={p.name} /></Link>
      <div style={{ minWidth: 0 }}>
        <div className="row wrap" style={{ gap: 6, marginBottom: 4 }}>
          <Badge>#{result.rank}</Badge>
          <ConfidenceBadge value={result.confidence} />
          {result.signals?.barcode ? <Badge tone="info"><Barcode size={11} /> Barcode</Badge> : null}
        </div>
        <Link to={`/catalog/${p.slug}`} style={{ fontWeight: 700, fontSize: top ? 16 : 14 }} className="truncate" title={p.name}>{p.name}</Link>
        <div className="subtle" style={{ fontSize: 12.5 }}>{p.brandName} · {p.categoryName} · <strong style={{ color: "var(--text)" }}>{money(p.price, p.currency)}</strong></div>
        {top && (
          <div className="signals">
            {SIGNALS.filter((s) => s.key === "visual" || result.signals?.[s.key] > 0).map((s) => (
              <div key={s.key} className="signal">
                <span>{s.label}</span>
                <div className="meter"><div style={{ width: `${(result.signals?.[s.key] || 0) * 100}%` }} /></div>
                <span className="tabular" style={{ textAlign: "right", color: "var(--text-2)" }}>{pct(result.signals?.[s.key])}</span>
              </div>
            ))}
          </div>
        )}
        {top && result.reasons?.length > 0 && (
          <ul style={{ margin: "10px 0 0", paddingLeft: 18, color: "var(--text-2)", fontSize: 12.5 }}>
            {result.reasons.map((r) => <li key={r}>{r}</li>)}
          </ul>
        )}
      </div>
      <div style={{ display: "grid", justifyItems: "center", gap: 8 }}>
        <ScoreRing score={result.score} size={top ? 84 : 62} />
        {!top && onConfirm && <button className="btn btn-ghost btn-sm" onClick={() => onConfirm(p)}>This one</button>}
      </div>
    </div>
  );
}

function ProductPicker({ open, onClose, onPick }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState([]);
  const debounced = useDebounced(q, 200);
  useEffect(() => {
    if (!open) return;
    api.get("/products", { params: { q: debounced || undefined, limit: 8 } }).then(({ data }) => setItems(data.data)).catch(() => {});
  }, [debounced, open]);
  return (
    <Modal open={open} onClose={onClose} title="Which product is it?">
      <div className="stack">
        <div className="input-icon"><Search size={16} /><input className="input" autoFocus placeholder="Search the catalogue" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="recent-list">
          {items.map((p) => (
            <button key={p._id} className="recent-item" style={{ border: 0, background: "none", textAlign: "left", cursor: "pointer" }} onClick={() => onPick(p)}>
              <img src={assetUrl(p.images?.[0]?.url)} alt="" />
              <div style={{ minWidth: 0 }}><div className="truncate" style={{ fontWeight: 600 }}>{p.name}</div><div className="subtle" style={{ fontSize: 12 }}>{p.brandName}</div></div>
              <span className="subtle">{money(p.price, p.currency)}</span>
            </button>
          ))}
          {!items.length && <p className="subtle">No products found.</p>}
        </div>
      </div>
    </Modal>
  );
}

export default function ScanResult() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const visionAI = useOutletContext()?.health?.visionAI;
  const [job, setJob] = useState(null);
  const [live, setLive] = useState({ stage: "queued", progress: 3 });
  const [error, setError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [scanFile, setScanFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const stopRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/recognition/jobs/${id}`);
      setJob(data.data);
      return data.data;
    } catch (err) {
      setError(errorMessage(err));
      return null;
    }
  }, [id]);

  const follow = useCallback(() => {
    stopRef.current?.();
    stopRef.current = watchJob(id, (evt) => {
      setLive((prev) => ({ ...prev, ...evt }));
      if (evt.status === "completed" || evt.status === "failed") load();
    });
  }, [id, load]);

  useEffect(() => {
    let active = true;
    load().then((j) => { if (active && j && j.status !== "completed" && j.status !== "failed") follow(); });
    return () => { active = false; stopRef.current?.(); };
  }, [load, follow]);

  async function sendFeedback(verdict, product) {
    setBusy(true);
    try {
      const { data } = await api.post(`/recognition/jobs/${id}/feedback`, { verdict, productId: product?._id });
      setJob(data.data);
      toast.success(data.learned ? "VisionCart learned from this scan" : "Feedback saved", data.message);
    } catch (err) {
      toast.error("Could not save feedback", errorMessage(err));
    } finally {
      setBusy(false);
      setPickerOpen(false);
    }
  }

  async function retry() {
    try {
      await api.post(`/recognition/jobs/${id}/retry`);
      setJob((j) => ({ ...j, status: "queued", results: [] }));
      setLive({ stage: "queued", progress: 3 });
      follow();
    } catch (err) {
      toast.error("Retry failed", errorMessage(err));
    }
  }

  async function remove() {
    if (!window.confirm("Delete this scan and its image?")) return;
    try {
      await api.delete(`/recognition/jobs/${id}`);
      toast.success("Scan deleted");
      navigate("/history");
    } catch (err) {
      toast.error("Delete failed", errorMessage(err));
    }
  }

  async function openCreateFromScan() {
    try {
      const blob = await fetch(assetUrl(job.image.url)).then((r) => r.blob());
      setScanFile(new File([blob], job.image.filename || "scan.jpg", { type: blob.type || "image/jpeg" }));
    } catch {
      setScanFile(null);
    }
    setFormOpen(true);
  }

  if (error) return <Empty icon={TriangleAlert} title="Scan unavailable" action={<Link to="/history" className="btn btn-secondary">Back to history</Link>}>{error}</Empty>;
  if (!job) return <div className="grid grid-2"><Skeleton height={420} /><Skeleton height={420} /></div>;

  const running = job.status === "queued" || job.status === "processing";
  const preview = location.state?.preview || assetUrl(job.image?.url);
  const bbox = job.analysis?.objectFound ? job.analysis.bbox : null;
  const [top, ...rest] = job.results || [];
  const matched = top && top.score >= 0.45;
  const ai = job.ai || {};
  const canCreate = hasRole(user, "admin", "business");
  const identified = job.status === "completed" && ai.status === "completed" && Boolean(ai.productName);
  const aiQuery = [ai.brand, ai.productName].filter(Boolean).join(" ");

  return (
    <>
      <div className="page-header">
        <div>
          <button className="btn btn-ghost btn-sm" style={{ marginLeft: -10, marginBottom: 6 }} onClick={() => navigate(-1)}><ArrowLeft size={15} /> Back</button>
          <h1>{running ? "Identifying…" : matched ? top.product?.name : identified ? ai.productName : job.status === "failed" ? "Scan failed" : "No confident match"}</h1>
          <p className="row wrap" style={{ gap: 8 }}>
            <StatusBadge status={job.status} />
            <span>{dateTime(job.createdAt)}</span>
            {job.timings?.totalMs != null && <span>· {ms(job.timings.totalMs)} total</span>}
            {job.channel !== "web" && <Badge tone="info">{job.channel}</Badge>}
          </p>
        </div>
        <div className="actions">
          <button className="btn btn-primary" onClick={() => navigate("/scan")}><Camera size={16} /> New scan</button>
          {!running && <button className="btn btn-secondary" onClick={retry}><RefreshCw size={15} /> Re-run</button>}
          {!running && <button className="btn btn-ghost btn-icon" onClick={remove} aria-label="Delete scan"><Trash2 size={16} /></button>}
        </div>
      </div>

      <div className="result-hero" style={{ marginBottom: 20 }}>
        <div className="stack">
          <div className="preview-stage">
            <div className="preview-frame">
              <img src={preview} alt="Scanned product" />
              {running && <div className="scan-overlay" />}
              {bbox && !running && (
                <div className="bbox" style={{ left: `${bbox[0] * 100}%`, top: `${bbox[1] * 100}%`, width: `${bbox[2] * 100}%`, height: `${bbox[3] * 100}%` }}>
                  <span className="bbox-label">{matched ? top.product?.brandName || "Product" : "Detected object"}</span>
                </div>
              )}
            </div>
          </div>
          {job.analysis?.colors?.length > 0 && (
            <div className="card card-pad">
              <div className="card-head"><div><h3>Colour palette</h3><p>Dominant colours of the detected object (CIELAB k-means)</p></div></div>
              <div className="palette-row">{job.analysis.colors.map((c) => <div key={c.hex} style={{ flex: c.ratio, background: c.hex }} title={`${c.name} ${c.hex} · ${pct(c.ratio)}`} />)}</div>
              <div className="color-legend">
                {job.analysis.colors.map((c) => <span key={c.hex}><i style={{ background: c.hex }} />{c.name} <span className="subtle mono">{c.hex}</span> {pct(c.ratio)}</span>)}
              </div>
              <Link to={`/discover?hex=${encodeURIComponent(job.analysis.colors[0].hex)}`} className="btn btn-ghost btn-sm" style={{ marginTop: 12 }}>Shop this colour</Link>
            </div>
          )}
        </div>

        <div className="stack">
          {running && <Progress live={{ ...live, stage: live.stage || job.stage, progress: live.progress ?? job.progress }} aiEnabled={job.options?.useAI !== false && ai.status !== "disabled"} />}
          {job.status === "failed" && <Alert tone="bad" title="Recognition failed">{job.error || "Unknown error"} — check that the AI service is running, then re-run.</Alert>}

          {job.status === "completed" && (
            <>
              {identified && !matched && (
                <div className="card card-pad ai-panel">
                  <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
                    <Badge tone="info"><Bot size={11} /> Identified by {modelLabel(ai.model)}</Badge>
                    <Badge>Not in your catalogue</Badge>
                    {ai.confidence && <Badge tone={ai.confidence === "high" ? "good" : ai.confidence === "medium" ? "warn" : "neutral"}>{ai.confidence} confidence</Badge>}
                  </div>
                  <strong style={{ fontSize: 20, fontFamily: "var(--font-display)" }}>{ai.productName}</strong>
                  <div className="subtle" style={{ fontSize: 13, margin: "4px 0 10px" }}>{[ai.brand, ai.category, ai.estimatedPriceRange].filter(Boolean).join(" · ")}</div>
                  {ai.description && <p className="muted" style={{ margin: "0 0 12px", fontSize: 13.5 }}>{ai.description}</p>}
                  <div className="actions">
                    {ai.isProduct && <a className="btn btn-primary btn-sm" href={searchUrl(aiQuery, true)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Shop online</a>}
                    <a className="btn btn-secondary btn-sm" href={searchUrl(aiQuery)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Learn more</a>
                  </div>
                </div>
              )}
              {top ? <MatchCard result={top} top /> : !identified && (
                <div className="card"><Empty icon={Search} title="Nothing similar in the catalogue">This item doesn't resemble anything stocked yet{canCreate ? " — add it so future scans recognise it." : "."}{!ai.model && " Turn on AI vision to name any object."}</Empty></div>
              )}
              {top && !matched && <Alert tone="warn" title={identified ? "Closest catalogue items" : "Low confidence"}>{identified ? "These look similar but aren't a confident match for what was identified above." : "The closest catalogue items are shown, but none is a confident match. This item may not be stocked yet."}</Alert>}

              <div className="card card-pad">
                {job.feedback?.verdict ? (
                  <div className="row-between wrap">
                    <span className="row">{job.feedback.verdict === "correct" ? <CircleCheck size={17} color="var(--good)" /> : <CircleX size={17} color="var(--bad)" />} You marked this result <strong>{job.feedback.verdict}</strong>{job.feedback.product ? <> as <Link to={`/catalog/${job.feedback.product.slug}`} style={{ color: "var(--accent)" }}>{job.feedback.product.name}</Link></> : null}.</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => setPickerOpen(true)}>Change</button>
                  </div>
                ) : (
                  <div className="row-between wrap">
                    <div><strong>Was this right?</strong><div className="subtle" style={{ fontSize: 12.5 }}>Confirmed scans are added to the visual index and improve future matches.</div></div>
                    <div className="actions">
                      {top && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => sendFeedback("correct")}><ThumbsUp size={14} /> Correct</button>}
                      <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setPickerOpen(true)}><ThumbsDown size={14} /> {top ? "Wrong product" : "Pick product"}</button>
                    </div>
                  </div>
                )}
              </div>

              {rest.length > 0 && (
                <div className="stack" style={{ gap: 10 }}>
                  <h3 style={{ fontSize: 14 }}>Other candidates</h3>
                  {rest.map((r) => <MatchCard key={r.product?._id || r.rank} result={r} onConfirm={(p) => sendFeedback("incorrect", p)} />)}
                </div>
              )}
              {canCreate && !matched && (!identified || ai.isProduct) && <button className="btn btn-secondary" onClick={openCreateFromScan}><PackagePlus size={16} /> Add this product to the catalogue</button>}
            </>
          )}
        </div>
      </div>

      {job.status === "completed" && (
        <div className="grid grid-2">
          <div className={`card card-pad ${ai.status === "completed" ? "ai-panel" : ""}`}>
            <div className="card-head">
              <div><h3 className="row"><Bot size={17} /> AI vision</h3><p>{ai.model ? `${modelLabel(ai.model)} · ${ms(ai.latencyMs)}` : `${modelLabel(visionAI?.configuredModel)} · reads brand, model and printed text`}</p></div>
              {ai.status === "completed" && ai.confidence && <Badge tone={ai.confidence === "high" ? "good" : ai.confidence === "medium" ? "warn" : "neutral"}>{ai.confidence}</Badge>}
            </div>
            {ai.status === "completed" ? (
              ai.isProduct ? (
                <div className="stack" style={{ gap: 12 }}>
                  <div><strong style={{ fontSize: 15 }}>{ai.productName}</strong>{ai.description && <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>{ai.description}</p>}</div>
                  <dl className="kv">
                    {ai.brand && <><dt>Brand</dt><dd>{ai.brand}</dd></>}
                    {ai.category && <><dt>Category</dt><dd>{ai.category}</dd></>}
                    {ai.modelNumber && <><dt>Model</dt><dd className="mono">{ai.modelNumber}</dd></>}
                    {ai.estimatedPriceRange && <><dt>Typical price</dt><dd>{ai.estimatedPriceRange}</dd></>}
                    {ai.attributes?.map((a) => <span key={a.name} style={{ display: "contents" }}><dt>{a.name}</dt><dd>{a.value}</dd></span>)}
                  </dl>
                  {ai.visibleText?.length > 0 && <div><div className="subtle" style={{ fontSize: 12, marginBottom: 6 }}>Text read from the image</div><div className="tag-list">{ai.visibleText.map((t) => <Badge key={t}>{t}</Badge>)}</div></div>}
                  {ai.keywords?.length > 0 && <div className="tag-list">{ai.keywords.map((k) => <Link key={k} to={`/catalog?q=${encodeURIComponent(k)}`} className="chip">{k}</Link>)}</div>}
                  {ai.productName && (
                    <div className="actions">
                      {ai.isProduct && <a className="btn btn-secondary btn-sm" href={searchUrl(aiQuery, true)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Shop online</a>}
                      <a className="btn btn-ghost btn-sm" href={searchUrl(aiQuery)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Learn more</a>
                    </div>
                  )}
                </div>
              ) : <p className="muted" style={{ margin: 0 }}>The AI did not find a retail product in this photo.</p>
            ) : ai.status === "failed" || ai.status === "refused" ? (
              <Alert tone="warn" title={ai.status === "refused" ? "Request declined" : `${modelLabel(ai.model)} call failed`}>{ai.error}</Alert>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {ai.status === "disabled"
                  ? <>Not enabled. Add <span className="mono">{visionAI?.keyVariable || "GEMINI_API_KEY"}</span> to <span className="mono">backend/.env</span> and restart the API to let {modelLabel(visionAI?.configuredModel)} read brands, model numbers and packaging text — its findings are fused into the match score.</>
                  : "AI assist was switched off for this scan."}
              </p>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-head"><div><h3>Image analysis</h3><p>{job.analysis?.model} · {ms(job.analysis?.latencyMs)} on the vision engine</p></div></div>
            {job.analysis?.quality ? (
              <div className="stack" style={{ gap: 14 }}>
                <div className="quality-grid">
                  {[["Quality", job.analysis.quality.score], ["Sharpness", job.analysis.quality.sharpness], ["Contrast", job.analysis.quality.contrast], ["Resolution", job.analysis.quality.resolution]].map(([k, v]) => (
                    <div key={k} className="quality-item"><small>{k}</small><strong>{Math.round(v)}</strong><span className="subtle" style={{ fontSize: 11 }}>/100</span></div>
                  ))}
                </div>
                {job.analysis.quality.issues?.map((issue) => <Alert key={issue} tone="warn">{issue}</Alert>)}
                <dl className="kv">
                  <dt>Dimensions</dt><dd>{job.image?.width} × {job.image?.height}px · {job.image?.mimetype}</dd>
                  <dt>Object found</dt><dd>{job.analysis.objectFound ? `Yes — covers ${pct(job.analysis.bbox[2] * job.analysis.bbox[3])} of the frame` : "No clear object; used the full frame"}</dd>
                  <dt>Barcode</dt><dd>{job.analysis.barcode?.code ? <span className="row" style={{ gap: 6 }}><Barcode size={14} /><span className="mono">{job.analysis.barcode.code}</span><Badge tone="info">{job.analysis.barcode.symbology}</Badge></span> : <span className="subtle">None detected</span>}</dd>
                  <dt>Perceptual hash</dt><dd className="mono subtle">{job.analysis.phash}</dd>
                  <dt>Timings</dt><dd className="subtle">analyse {ms(job.timings?.analyzeMs)}{job.timings?.aiMs ? ` · AI ${ms(job.timings.aiMs)}` : ""} · match {ms(job.timings?.matchMs)}</dd>
                </dl>
              </div>
            ) : <p className="muted">No image analysis is available for this scan.</p>}
          </div>
        </div>
      )}

      <ProductPicker open={pickerOpen} onClose={() => setPickerOpen(false)} onPick={(p) => sendFeedback(top && String(top.product?._id) === String(p._id) ? "correct" : "incorrect", p)} />
      <ProductForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        initial={ai.status === "completed" ? { name: ai.productName, brand: ai.brand, category: ai.category, modelNumber: ai.modelNumber, description: ai.description, attributes: ai.attributes, tags: ai.keywords, barcode: job.analysis?.barcode?.gtin } : { barcode: job.analysis?.barcode?.gtin }}
        initialFiles={scanFile ? [scanFile] : []}
        onSaved={(p) => navigate(`/catalog/${p.slug}`)}
      />
    </>
  );
}
