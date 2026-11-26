import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Barcode, Bot, Crosshair, Images, Layers, Radio, ScanSearch, Sparkles, Upload, Wand2, X } from "lucide-react";
import api, { errorMessage, watchJob } from "../lib/api";
import { useAuth } from "../store/auth";
import { modelLabel } from "../lib/format";
import { chunkBySize, prepareImage } from "../lib/image";
import { toast } from "../store/ui";
import ImageDropzone from "../components/ImageDropzone";
import { Badge, ConfidenceBadge, PageHeader, Spinner, StatusBadge } from "../components/ui";
import samples from "../data/samples.json";

const PIPELINE = [
  { icon: Crosshair, title: "Localise", text: "Find the product and crop away the background" },
  { icon: Layers, title: "Embed", text: "527-d colour, shape, texture & silhouette vector" },
  { icon: Barcode, title: "Decode", text: "Read EAN-13 / UPC-A / EAN-8 barcodes" },
  { icon: Bot, title: "Identify", text: "AI vision reads brand, model & printed text (optional)" },
  { icon: Sparkles, title: "Rank", text: "Fuse signals into a calibrated match score" },
];

function BatchRow({ item }) {
  return (
    <div className="batch-item">
      <img src={item.preview} alt="" className="thumb" />
      <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 6 }}>
        <div className="row-between">
          <span className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>{item.result?.bestMatch?.name || item.name}</span>
          {item.result ? <ConfidenceBadge value={item.result.results?.[0]?.confidence} /> : <StatusBadge status={item.status || "queued"} />}
        </div>
        {item.status !== "completed" && item.status !== "failed" ? <div className="progress"><div style={{ width: `${item.progress || 3}%` }} /></div> : item.error ? <span className="subtle" style={{ fontSize: 12 }}>{item.error}</span> : null}
      </div>
      {item.id && <Link to={`/scan/${item.id}`} className="btn btn-ghost btn-sm">Open</Link>}
    </div>
  );
}

