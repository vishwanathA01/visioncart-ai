import { useState } from "react";
import { ScrollText } from "lucide-react";
import { useFetch } from "../../hooks/useFetch";
import { dateTime } from "../../lib/format";
import { Badge, Empty, PageHeader, Pagination, Skeleton } from "../../components/ui";

const tone = (action) => (action.includes("failed") || action.includes("delete") || action.includes("revoke") ? "bad" : action.startsWith("admin") ? "warn" : action.startsWith("auth") ? "info" : "neutral");

export default function Audit() {
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const { data, raw, error, loading } = useFetch("/admin/audit", { params: { action: action || undefined, page, limit: 30 } });

  return (
    <>
      <PageHeader eyebrow={<><ScrollText size={13} /> Admin</>} title="Audit log" description="Security-relevant events: sign-ins, failed logins, catalogue changes, key management and admin actions." />
      <div className="toolbar">
        <select className="select" style={{ width: 260 }} value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} aria-label="Filter by action">
          <option value="">All actions</option>
          {(raw?.actions || []).map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>
      <div className="card" style={{ padding: "6px 8px" }}>
        {error ? <Empty title="Could not load audit log">{error}</Empty> : !data ? <div className="card-pad"><Skeleton height={240} /></div> : data.length === 0 ? <Empty icon={ScrollText} title="No events yet" /> : (
          <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1 }}>
            <table className="table">
              <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Resource</th><th>Details</th><th>IP</th></tr></thead>
              <tbody>
                {data.map((e) => (
                  <tr key={e._id}>
                    <td className="subtle" style={{ whiteSpace: "nowrap" }}>{dateTime(e.createdAt)}</td>
                    <td>{e.actorEmail || e.metadata?.email || <span className="subtle">anonymous</span>}</td>
                    <td><Badge tone={tone(e.action)}>{e.action}</Badge></td>
                    <td className="subtle">{e.resource}{e.resourceId ? <span className="mono"> …{e.resourceId.slice(-6)}</span> : ""}</td>
                    <td className="mono subtle" style={{ maxWidth: 320, fontSize: 11.5 }}><span className="truncate" style={{ display: "block" }} title={JSON.stringify(e.metadata)}>{e.metadata ? JSON.stringify(e.metadata) : "—"}</span></td>
                    <td className="mono subtle">{e.ip}</td>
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
