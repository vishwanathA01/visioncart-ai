import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Boxes, Camera, CircleCheck, Clock, History, ImagePlus, Radio, ScanSearch, Sparkles, Target } from "lucide-react";
import { useFetch } from "../hooks/useFetch";
import { assetUrl } from "../lib/api";
import { compact, ms, pct, timeAgo } from "../lib/format";
import { useAuth } from "../store/auth";
import { ColumnChart } from "../components/Charts";
import ProductCard from "../components/ProductCard";
import { Alert, Badge, Empty, Skeleton, Stat, StatusBadge } from "../components/ui";

const SERIES = [
  { key: "matched", name: "Matched", color: "var(--series-1)" },
  { key: "unmatched", name: "No confident match", color: "var(--series-2)" },
];

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, loading, error } = useFetch("/insights/overview");
  const series = (data?.series || []).map((d) => ({ ...d, unmatched: Math.max(0, d.completed - d.matched) }));
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <>
      <section className="card hero">
        <div>
          <div className="eyebrow"><Sparkles size={13} /> Intelligent product discovery</div>
          <h1>{greeting}, {user?.name?.split(" ")[0]}.<br /><span>What are we identifying today?</span></h1>
          <p>Point your camera at anything for live predictions, or upload a photo. VisionCart names the object, reads barcodes and matches it against {data ? compact(data.catalog.products) : "the"} catalogue products.</p>
          <div className="actions">
            <button className="btn btn-primary btn-lg" onClick={() => navigate("/live")}><Radio size={17} /> Live scan</button>
            <button className="btn btn-secondary btn-lg" onClick={() => navigate("/scan")}><ImagePlus size={17} /> Upload a photo</button>
            <button className="btn btn-ghost btn-lg" onClick={() => navigate("/catalog")}><Boxes size={17} /> Catalogue</button>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="ring" style={{ width: 230, height: 230 }} />
          <div className="ring" style={{ width: 300, height: 300, opacity: 0.5 }} />
          <div className="core"><ScanSearch size={64} /></div>
        </div>
      </section>

      {error && <div style={{ marginBottom: 16 }}><Alert tone="bad" title="Could not load your overview">{error}</Alert></div>}
      {data && data.system.ai.status !== "healthy" && (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="warn" title="Vision engine offline">Scans will queue and fail until the Python AI service is running. Start it with <span className="mono">npm run dev:ai</span> from the project root.</Alert>
        </div>
      )}

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <Stat icon={ScanSearch} label="Your scans" value={compact(data?.scans.total ?? 0)} foot={`${data?.scans.completed ?? 0} completed · ${data?.scans.failed ?? 0} failed`} loading={loading && !data} />
        <Stat icon={Target} label="Match rate" value={pct(data?.scans.matchRate)} foot="Completed scans with a confident match" loading={loading && !data} />
        <Stat icon={Clock} label="Median latency" value={ms(data?.latency.p50)} foot={`p95 ${ms(data?.latency.p95)} end-to-end`} loading={loading && !data} />
        <Stat icon={Boxes} label="Catalogue" value={compact(data?.catalog.products ?? 0)} foot={`${data?.catalog.brands ?? 0} brands · ${data?.catalog.categories ?? 0} categories`} loading={loading && !data} />
      </div>

      <div className="grid grid-main-side" style={{ marginBottom: 16 }}>
        <div className="card card-pad">
          <div className="card-head"><div><h3>Your scans, last 14 days</h3><p>Completed scans split by whether a confident match was found</p></div></div>
          {data ? (
            <ColumnChart
              data={series}
              series={SERIES}
              title="Your scans per day"
              extraTooltip={(d) => d.failed ? <div className="tt-row" style={{ marginTop: 6 }}><strong>{d.failed}</strong><span>failed</span></div> : null}
            />
          ) : <Skeleton height={240} />}
        </div>
        <div className="card card-pad">
          <div className="card-head">
            <div><h3>Recent scans</h3><p>Your latest recognition jobs</p></div>
            <Link to="/history" className="btn btn-ghost btn-sm"><History size={14} /> All</Link>
          </div>
          {!data ? <div className="stack">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={52} />)}</div> : data.recent.length === 0 ? (
            <Empty icon={Camera} title="No scans yet" action={<button className="btn btn-primary btn-sm" onClick={() => navigate("/scan")}>Run your first scan</button>}>Your recognition history will appear here.</Empty>
          ) : (
            <div className="recent-list">
              {data.recent.map((job) => (
                <Link key={job._id} to={`/scan/${job._id}`} className="recent-item">
                  <img src={assetUrl(job.image?.url)} alt="" />
                  <div style={{ minWidth: 0 }}>
                    <div className="truncate" style={{ fontWeight: 600, fontSize: 13 }}>{job.bestMatch?.name || job.ai?.productName || (job.status === "completed" ? "No confident match" : "Processing…")}</div>
                    <div className="subtle" style={{ fontSize: 12 }}>{timeAgo(job.createdAt)} · {ms(job.timings?.totalMs)}</div>
                  </div>
                  {job.status === "completed" ? <Badge tone={job.bestMatch ? "good" : "neutral"}>{job.bestMatch ? <><CircleCheck size={12} /> {Math.round(job.bestScore * 100)}%</> : "No match"}</Badge> : <StatusBadge status={job.status} />}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card card-pad">
        <div className="card-head">
          <div><h3>Trending in the catalogue</h3><p>Most frequently matched and viewed products</p></div>
          <Link to="/catalog?sort=popular" className="btn btn-ghost btn-sm">View all <ArrowRight size={14} /></Link>
        </div>
        {data ? (
          <div className="product-grid">{data.trending.map((p) => <ProductCard key={p._id} product={p} />)}</div>
        ) : <div className="product-grid">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={280} />)}</div>}
      </div>
    </>
  );
}