export default function Scanner() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [health, setHealth] = useState(null);
  const [busy, setBusy] = useState(false);
  const [topK, setTopK] = useState(user?.preferences?.defaultTopK || 5);
  const [useAI, setUseAI] = useState(user?.preferences?.aiAssist ?? true);
  const [batch, setBatch] = useState([]);
  const stops = useRef([]);

  useEffect(() => {
    api.get("/health").then(({ data }) => setHealth(data)).catch(() => setHealth({ status: "unhealthy" }));
    return () => stops.current.forEach((s) => s());
  }, []);
  const visionAI = health?.visionAI;
  const aiOn = Boolean(visionAI?.enabled);
  const aiName = modelLabel(visionAI?.model || visionAI?.configuredModel);
  const aiOffline = health && health.aiService?.status !== "healthy";

  const identify = useCallback(async (file) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("image", await prepareImage(file));
      form.append("topK", String(topK));
      form.append("useAI", String(useAI && aiOn));
      const { data } = await api.post("/recognition/identify", form);
      navigate(`/scan/${data.data._id}`, { state: { preview: URL.createObjectURL(file) } });
    } catch (error) {
      toast.error("Scan failed to start", errorMessage(error));
      setBusy(false);
    }
  }, [topK, useAI, aiOn, navigate]);

  const runBatch = useCallback(async (files) => {
    setBusy(true);
    const items = files.map((f, i) => ({ key: `${Date.now()}-${i}`, name: f.name, preview: URL.createObjectURL(f), status: "uploading", progress: 2 }));
    setBatch(items);
    try {
      // Shrink each photo, then send in size-bounded groups (platform request limits).
      const prepared = await Promise.all(files.map((f) => prepareImage(f, { maxSide: 1600, quality: 0.85 })));
      const jobs = [];
      for (const group of chunkBySize(prepared)) {
        const form = new FormData();
        group.forEach((f) => form.append("images", f));
        form.append("topK", String(topK));
        form.append("useAI", String(useAI && aiOn));
        const { data } = await api.post("/recognition/batch", form);
        jobs.push(...data.data);
      }
      setBatch((prev) => prev.map((it, i) => ({ ...it, id: jobs[i]?._id, status: "queued" })));
      jobs.forEach((job, i) => {
        const stop = watchJob(job._id, async (evt) => {
          setBatch((prev) => prev.map((it, j) => (j === i ? { ...it, status: evt.status || it.status, progress: evt.progress ?? it.progress, error: evt.error } : it)));
          if (evt.status === "completed") {
            const res = await api.get(`/recognition/jobs/${job._id}`).catch(() => null);
            if (res) setBatch((prev) => prev.map((it, j) => (j === i ? { ...it, result: res.data.data } : it)));
          }
        });
        stops.current.push(stop);
      });
      toast.success(`Batch of ${jobs.length} started`, "Results stream in as each image finishes.");
    } catch (error) {
      toast.error("Batch failed to start", errorMessage(error));
      setBatch([]);
    } finally {
      setBusy(false);
    }
  }, [topK, useAI, aiOn]);

  const onFiles = useCallback((files) => (files.length === 1 ? identify(files[0]) : runBatch(files)), [identify, runBatch]);

  async function trySample(sample) {
    setBusy(true);
    try {
      const blob = await fetch(sample.file).then((r) => { if (!r.ok) throw new Error("Sample not found"); return r.blob(); });
      await identify(new File([blob], sample.file.split("/").pop(), { type: blob.type || "image/jpeg" }));
    } catch (error) {
      toast.error("Could not load sample", error.message);
      setBusy(false);
    }
  }

  const batchDone = batch.length > 0 && batch.every((b) => b.status === "completed" || b.status === "failed");

  return (
    <>
      <PageHeader
        eyebrow={<><ScanSearch size={13} /> Product scanner</>}
        title="Upload & identify"
        description="Drop one image for an instant identification, or up to ten for a batch run. Any object works — products are also matched against your catalogue."
        actions={
          <>
            <label className="field" style={{ gridAutoFlow: "column", alignItems: "center", gap: 8 }}>
              <span>Top results</span>
              <select className="select" style={{ width: 76, height: 36 }} value={topK} onChange={(e) => setTopK(Number(e.target.value))}>
                {[3, 5, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="checkbox" title={aiOn ? `Ask ${aiName} to read brand, model and printed text` : `Set ${visionAI?.keyVariable || "an AI vision API key"} in backend/.env to enable ${aiName}`}>
              <input type="checkbox" checked={useAI && aiOn} disabled={!aiOn} onChange={(e) => setUseAI(e.target.checked)} />
              <Wand2 size={15} /> AI assist {aiOn ? <Badge tone="info">{aiName}</Badge> : health && <Badge>off</Badge>}
            </label>
          </>
        }
      />

      <div className="card live-cta">
        <div className="dropzone-icon"><Radio size={26} /></div>
        <div style={{ flex: 1 }}>
          <strong style={{ fontSize: 15 }}>Live scan — no photo needed</strong>
          <div className="muted" style={{ fontSize: 13 }}>Point your camera at any object and watch predictions update in real time{aiOn ? `, with ${aiName} naming whatever it sees` : ""}.</div>
        </div>
        <button className="btn btn-primary" onClick={() => navigate("/live")}><Radio size={16} /> Start live scan</button>
      </div>

      {aiOffline && (
        <div className="alert alert-warn" style={{ marginBottom: 16 }}>
          <Upload size={17} />
          <div><strong>The vision engine is offline.</strong> Start the Python AI service (<span className="mono">npm run dev:ai</span>) — scans will fail until it is reachable.</div>
        </div>
      )}

      <div className="scanner-layout">
        <div className="stack">
          {busy && !batch.length ? (
            <div className="dropzone" style={{ cursor: "progress" }}><div><Spinner size={34} /><h3 style={{ marginTop: 16 }}>Uploading…</h3><p>Preparing your scan</p></div></div>
          ) : (
            <ImageDropzone onFiles={onFiles} onCamera={() => navigate("/live")} />
          )}

          {batch.length > 0 && (
            <div className="card card-pad">
              <div className="card-head">
                <div><h3>Batch results</h3><p>{batch.filter((b) => b.status === "completed").length} of {batch.length} complete</p></div>
                {batchDone && <button className="btn btn-ghost btn-sm" onClick={() => setBatch([])}><X size={14} /> Clear</button>}
              </div>
              <div className="batch-list">{batch.map((item) => <BatchRow key={item.key} item={item} />)}</div>
            </div>
          )}
        </div>

        <div className="stack">
          <div className="card card-pad">
            <div className="card-head"><div><h3>Try a sample</h3><p>Real-world variants of catalogue products — and one item that isn't stocked</p></div><Images size={18} className="subtle" /></div>
            <div className="sample-grid">
              {samples.map((s) => (
                <button key={s.file} className="sample" onClick={() => trySample(s)} disabled={busy} title={`${s.title} — ${s.hint}`}>
                  <img src={s.file} alt={s.title} loading="lazy" />
                  <span>{s.title}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="card card-pad">
            <div className="card-head"><div><h3>How recognition works</h3><p>Every scan runs this pipeline in ~50 ms (plus {aiName} when enabled)</p></div></div>
            <div className="pipeline">
              {PIPELINE.map(({ icon: Icon, title, text }) => (
                <div key={title} className="pipeline-step done" style={title === "Identify" && !aiOn ? { opacity: 0.55 } : undefined}>
                  <span className="step-icon"><Icon size={15} /></span>
                  <div><strong style={{ color: "var(--text)", fontSize: 13 }}>{title}</strong><div style={{ fontSize: 12.5 }}>{title === "Identify" ? `${aiName} reads brand, model & printed text${aiOn ? "" : " — currently off"}` : text}</div></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

    </>
  );
}
