import { useState } from "react";
import { Laptop, Monitor, Moon, Settings as SettingsIcon, Sun } from "lucide-react";
import api, { errorMessage, setAccessToken } from "../lib/api";
import { useFetch } from "../hooks/useFetch";
import { dateTime, describeUA, timeAgo } from "../lib/format";
import { useAuth } from "../store/auth";
import { toast, useUI } from "../store/ui";
import { Alert, Badge, PageHeader, Skeleton, Spinner } from "../components/ui";

function Profile() {
  const { user, setUser } = useAuth();
  const { theme, setTheme } = useUI();
  const [form, setForm] = useState({ name: user.name, company: user.company || "", defaultTopK: user.preferences?.defaultTopK || 5, aiAssist: user.preferences?.aiAssist ?? true });
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.patch("/auth/me", { name: form.name, company: form.company, preferences: { defaultTopK: Number(form.defaultTopK), aiAssist: form.aiAssist, theme } });
      setUser(data.data);
      toast.success("Settings saved");
    } catch (err) {
      toast.error("Could not save", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card card-pad stack" onSubmit={save}>
      <div className="card-head" style={{ marginBottom: 0 }}><div><h3>Profile & preferences</h3><p>{user.email} · <Badge tone="accent">{user.role}</Badge></p></div></div>
      <div className="form-grid">
        <label className="field"><span>Full name</span><input className="input" required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="field"><span>Company</span><input className="input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} /></label>
        <label className="field"><span>Default results per scan</span>
          <select className="select" value={form.defaultTopK} onChange={(e) => setForm({ ...form, defaultTopK: e.target.value })}>{[3, 5, 8, 10].map((n) => <option key={n}>{n}</option>)}</select>
        </label>
        <div className="field"><span>Theme</span>
          <div className="segmented">
            {[["dark", Moon, "Dark"], ["light", Sun, "Light"], ["system", Laptop, "System"]].map(([v, Icon, l]) => (
              <button key={v} type="button" className={theme === v ? "active" : ""} onClick={() => setTheme(v)}><Icon size={13} /> {l}</button>
            ))}
          </div>
        </div>
        <label className="checkbox span-2"><input type="checkbox" checked={form.aiAssist} onChange={(e) => setForm({ ...form, aiAssist: e.target.checked })} /> Use AI vision assist (Gemini) by default when it is enabled on the server</label>
      </div>
      <div><button className="btn btn-primary" disabled={busy}>{busy && <Spinner size={14} />} Save changes</button></div>
    </form>
  );
}

function Password() {
  const [form, setForm] = useState({ currentPassword: "", newPassword: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/auth/change-password", form);
      setAccessToken(data.data.accessToken);
      setForm({ currentPassword: "", newPassword: "" });
      toast.success("Password changed", data.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card card-pad stack" onSubmit={submit}>
      <div className="card-head" style={{ marginBottom: 0 }}><div><h3>Password</h3><p>Changing it signs out every other session.</p></div></div>
      {error && <Alert tone="bad">{error}</Alert>}
      <label className="field"><span>Current password</span><input className="input" type="password" required autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} /></label>
      <label className="field"><span>New password</span><input className="input" type="password" required minLength={8} autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} /><small>At least 8 characters with a letter and a number.</small></label>
      <div><button className="btn btn-secondary" disabled={busy}>{busy && <Spinner size={14} />} Update password</button></div>
    </form>
  );
}

function Sessions() {
  const { data, reload } = useFetch("/auth/sessions");
  async function revoke(id) {
    try {
      await api.delete(`/auth/sessions/${id}`);
      toast.success("Session signed out");
      reload();
    } catch (err) {
      toast.error("Could not revoke session", errorMessage(err));
    }
  }
  return (
    <div className="card card-pad">
      <div className="card-head"><div><h3>Active sessions</h3><p>Devices signed in to your account. Refresh tokens rotate on every use and replayed tokens revoke the whole chain.</p></div></div>
      {!data ? <Skeleton height={60} /> : (
        <div className="stack" style={{ gap: 8 }}>
          {data.map((s) => (
            <div key={s._id} className="row-between" style={{ padding: "10px 0", borderTop: "1px solid var(--border)" }}>
              <div className="row"><Monitor size={18} className="subtle" /><div><strong style={{ fontSize: 13 }}>{describeUA(s.userAgent)}</strong> {s.current && <Badge tone="good">This device</Badge>}<div className="subtle" style={{ fontSize: 12 }}>{s.ip} · signed in {dateTime(s.signedInAt || s.createdAt)} · active {timeAgo(s.createdAt)}</div></div></div>
              {!s.current && <button className="btn btn-ghost btn-sm" onClick={() => revoke(s._id)}>Sign out</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Settings() {
  return (
    <>
      <PageHeader eyebrow={<><SettingsIcon size={13} /> Account</>} title="Settings" description="Manage your profile, preferences and security." />
      <div className="grid grid-main-side">
        <div className="stack"><Profile /><Sessions /></div>
        <div className="stack"><Password /></div>
      </div>
    </>
  );
}
