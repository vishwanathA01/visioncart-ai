import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Camera, CircleCheck, CircleX, History as HistoryIcon } from "lucide-react";
import { useFetch } from "../hooks/useFetch";
import { assetUrl } from "../lib/api";
import { ms, timeAgo } from "../lib/format";
import { hasRole, useAuth } from "../store/auth";
import { Badge, Empty, PageHeader, Pagination, Skeleton, StatusBadge } from "../components/ui";

const FILTERS = [
  { key: "all", label: "All scans", params: {} },
  { key: "matched", label: "Matched", params: { matched: "true", status: "completed" } },
  { key: "unmatched", label: "No match", params: { matched: "false", status: "completed" } },
  { key: "failed", label: "Failed", params: { status: "failed" } },
];

export default function History() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [filter, setFilter] = useState("all");
  const [scope, setScope] = useState("mine");
  const [page, setPage] = useState(1);
  const params = { ...FILTERS.find((f) => f.key === filter).params, scope, page, limit: 15 };
  const { data, raw, loading, error } = useFetch("/recognition/history", { params });

  return (
    <>
      <PageHeader
        eyebrow={<><HistoryIcon size={13} /> History</>}
        title="Scan history"
        description="Every recognition job, its best match and how long it took."
        actions={<button className="btn btn-primary" onClick={() => navigate("/scan")}><Camera size={16} /> New scan</button>}
      />
      <div className="row-between wrap" style={{ marginBottom: 14 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          {FILTERS.map((f) => <button key={f.key} className={`chip ${filter === f.key ? "active" : ""}`} onClick={() => { setFilter(f.key); setPage(1); }}>{f.label}</button>)}
        </div>
        {hasRole(user, "admin") && (
          <div className="segmented">
            <button className={scope === "mine" ? "active" : ""} onClick={() => { setScope("mine"); setPage(1); }}>Mine</button>
            <button className={scope === "all" ? "active" : ""} onClick={() => { setScope("all"); setPage(1); }}>All users</button>
          </div>
        )}
      </div>
      <div className="card" style={{ padding: "6px 8px" }}>
        {error ? <Empty title="Could not load history">{error}</Empty> : !data && loading ? (
          <div className="stack" style={{ padding: 12 }}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={46} />)}</div>
        ) : data.length === 0 ? (
          <Empty icon={Camera} title="No scans here yet" action={<button className="btn btn-primary btn-sm" onClick={() => navigate("/scan")}>Start scanning</button>}>Scans you run will be listed here.</Empty>
        ) : (
          <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1, transition: "opacity .2s" }}>
            <table className="table">
              <thead><tr><th>Scan</th><th>Best match</th><th className="num">Score</th><th>Status</th><th>Feedback</th>{scope === "all" && <th>User</th>}<th className="num">Latency</th><th>When</th></tr></thead>
              <tbody>
                {data.map((job) => (
                  <tr key={job._id} style={{ cursor: "pointer" }} onClick={() => navigate(`/scan/${job._id}`)}>
                    <td><div className="cell-media"><img className="thumb" src={assetUrl(job.image?.url)} alt="" /><span className="truncate subtle" style={{ maxWidth: 160 }}>{job.image?.filename}</span></div></td>
                    <td style={{ maxWidth: 260 }}>
                      {job.bestMatch ? <Link to={`/catalog/${job.bestMatch.slug}`} onClick={(e) => e.stopPropagation()} className="truncate" style={{ display: "block", fontWeight: 600 }}>{job.bestMatch.name}</Link>
                        : <span className="subtle">{job.status === "completed" ? (job.ai?.productName ? `AI: ${job.ai.productName}` : "No confident match") : job.error || "—"}</span>}
                    </td>
                    <td className="num">{job.status === "completed" ? `${Math.round((job.bestScore || 0) * 100)}%` : "—"}</td>
                    <td><StatusBadge status={job.status} /> {job.channel !== "web" && <Badge tone="info">{job.channel}</Badge>}</td>
                    <td>{job.feedback?.verdict ? (job.feedback.verdict === "correct" ? <CircleCheck size={16} color="var(--good)" aria-label="Correct" /> : <CircleX size={16} color="var(--bad)" aria-label={job.feedback.verdict} />) : <span className="subtle">—</span>}</td>
                    {scope === "all" && <td className="subtle">{job.owner?.email}</td>}
                    <td className="num">{ms(job.timings?.totalMs)}</td>
                    <td className="subtle" style={{ whiteSpace: "nowrap" }}>{timeAgo(job.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ padding: "0 8px 8px" }}><Pagination meta={raw?.meta} onPage={setPage} /></div>
      </div>
    </>
  );
}
