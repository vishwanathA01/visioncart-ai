import { useEffect, useState } from "react";
import { Bot, Cpu, Database, HardDrive, Layers, RefreshCw, Server } from "lucide-react";
import api, { errorMessage } from "../../lib/api";
import { useFetch } from "../../hooks/useFetch";
import { dateTime, modelLabel, ms } from "../../lib/format";
import { toast } from "../../store/ui";
import { Alert, Badge, PageHeader, Skeleton, Spinner } from "../../components/ui";

const Row = ({ k, v }) => <><dt>{k}</dt><dd>{v ?? "—"}</dd></>;

export default function System() {
  const { data, error, reload } = useFetch("/admin/system");
  const [reindex, setReindex] = useState(null);

  useEffect(() => {
    api.get("/admin/reindex").then(({ data: r }) => r.running && setReindex(r.progress)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!reindex) return undefined;
    const t = setInterval(async () => {
      const { data: r } = await api.get("/admin/reindex");
      if (r.running) setReindex(r.progress);
      else { setReindex(null); toast.success("Re-index complete", "The visual index has been rebuilt."); reload(); }
    }, 1200);
    return () => clearInterval(t);
  }, [reindex, reload]);

  async function startReindex() {
    if (!window.confirm("Recompute visual embeddings for every product? Scans keep working while this runs.")) return;
    try {
      const { data: r } = await api.post("/admin/reindex");
      setReindex(r.progress);
      toast.info("Re-index started", r.message);
    } catch (err) {
      toast.error("Could not start re-index", errorMessage(err));
    }
  }

  const ai = data?.aiService;
  return (
    <>
      <PageHeader eyebrow={<><Server size={13} /> Admin</>} title="System" description="Health of the services behind recognition, and maintenance tools."
        actions={<><button className="btn btn-secondary" onClick={reload}><RefreshCw size={15} /> Refresh</button><button className="btn btn-primary" onClick={startReindex} disabled={Boolean(reindex)}>{reindex ? <Spinner size={14} /> : <Layers size={15} />} Re-index catalogue</button></>} />
      {error && <Alert tone="bad">{error}</Alert>}
      {reindex && (
        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="row-between" style={{ marginBottom: 8 }}><strong>Re-indexing catalogue</strong><span className="tabular subtle">{reindex.done} / {reindex.total}{reindex.failed ? ` · ${reindex.failed} failed` : ""}</span></div>
          <div className="progress"><div style={{ width: `${(reindex.done / Math.max(1, reindex.total)) * 100}%` }} /></div>
        </div>
      )}
      {!data ? <div className="grid grid-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={200} />)}</div> : (
        <div className="grid grid-2">
          <div className="card card-pad">
            <div className="card-head"><div><h3 className="row"><Cpu size={16} /> Vision engine</h3><p>Python FastAPI service</p></div><Badge tone={ai.status === "healthy" ? "good" : "bad"}><span className={`dot ${ai.status === "healthy" ? "good" : "bad"}`} /> {ai.status}</Badge></div>
            {ai.status !== "healthy" && <Alert tone="bad">{ai.error}</Alert>}
            <dl className="kv"><Row k="Version" v={ai.version} /><Row k="Active model" v={<span className="mono">{ai.active || ai.model}</span>} /><Row k="Ping" v={ms(ai.latencyMs)} /><Row k="Requests served" v={ai.requests} /><Row k="Avg inference" v={ms(ai.avgLatencyMs)} /></dl>
            {ai.models?.length > 0 && (
              <div className="stack" style={{ gap: 8, marginTop: 16 }}>
                {ai.models.map((m) => <div key={m.name} className="row-between" style={{ fontSize: 12.5 }}><span><span className="mono">{m.name}</span><span className="subtle"> — {m.purpose}</span></span><Badge tone="good">{m.status}</Badge></div>)}
              </div>
            )}
          </div>
          <div className="card card-pad">
            <div className="card-head"><div><h3 className="row"><Bot size={16} /> AI vision</h3><p>Open-world identification via {data.visionAI.providerLabel}</p></div><Badge tone={data.visionAI.enabled ? "good" : "neutral"}>{data.visionAI.enabled ? "Enabled" : "Disabled"}</Badge></div>
            <dl className="kv"><Row k="Provider" v={<span className="mono">VISION_PROVIDER={data.visionAI.provider}</span>} /><Row k="Model" v={data.visionAI.configuredModel ? <span>{modelLabel(data.visionAI.configuredModel)} <span className="mono subtle">{data.visionAI.configuredModel}</span></span> : "—"} /></dl>
            {!data.visionAI.enabled && data.visionAI.keyVariable && <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Set <span className="mono">{data.visionAI.keyVariable}</span> in <span className="mono">backend/.env</span> and restart the API to enable it. The model reads brands, model numbers and packaging text; those findings are fused into the match score alongside visual similarity.</p>}
          </div>
          <div className="card card-pad">
            <div className="card-head"><div><h3 className="row"><Layers size={16} /> Vector index & queue</h3><p>In-memory index, rebuilt lazily after catalogue changes</p></div></div>
            <dl className="kv">
              <Row k="Vectors" v={`${data.index.vectors} across ${data.index.products} products`} />
              <Row k="Dimensions" v={data.index.dimensions} />
              <Row k="Built" v={data.index.builtAt ? dateTime(data.index.builtAt) : "Not yet"} />
              <Row k="State" v={data.index.stale ? <Badge tone="warn">rebuild pending</Badge> : <Badge tone="good">fresh</Badge>} />
              <Row k="Queue" v={`${data.queue.active} active · ${data.queue.waiting} waiting · concurrency ${data.queue.concurrency}`} />
              <Row k="Since restart" v={`${data.queue.processed} processed · ${data.queue.failed} failed`} />
            </dl>
          </div>
          <div className="card card-pad">
            <div className="card-head"><div><h3 className="row"><Database size={16} /> Data & runtime</h3><p>MongoDB, storage and Node process</p></div></div>
            <dl className="kv">
              <Row k="Database" v={data.database ? `${data.database.name} · ${data.database.collections} collections · ${data.database.objects} docs · ${data.database.dataSizeMb} MB` : "—"} />
              <Row k="Image storage" v={<span className="row" style={{ gap: 6 }}><HardDrive size={14} /> {data.storage === "cloudinary" ? "Cloudinary" : "Local disk (backend/uploads)"}</span>} />
              <Row k="Node" v={`${data.runtime.node} · ${data.runtime.platform}`} />
              <Row k="Memory" v={`${data.runtime.rssMb} MB RSS · ${data.runtime.heapMb} MB heap`} />
              <Row k="Uptime" v={`${Math.floor(data.runtime.uptimeSeconds / 3600)}h ${Math.floor((data.runtime.uptimeSeconds % 3600) / 60)}m`} />
            </dl>
          </div>
        </div>
      )}
    </>
  );
}
