import { useState } from "react";
import { Search, Users as UsersIcon } from "lucide-react";
import api, { errorMessage } from "../../lib/api";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { dateTime, initials, timeAgo } from "../../lib/format";
import { useAuth } from "../../store/auth";
import { toast } from "../../store/ui";
import { Badge, Empty, PageHeader, Pagination, Skeleton } from "../../components/ui";

export default function Users() {
  const { user: me } = useAuth();
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);
  const debounced = useDebounced(q, 300);
  const { data, raw, error, setData } = useFetch("/admin/users", { params: { q: debounced || undefined, role: role || undefined, page, limit: 20 } });

  async function update(user, patch) {
    try {
      const { data: res } = await api.patch(`/admin/users/${user._id}`, patch);
      setData((list) => list.map((u) => (u._id === user._id ? { ...u, ...res.data } : u)));
      toast.success("User updated", `${user.email} → ${Object.values(patch).join(", ")}`);
    } catch (err) {
      toast.error("Update failed", errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader eyebrow={<><UsersIcon size={13} /> Admin</>} title="Users" description="Manage roles and access. Suspending a user signs them out everywhere immediately." />
      <div className="toolbar">
        <div className="input-icon"><Search size={16} /><input className="input" placeholder="Search name, email or company" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
        <select className="select" style={{ width: 170 }} value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} aria-label="Filter by role">
          <option value="">All roles</option><option value="user">Users</option><option value="business">Business</option><option value="admin">Admins</option>
        </select>
      </div>
      <div className="card" style={{ padding: "6px 8px" }}>
        {error ? <Empty title="Could not load users">{error}</Empty> : !data ? <div className="card-pad"><Skeleton height={200} /></div> : data.length === 0 ? <Empty title="No users found" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>User</th><th>Role</th><th>Status</th><th className="num">Scans</th><th>Last login</th><th>Joined</th></tr></thead>
              <tbody>
                {data.map((u) => {
                  const self = u._id === me._id;
                  return (
                    <tr key={u._id}>
                      <td><div className="cell-media"><span className="avatar">{initials(u.name)}</span><div style={{ minWidth: 0 }}><strong>{u.name}</strong> {self && <Badge tone="accent">you</Badge>}<div className="subtle" style={{ fontSize: 12 }}>{u.email}{u.company ? ` · ${u.company}` : ""}</div></div></div></td>
                      <td>
                        <select className="select" style={{ width: 130, height: 34 }} value={u.role} disabled={self} onChange={(e) => update(u, { role: e.target.value })} aria-label={`Role for ${u.email}`}>
                          <option value="user">User</option><option value="business">Business</option><option value="admin">Admin</option>
                        </select>
                      </td>
                      <td>
                        <button className={`btn btn-sm ${u.status === "active" ? "btn-secondary" : "btn-danger"}`} disabled={self} onClick={() => update(u, { status: u.status === "active" ? "suspended" : "active" })}>
                          <span className={`dot ${u.status === "active" ? "good" : "bad"}`} /> {u.status === "active" ? "Active" : "Suspended"}
                        </button>
                      </td>
                      <td className="num">{u.stats?.scans ?? 0}</td>
                      <td className="subtle">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : "Never"}</td>
                      <td className="subtle">{dateTime(u.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ padding: "0 8px 8px" }}><Pagination meta={raw?.meta} onPage={setPage} /></div>
      </div>
    </>
  );
}
