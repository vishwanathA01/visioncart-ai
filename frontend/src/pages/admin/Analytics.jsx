import { useState } from "react";
import { Link } from "react-router-dom";
import { Activity, Boxes, CircleCheck, Clock, KeyRound, Layers, ScanSearch, Target, Users } from "lucide-react";
import { useFetch } from "../../hooks/useFetch";
import { assetUrl } from "../../lib/api";
import { compact, ms, pct, timeAgo } from "../../lib/format";
import { BarList, ColumnChart, SegmentedBar } from "../../components/Charts";
import { Alert, Badge, PageHeader, Skeleton, Stat, StatusBadge } from "../../components/ui";

const SERIES = [
  { key: "matched", name: "Matched", color: "var(--series-1)" },
  { key: "unmatched", name: "No confident match", color: "var(--series-2)" },
];

export default function Analytics() {
  const [days, setDays] = useState(14);
  const { data, loading, error } = useFetch("/admin/dashboard", { params: { days } });
  const series = (data?.series || []).map((d) => ({ ...d, unmatched: Math.max(0, d.completed - d.matched) }));
  const conf = data?.confidence || {};

  return (
    <>
      <PageHeader eyebrow={<><Activity size={13} /> Admin</>} title="Platform analytics" description="Recognition volume, quality and catalogue health across every user." />
      <div className="row" style={{ marginBottom: 18 }}>
        <div className="segmented" role="group" aria-label="Date range">
          {[7, 14, 30, 90].map((d) => <button key={d} className={days === d ? "active" : ""} onClick={() => setDays(d)}>Last {d} days</button>)}
        </div>
        {loading && data && <span className="subtle" style={{ fontSize: 12 }}>Updating…</span>}
      </div>
      {error && <Alert tone="bad" title="Could not load analytics">{error}</Alert>}

      <div style={{ opacity: loading && data ? 0.6 : 1, transition: "opacity .2s" }}>
        <div className="grid grid-4" style={{ marginBottom: 16 }}>
          <Stat icon={ScanSearch} label="Total scans" value={compact(data?.totals.scans ?? 0)} foot={`${pct(data?.scans.successRate, 1)} completed successfully`} loading={!data} />
          <Stat icon={Target} label="Match rate" value={pct(data?.scans.matchRate)} foot={`Average best score ${pct(data?.scans.avgScore)}`} loading={!data} />
          <Stat icon={CircleCheck} label="Feedback accuracy" value={pct(data?.feedback.accuracy)} foot={`${data ? data.feedback.correct + data.feedback.incorrect + data.feedback.partial : 0} rated scans`} loading={!data} />
          <Stat icon={Clock} label="Latency p50 / p95" value={data ? `${ms(data.latency.p50)}` : "—"} foot={`p95 ${ms(data?.latency.p95)} · ${data?.latency.samples ?? 0} samples`} loading={!data} />
        </div>

        <div className="grid grid-main-side" style={{ marginBottom: 16 }}>
          <div className="card card-pad">
            <div className="card-head"><div><h3>Scans per day</h3><p>Completed scans by match outcome · failures in the tooltip</p></div></div>
            {data ? <ColumnChart data={series} series={SERIES} height={250} title="Scans per day" extraTooltip={(d) => (d.failed ? <div className="tt-row" style={{ marginTop: 6 }}><strong>{d.failed}</strong><span>failed</span></div> : null)} /> : <Skeleton height={270} />}
          </div>
          <div className="stack">
            <div className="card card-pad">
              <div className="card-head"><div><h3>Top-match confidence</h3><p>How sure the engine was on completed scans</p></div></div>
              {data ? (
                <SegmentedBar parts={[
                  { label: "High", value: conf.high || 0, color: "var(--seq-high)", ink: "var(--accent-ink)" },
                  { label: "Medium", value: conf.medium || 0, color: "var(--seq-mid)" },
                  { label: "Low", value: conf.low || 0, color: "var(--seq-low)", ink: "#0b1220" },
                  { label: "No candidates", value: conf.none || 0, color: "var(--surface-3)", ink: "var(--text)" },
                ]} />
              ) : <Skeleton height={60} />}
            </div>
            <div className="card card-pad">
              <div className="card-head"><div><h3>Catalogue mix</h3><p>Active products per category</p></div></div>
              {data ? <BarList items={data.categoryMix.map((c) => ({ label: c.name, value: c.count }))} /> : <Skeleton height={160} />}
            </div>
          </div>
        </div>

        <div className="grid grid-4" style={{ marginBottom: 16 }}>
          <Stat icon={Users} label="Users" value={compact(data?.totals.users ?? 0)} foot={data ? Object.entries(data.roles).map(([r, n]) => `${n} ${r}`).join(" · ") : ""} loading={!data} />
          <Stat icon={Boxes} label="Active products" value={compact(data?.totals.products ?? 0)} foot={`${data?.totals.brands ?? 0} brands · ${data?.totals.categories ?? 0} categories`} loading={!data} />
          <Stat icon={Layers} label="Index vectors" value={compact(data?.totals.embeddings ?? 0)} foot="Catalogue photos + confirmed scans" loading={!data} />
          <Stat icon={KeyRound} label="Active API keys" value={compact(data?.totals.apiKeys ?? 0)} foot="Across all developers" loading={!data} />
        </div>

        <div className="grid grid-2">
          <div className="card card-pad">
            <div className="card-head"><div><h3>Most matched products</h3><p>By number of scans where they were the confident best match</p></div></div>
            {data ? (data.topMatched.length ? (
              <div className="recent-list">
                {data.topMatched.map((t) => (
                  <Link key={t.product._id} to={`/catalog/${t.product.slug}`} className="recent-item">
                    <img src={assetUrl(t.product.images?.[0]?.url)} alt="" />
                    <div style={{ minWidth: 0 }}><div className="truncate" style={{ fontWeight: 600, fontSize: 13 }}>{t.product.name}</div><div className="subtle" style={{ fontSize: 12 }}>avg score {pct(t.avgScore)}</div></div>
                    <Badge>{t.count} scan{t.count === 1 ? "" : "s"}</Badge>
                  </Link>
                ))}
              </div>
            ) : <p className="subtle">No matches yet.</p>) : <Skeleton height={200} />}
          </div>
          <div className="card card-pad">
            <div className="card-head"><div><h3>Latest activity</h3><p>Most recent scans across the platform</p></div></div>
            {data ? (
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    {data.recent.map((j) => (
                      <tr key={j._id}>
                        <td style={{ maxWidth: 220 }}><Link to={`/scan/${j._id}`} className="cell-media"><img className="thumb" src={assetUrl(j.image?.url)} alt="" /><span style={{ minWidth: 0 }}><span className="truncate" style={{ display: "block" }}>{j.status === "completed" ? j.bestMatch?.name || "No confident match" : <StatusBadge status={j.status} />}</span><span className="subtle truncate" style={{ display: "block", fontSize: 12 }}>{j.owner?.email}</span></span></Link></td>
                        <td className="subtle num" style={{ whiteSpace: "nowrap" }}>{timeAgo(j.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Skeleton height={200} />}
          </div>
        </div>
      </div>
    </>
  );
}
