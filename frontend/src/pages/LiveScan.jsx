import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { Barcode, Bot, Camera, ExternalLink, ImagePlus, Pause, Play, Radio, ScanSearch, Sparkles, Square, SwitchCamera, Wand2 } from "lucide-react";
import api, { assetUrl, errorMessage } from "../lib/api";
import { modelLabel, money, ms, timeAgo } from "../lib/format";
import { toast } from "../store/ui";
import { Alert, Badge, PageHeader, Spinner } from "../components/ui";

const FRAME_INTERVAL = 200; // ≤ 5 frames/s; the next frame is only sent once the previous answer arrives
const FRAME_SIDE = 512;
const AI_SIDE = 768;
const AI_MIN_GAP_MS = 2500;
const STABLE_HAMMING = 10; // consecutive frames this close = camera is holding still
const CHANGE_HAMMING = 14; // scene this far from the last AI call = something new is in view
const EMA_KEEP = 0.55; // temporal smoothing of catalogue scores
const STRONG_MATCH = 0.75; // label the box with the catalogue product outright
const MEDIUM_MATCH = 0.45; // used only when the AI has no fresh label

const sleep = (t) => new Promise((r) => setTimeout(r, t));
function hamming(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

function grab(video, canvas, maxSide, quality) {
  const vw = video?.videoWidth;
  const vh = video?.videoHeight;
  if (!vw || !vh) return Promise.resolve(null);
  const scale = Math.min(1, maxSide / Math.max(vw, vh));
  canvas.width = Math.round(vw * scale);
  canvas.height = Math.round(vh * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

// Map a normalised bbox from the full video frame onto the <video> element (object-fit: cover).
function mapBox(bbox, video) {
  if (!bbox || !video?.videoWidth) return null;
  const ew = video.clientWidth;
  const eh = video.clientHeight;
  const scale = Math.max(ew / video.videoWidth, eh / video.videoHeight);
  const dw = video.videoWidth * scale;
  const dh = video.videoHeight * scale;
  const ox = (ew - dw) / 2;
  const oy = (eh - dh) / 2;
  const left = Math.max(4, ox + bbox[0] * dw);
  const top = Math.max(4, oy + bbox[1] * dh);
  return { left, top, width: Math.min(ew - left - 4, bbox[2] * dw), height: Math.min(eh - top - 4, bbox[3] * dh) };
}

const searchUrl = (q, shop) => `https://www.google.com/search?${shop ? "tbm=shop&" : ""}q=${encodeURIComponent(q)}`;

export default function LiveScan() {
  const navigate = useNavigate();
  const visionAI = useOutletContext()?.health?.visionAI;
  const visionOn = Boolean(visionAI?.enabled);
  const aiName = modelLabel(visionAI?.model || visionAI?.configuredModel);

  const videoRef = useRef(null);
  const frameCanvas = useRef(document.createElement("canvas"));
  const aiCanvas = useRef(document.createElement("canvas"));
  const streamRef = useRef(null);
  const runningRef = useRef(false);
  const pausedRef = useRef(false);
  const aiOnRef = useRef(true);
  const visionOnRef = useRef(false);
  const emaRef = useRef(new Map());
  const productsRef = useRef(new Map());
  const prevHashRef = useRef(null);
  const sceneHashRef = useRef(null);
  const stableRef = useRef(0);
  const lastAiHashRef = useRef(null);
  const lastAiAtRef = useRef(0);
  const aiBusyRef = useRef(false);
  const frameTimes = useRef([]);
  const barcodeCache = useRef(new Map());

  const [phase, setPhase] = useState("idle"); // idle | starting | live | error
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const [aiOn, setAiOn] = useState(true);
  const [frame, setFrame] = useState(null);
  const [matches, setMatches] = useState([]);
  const [ai, setAi] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [barcodeHit, setBarcodeHit] = useState(null);
  const [stats, setStats] = useState({ fps: 0, latency: 0, aiCalls: 0 });
  const [engineError, setEngineError] = useState("");
  const [devices, setDevices] = useState([]);
  const [deviceIndex, setDeviceIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [, setLayoutTick] = useState(0);

  useEffect(() => { aiOnRef.current = aiOn; }, [aiOn]);
  useEffect(() => { visionOnRef.current = visionOn; }, [visionOn]);
  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => {
    const onResize = () => setLayoutTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const lookupBarcode = useCallback(async (code) => {
    if (barcodeCache.current.has(code)) {
      setBarcodeHit({ code, product: barcodeCache.current.get(code) });
      return;
    }
    barcodeCache.current.set(code, null);
    try {
      const { data } = await api.get(`/products/barcode/${code}`);
      barcodeCache.current.set(code, data.data);
      setBarcodeHit({ code, product: data.data });
    } catch {
      setBarcodeHit({ code, product: null });
    }
  }, []);

  const identify = useCallback(async (hash) => {
    const video = videoRef.current;
    if (!video || aiBusyRef.current) return;
    aiBusyRef.current = true;
    setAiBusy(true);
    lastAiAtRef.current = Date.now();
    try {
      const blob = await grab(video, aiCanvas.current, AI_SIDE, 0.82);
      if (!blob) return;
      const form = new FormData();
      form.append("frame", blob, "frame.jpg");
      const { data } = await api.post("/live/identify", form, { timeout: 45000 });
      lastAiHashRef.current = hash || sceneHashRef.current;
      setAi({ ...data.data, at: Date.now(), hash: lastAiHashRef.current });
      setStats((s) => ({ ...s, aiCalls: s.aiCalls + 1, aiLatency: data.data.latencyMs }));
      // AI evidence (brand / name / printed text) can confirm a catalogue match: let it lift the smoothed score.
      for (const r of data.data.results || []) {
        productsRef.current.set(r.product._id, r.product);
        emaRef.current.set(r.product._id, Math.max(emaRef.current.get(r.product._id) || 0, r.score));
      }
    } catch (err) {
      setAi((prev) => ({ ...(prev || {}), error: errorMessage(err), at: Date.now() }));
    } finally {
      aiBusyRef.current = false;
      setAiBusy(false);
    }
  }, []);

  const onFrame = useCallback((d) => {
    setFrame(d);
    const ema = emaRef.current;
    for (const [id, v] of ema) ema.set(id, v * EMA_KEEP);
    for (const r of d.results) {
      productsRef.current.set(r.product._id, r.product);
      ema.set(r.product._id, (ema.get(r.product._id) || 0) + (1 - EMA_KEEP) * r.score);
    }
    for (const [id, v] of ema) if (v < 0.02) ema.delete(id);
    setMatches([...ema.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, score]) => ({ product: productsRef.current.get(id), score })));

    if (d.barcode?.code) lookupBarcode(d.barcode.code);

    // Decide whether the AI should look: scene changed since its last answer and the camera is now steady.
    const prev = prevHashRef.current;
    prevHashRef.current = d.phash;
    sceneHashRef.current = d.phash;
    stableRef.current = prev && hamming(prev, d.phash) <= STABLE_HAMMING ? stableRef.current + 1 : 0;
    const changed = !lastAiHashRef.current || hamming(lastAiHashRef.current, d.phash) > CHANGE_HAMMING;
    if (aiOnRef.current && visionOnRef.current && !aiBusyRef.current && changed && stableRef.current >= 1 && Date.now() - lastAiAtRef.current > AI_MIN_GAP_MS) {
      identify(d.phash);
    }
  }, [identify, lookupBarcode]);

  const loop = useCallback(async () => {
    let failures = 0;
    while (runningRef.current) {
      const started = performance.now();
      if (pausedRef.current || document.hidden) { await sleep(250); continue; }
      const blob = await grab(videoRef.current, frameCanvas.current, FRAME_SIDE, 0.72);
      if (!blob) { await sleep(120); continue; }
      try {
        const form = new FormData();
        form.append("frame", blob, "frame.jpg");
        const { data } = await api.post("/live/frame", form, { timeout: 8000 });
        if (!runningRef.current) break;
        failures = 0;
        setEngineError("");
        onFrame(data.data);
        const now = performance.now();
        frameTimes.current = [...frameTimes.current.filter((t) => now - t < 2000), now];
        setStats((s) => ({ ...s, fps: frameTimes.current.length / 2, latency: data.data.latencyMs }));
      } catch (err) {
        failures += 1;
        if (failures >= 3) setEngineError(errorMessage(err));
        await sleep(Math.min(2000, 300 * failures));
      }
      await sleep(Math.max(0, FRAME_INTERVAL - (performance.now() - started)));
    }
  }, [onFrame]);

  const barcodeLoop = useCallback(async () => {
    if (!("BarcodeDetector" in window)) return;
    let detector;
    try { detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] }); } catch { return; }
    while (runningRef.current) {
      if (!pausedRef.current && videoRef.current?.readyState >= 2) {
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes[0]?.rawValue) lookupBarcode(codes[0].rawValue);
        } catch { /* frame not ready */ }
      }
      await sleep(400);
    }
  }, [lookupBarcode]);

  const stop = useCallback(() => {
    runningRef.current = false;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const start = useCallback(async (index = deviceIndex) => {
    stop();
    setPhase("starting");
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase("error");
      setError("This browser can't access a camera here. Use a modern browser on https:// or localhost.");
      return;
    }
    try {
      const deviceId = devices[index]?.deviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => {});
      if (!devices.length) {
        const all = await navigator.mediaDevices.enumerateDevices();
        setDevices(all.filter((d) => d.kind === "videoinput"));
      }
      emaRef.current.clear();
      stableRef.current = 0;
      runningRef.current = true;
      setPaused(false);
      setPhase("live");
      loop();
      barcodeLoop();
    } catch (err) {
      setPhase("error");
      setError(err.name === "NotAllowedError" ? "Camera permission was denied. Allow camera access for this site in your browser settings, then try again." : err.name === "NotFoundError" ? "No camera was found on this device." : `Could not start the camera (${err.message}).`);
    }
  }, [barcodeLoop, deviceIndex, devices, loop, stop]);

  useEffect(() => stop, [stop]);

  async function save() {
    const video = videoRef.current;
    if (!video) return;
    setSaving(true);
    try {
      const blob = await grab(video, document.createElement("canvas"), 1920, 0.92);
      const form = new FormData();
      form.append("image", new File([blob], `live-${Date.now()}.jpg`, { type: "image/jpeg" }));
      form.append("useAI", String(aiOn && visionOn));
      const { data } = await api.post("/recognition/identify", form);
      stop();
      navigate(`/scan/${data.data._id}`);
    } catch (err) {
      toast.error("Could not save scan", errorMessage(err));
      setSaving(false);
    }
  }

  const video = videoRef.current;
  const box = phase === "live" && frame?.objectFound ? mapBox(frame.bbox, video) : null;
  const best = matches[0];
  const aiResult = ai?.ai;
  const aiFresh = Boolean(ai?.hash && sceneHashRef.current && hamming(ai.hash, sceneHashRef.current) <= CHANGE_HAMMING);
  const aiLabel = aiResult?.status === "completed" && aiFresh ? aiResult.productName : "";
  // Box label priority: confident catalogue match → fresh AI name → medium catalogue match → analysing.
  const pctOf = (m) => `${m.product.name} · ${Math.round(m.score * 100)}%`;
  const label = best?.score >= STRONG_MATCH ? pctOf(best) : aiLabel || (best?.score >= MEDIUM_MATCH ? pctOf(best) : frame?.objectFound ? "Analysing…" : "");
  const fusedTop = ai?.results?.[0];

  return (
    <>
      <PageHeader
        eyebrow={<><Radio size={13} /> Live scan</>}
        title="Live recognition"
        description="Point your camera at anything. Predictions update continuously while you move — no photo needed."
        actions={
          <>
            <label className="checkbox" title={visionOn ? `${aiName} names whatever is in view when the scene changes (each identification is one billed API call)` : `Set ${visionAI?.keyVariable || "GEMINI_API_KEY"} in backend/.env to enable`}>
              <input type="checkbox" checked={aiOn && visionOn} disabled={!visionOn} onChange={(e) => setAiOn(e.target.checked)} />
              <Wand2 size={15} /> AI labels {visionOn ? <Badge tone="info">{aiName}</Badge> : visionAI && <Badge>off</Badge>}
            </label>
            <Link to="/scan" className="btn btn-secondary"><ImagePlus size={16} /> Upload instead</Link>
          </>
        }
      />

      <div className="live-layout">
        <div className="live-stage">
          <video ref={videoRef} playsInline muted />
          {phase === "live" && (
            <>
              <div className="live-hud">
                <span className="live-pill"><span className={`dot ${paused ? "warn" : "bad live"}`} /> {paused ? "PAUSED" : "LIVE"}</span>
                <span>{stats.fps.toFixed(1)} fps · {ms(stats.latency)}</span>
                {aiBusy && <span className="row" style={{ gap: 5 }}><Spinner size={12} /> {aiName}</span>}
              </div>
              {box && (
                <div className={`live-box ${best?.score >= STRONG_MATCH ? "matched" : ""}`} style={box}>
                  {label && <span className="live-tag">{label}</span>}
                </div>
              )}
              {!frame && <div className="live-center"><Spinner size={26} /><span>Starting recognition…</span></div>}
              <div className="live-controls">
                <button className="live-btn" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Resume" : "Pause"}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>
                {devices.length > 1 && (
                  <button className="live-btn" onClick={() => { const next = (deviceIndex + 1) % devices.length; setDeviceIndex(next); start(next); }} aria-label="Switch camera"><SwitchCamera size={18} /></button>
                )}
                {visionOn && <button className="live-btn" onClick={() => identify(sceneHashRef.current)} disabled={aiBusy} aria-label="Identify now with AI"><Sparkles size={18} /></button>}
                <button className="live-btn primary" onClick={save} disabled={saving} aria-label="Save scan">{saving ? <Spinner size={18} /> : <Camera size={18} />} <span>Save scan</span></button>
                <button className="live-btn" onClick={() => { stop(); setPhase("idle"); setFrame(null); setMatches([]); }} aria-label="Stop camera"><Square size={16} /></button>
              </div>
            </>
          )}
          {phase !== "live" && (
            <div className="live-start">
              {phase === "error" ? (
                <div className="stack" style={{ maxWidth: 420 }}>
                  <Alert tone="bad" title="Camera unavailable">{error}</Alert>
                  <div className="actions" style={{ justifyContent: "center" }}>
                    <button className="btn btn-primary" onClick={() => start()}>Try again</button>
                    <Link to="/scan" className="btn btn-secondary">Upload a photo</Link>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="dropzone-icon"><ScanSearch size={30} /></div>
                  <h3>Live recognition</h3>
                  <p>Frames are analysed in real time and never stored. Hold an object in view to identify it.</p>
                  <button className="btn btn-primary btn-lg" onClick={() => start()} disabled={phase === "starting"}>
                    {phase === "starting" ? <Spinner size={16} /> : <Camera size={17} />} Start camera
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="stack">
          {engineError && <Alert tone="bad" title="Vision engine unreachable">{engineError}</Alert>}

          <div className={`card card-pad ${aiResult?.status === "completed" ? "ai-panel" : ""}`}>
            <div className="card-head">
              <div><h3 className="row"><Bot size={17} /> What is this?</h3><p>{visionOn ? `${aiName} · updates when the scene changes` : "AI labels are off"}</p></div>
              {aiBusy ? <Spinner /> : ai?.at && <span className="subtle" style={{ fontSize: 12 }}>{timeAgo(ai.at)}</span>}
            </div>
            {!visionOn ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Add <span className="mono">{visionAI?.keyVariable || "GEMINI_API_KEY"}</span> to <span className="mono">backend/.env</span> to name any object in view. Catalogue matching below works without it.</p>
            ) : ai?.error && !aiResult ? (
              <Alert tone="warn">{ai.error}</Alert>
            ) : aiResult?.status === "completed" ? (
              <div className="stack" style={{ gap: 10, opacity: aiFresh ? 1 : 0.55, transition: "opacity .3s" }}>
                {!aiFresh && <span className="subtle" style={{ fontSize: 12 }}>Scene changed — hold steady to update…</span>}
                <div>
                  <strong style={{ fontSize: 18, fontFamily: "var(--font-display)" }}>{aiResult.productName || "Unknown object"}</strong>
                  <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                    {aiResult.brand && <Badge tone="accent">{aiResult.brand}</Badge>}
                    {aiResult.category && <Badge>{aiResult.category}</Badge>}
                    {aiResult.confidence && <Badge tone={aiResult.confidence === "high" ? "good" : aiResult.confidence === "medium" ? "warn" : "neutral"}>{aiResult.confidence} confidence</Badge>}
                  </div>
                </div>
                {aiResult.description && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{aiResult.description}</p>}
                {aiResult.estimatedPriceRange && <div style={{ fontSize: 13 }}><span className="subtle">Typical price:</span> {aiResult.estimatedPriceRange}</div>}
                {aiResult.keywords?.length > 0 && <div className="tag-list">{aiResult.keywords.slice(0, 6).map((k) => <Badge key={k}>{k}</Badge>)}</div>}
                {fusedTop && fusedTop.score >= 0.45 && (
                  <Link to={`/catalog/${fusedTop.product.slug}`} className="row" style={{ gap: 8, fontSize: 13, color: "var(--accent)" }}>
                    <Sparkles size={14} /> In your catalogue: {fusedTop.product.name} ({Math.round(fusedTop.score * 100)}%)
                  </Link>
                )}
                {aiResult.productName && (
                  <div className="actions">
                    {aiResult.isProduct && <a className="btn btn-secondary btn-sm" href={searchUrl([aiResult.brand, aiResult.productName].filter(Boolean).join(" "), true)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Shop online</a>}
                    <a className="btn btn-ghost btn-sm" href={searchUrl([aiResult.brand, aiResult.productName].filter(Boolean).join(" "))} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Learn more</a>
                  </div>
                )}
              </div>
            ) : aiResult?.status === "failed" ? (
              <Alert tone="warn">{aiResult.error}</Alert>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>{phase === "live" ? "Hold an object steady for a moment…" : "Start the camera to begin."}</p>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-head"><div><h3>Catalogue matches</h3><p>Smoothed over recent frames</p></div>{phase === "live" && <Badge tone="info">{stats.fps.toFixed(1)} fps</Badge>}</div>
            {matches.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>{phase === "live" ? "Nothing in the catalogue resembles this yet." : "Predictions appear here in real time."}</p>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {matches.map(({ product, score }) => product && (
                  <Link key={product._id} to={`/catalog/${product.slug}`} className="live-match">
                    <img src={assetUrl(product.image)} alt="" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="row-between"><span className="truncate" style={{ fontWeight: 600, fontSize: 13 }}>{product.name}</span><strong className="tabular" style={{ fontSize: 13 }}>{Math.round(score * 100)}%</strong></div>
                      <div className="meter" style={{ marginTop: 6 }}><div style={{ width: `${Math.min(100, score * 100)}%`, background: score >= 0.75 ? "var(--good)" : score >= 0.45 ? "var(--warn)" : undefined, transition: "width .25s" }} /></div>
                      <div className="subtle" style={{ fontSize: 11.5, marginTop: 4 }}>{product.brandName} · {money(product.price, product.currency)}</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {barcodeHit && (
            <div className="card card-pad">
              <div className="row-between">
                <span className="row"><Barcode size={17} /> <span className="mono">{barcodeHit.code}</span></span>
                {barcodeHit.product ? <Link to={`/catalog/${barcodeHit.product.slug}`} className="btn btn-primary btn-sm">{barcodeHit.product.name}</Link> : <Badge>Not in catalogue</Badge>}
              </div>
            </div>
          )}

          {frame?.colors?.length > 0 && (
            <div className="card card-pad">
              <div className="card-head" style={{ marginBottom: 10 }}><div><h3>Live colours</h3></div>{frame.quality?.issues?.[0] && <Badge tone="warn">{frame.quality.issues[0].split(" —")[0]}</Badge>}</div>
              <div className="palette-row">{frame.colors.map((c) => <div key={c.hex} style={{ flex: c.ratio, background: c.hex, transition: "flex .3s" }} title={`${c.name} ${c.hex}`} />)}</div>
              <div className="color-legend">{frame.colors.map((c) => <span key={c.hex}><i style={{ background: c.hex }} />{c.name}</span>)}</div>
            </div>
          )}
          {phase === "live" && <p className="subtle" style={{ fontSize: 12, margin: 0 }}>{stats.aiCalls} AI identification{stats.aiCalls === 1 ? "" : "s"} this session{stats.aiLatency ? ` · last took ${ms(stats.aiLatency)}` : ""}.</p>}
        </div>
      </div>
    </>
  );
}
