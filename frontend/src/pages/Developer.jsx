import { useState } from "react";
import { Check, Code, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import api, { API_BASE, errorMessage } from "../lib/api";
import { useFetch } from "../hooks/useFetch";
import { compact, dateTime, timeAgo } from "../lib/format";
import { toast } from "../store/ui";
import Modal from "../components/Modal";
import { Alert, Badge, Empty, PageHeader, Skeleton, Spinner } from "../components/ui";

function CopyButton({ text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn btn-secondary btn-sm copy" type="button" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); }}>
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? "Copied" : label}
    </button>
  );
}

const SCOPE_INFO = {
  "recognition:write": "Submit images for recognition",
  "recognition:read": "Read jobs, results and history",
  "products:read": "Read catalogue, brands and categories",
  "search:read": "Text, colour and visual search",
};

function CreateKey({ open, onClose, limits, onCreated }) {
  const [form, setForm] = useState({ name: "", scopes: ["recognition:write", "recognition:read"], quotaMonthly: 1000, expiresInDays: "" });
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => { setSecret(""); setError(""); setForm({ ...form, name: "" }); onClose(); };

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/keys", { name: form.name, scopes: form.scopes, quotaMonthly: Number(form.quotaMonthly), expiresInDays: form.expiresInDays ? Number(form.expiresInDays) : undefined });
      setSecret(data.key);
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={close} title={secret ? "Your new API key" : "Create API key"}
      footer={secret ? <button className="btn btn-primary" onClick={close}>I've stored it safely</button> : <><button className="btn btn-ghost" onClick={close}>Cancel</button><button className="btn btn-primary" form="key-form" disabled={busy || !form.scopes.length}>{busy && <Spinner size={14} />} Create key</button></>}>
      {secret ? (
        <div className="stack">
          <Alert tone="warn" title="Copy this key now">For security it is stored only as a hash and will never be shown again.</Alert>
          <div className="secret-box"><span style={{ flex: 1 }}>{secret}</span><CopyButton text={secret} /></div>
        </div>
      ) : (
        <form id="key-form" className="stack" onSubmit={submit}>
          {error && <Alert tone="bad">{error}</Alert>}
          <label className="field"><span>Name</span><input className="input" required minLength={2} maxLength={60} placeholder="e.g. Mobile app – production" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <div className="field"><span>Scopes</span>
            {(limits?.scopes || Object.keys(SCOPE_INFO)).map((s) => (
              <label key={s} className="checkbox">
                <input type="checkbox" checked={form.scopes.includes(s)} onChange={(e) => setForm({ ...form, scopes: e.target.checked ? [...form.scopes, s] : form.scopes.filter((x) => x !== s) })} />
                <span className="mono" style={{ color: "var(--text)" }}>{s}</span> <span className="subtle">— {SCOPE_INFO[s]}</span>
              </label>
            ))}
          </div>
          <div className="form-grid">
            <label className="field"><span>Monthly quota</span><input className="input" type="number" min={1} max={limits?.maxQuota} value={form.quotaMonthly} onChange={(e) => setForm({ ...form, quotaMonthly: e.target.value })} /><small>Your plan allows up to {compact(limits?.maxQuota)}</small></label>
            <label className="field"><span>Expires</span>
              <select className="select" value={form.expiresInDays} onChange={(e) => setForm({ ...form, expiresInDays: e.target.value })}>
                <option value="">Never</option><option value="7">In 7 days</option><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In 1 year</option>
              </select>
            </label>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function Developer() {
  const { data, raw, error, reload } = useFetch("/keys");
  const [open, setOpen] = useState(false);
  const base = /^https?:/.test(API_BASE) ? API_BASE : `${window.location.origin}${API_BASE}`;

  async function revoke(key) {
    if (!window.confirm(`Revoke “${key.name}”? Apps using it will stop working immediately.`)) return;
    try {
      await api.delete(`/keys/${key._id}`);
      toast.success("Key revoked", key.name);
      reload();
    } catch (err) {
      toast.error("Could not revoke key", errorMessage(err));
    }
  }

  const examples = [
    { title: "Identify a product (wait for the result)", code: `curl -X POST "${base}/recognition/identify?wait=true" \\\n  -H "x-api-key: $VISIONCART_KEY" \\\n  -F "image=@product.jpg" \\\n  -F "topK=3"` },
    { title: "Submit asynchronously, then fetch the job", code: `JOB=$(curl -s -X POST "${base}/recognition/identify" \\\n  -H "x-api-key: $VISIONCART_KEY" -F "image=@product.jpg" | jq -r .data._id)\n\ncurl "${base}/recognition/jobs/$JOB" -H "x-api-key: $VISIONCART_KEY"` },
    { title: "Stream live progress (Server-Sent Events)", code: `curl -N "${base}/recognition/jobs/$JOB/events" -H "x-api-key: $VISIONCART_KEY"` },
    { title: "Search the catalogue", code: `curl "${base}/products?q=headphones&sort=popular&limit=5" -H "x-api-key: $VISIONCART_KEY"` },
  ];

  return (
    <>
      <PageHeader eyebrow={<><Code size={13} /> Developers</>} title="API & keys" description="Integrate VisionCart recognition into your own apps. Keys are scoped, metered monthly and can be revoked at any time." actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> Create key</button>} />
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-pad" style={{ paddingBottom: 0 }}><div className="card-head"><div><h3>Your keys</h3><p>Up to 10 active keys</p></div></div></div>
        {error ? <Empty title="Could not load keys">{error}</Empty> : !data ? <div className="card-pad"><Skeleton height={60} /></div> : data.length === 0 ? (
          <Empty icon={KeyRound} title="No API keys yet" action={<button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>Create your first key</button>}>Create a key to call the recognition API from your backend or scripts.</Empty>
        ) : (
          <div className="table-wrap" style={{ padding: "0 8px 8px" }}>
            <table className="table">
              <thead><tr><th>Name</th><th>Key</th><th>Scopes</th><th>Usage this month</th><th>Last used</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.map((k) => {
                  const expired = k.expiresAt && new Date(k.expiresAt) < new Date();
                  const used = k.usedThisMonth / k.quotaMonthly;
                  return (
                    <tr key={k._id} style={{ opacity: k.revokedAt ? 0.55 : 1 }}>
                      <td><strong>{k.name}</strong><div className="subtle" style={{ fontSize: 12 }}>Created {dateTime(k.createdAt)}</div></td>
                      <td className="mono">vc_{k.prefix}_••••</td>
                      <td><div className="tag-list">{k.scopes.map((s) => <Badge key={s}>{s}</Badge>)}</div></td>
                      <td style={{ minWidth: 160 }}>
                        <div className="row-between" style={{ fontSize: 12, marginBottom: 4 }}><span className="tabular">{compact(k.usedThisMonth)} / {compact(k.quotaMonthly)}</span><span className="subtle">{Math.round(used * 100)}%</span></div>
                        <div className="meter"><div style={{ width: `${Math.min(100, used * 100)}%`, background: used > 0.9 ? "var(--bad)" : used > 0.7 ? "var(--warn)" : undefined }} /></div>
                      </td>
                      <td className="subtle">{k.lastUsedAt ? timeAgo(k.lastUsedAt) : "Never"}</td>
                      <td>{k.revokedAt ? <Badge tone="bad">Revoked</Badge> : expired ? <Badge tone="warn">Expired</Badge> : <Badge tone="good">Active</Badge>}</td>
                      <td>{!k.revokedAt && <button className="btn btn-ghost btn-sm" onClick={() => revoke(k)}><Trash2 size={14} /> Revoke</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-2">
        {examples.map((ex) => (
          <div key={ex.title} className="card card-pad">
            <h3 style={{ fontSize: 14, marginBottom: 12 }}>{ex.title}</h3>
            <div className="code-block">{ex.code}<span className="copy"><CopyButton text={ex.code} /></span></div>
          </div>
        ))}
      </div>
      <div className="card card-pad" style={{ marginTop: 16 }}>
        <div className="card-head"><div><h3>Reference</h3><p>Base URL <span className="mono">{base}</span> · authenticate with the <span className="mono">x-api-key</span> header</p></div></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Method</th><th>Endpoint</th><th>Scope</th><th>Description</th></tr></thead>
            <tbody>
              {[
                ["POST", "/recognition/identify", "recognition:write", "Multipart `image` (+ topK, useAI). Returns 202 with a job; add ?wait=true to block up to 30 s."],
                ["GET", "/recognition/jobs/:id", "recognition:read", "Job status, analysis, ranked results with signal breakdown"],
                ["GET", "/recognition/jobs/:id/events", "recognition:read", "Server-Sent Events stream of progress"],
                ["GET", "/recognition/history", "recognition:read", "Paginated jobs (status, matched, page, limit)"],
                ["GET", "/products", "products:read", "Catalogue with q, category, brand, color, minPrice, maxPrice, sort, page"],
                ["GET", "/products/:idOrSlug", "products:read", "Product detail"],
                ["GET", "/products/barcode/:code", "products:read", "Exact EAN/UPC lookup"],
                ["GET", "/search/suggest?q=", "search:read", "Autocomplete across products, brands and categories"],
                ["GET", "/search/color?hex=", "search:read", "Products ranked by perceptual colour distance"],
                ["POST", "/search/visual", "search:read", "Synchronous visual search with an `image` upload"],
              ].map(([m, path, scope, desc]) => (
                <tr key={path}><td><Badge tone={m === "GET" ? "info" : "accent"}>{m}</Badge></td><td className="mono">{path}</td><td className="mono subtle">{scope}</td><td className="muted">{desc}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <CreateKey open={open} onClose={() => setOpen(false)} limits={raw?.limits} onCreated={reload} />
    </>
  );
}
