import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Barcode, Bot, Gauge, Lock, Mail, Palette, ScanSearch, ShieldCheck, User, Building2 } from "lucide-react";
import { errorMessage } from "../lib/api";
import { useAuth } from "../store/auth";
import { Alert, Spinner } from "../components/ui";

const DEMO = [
  { label: "Admin", email: "admin@visioncart.ai", password: "Admin@12345", note: "Analytics, users, audit, system" },
  { label: "Business", email: "business@visioncart.ai", password: "Business@12345", note: "Manage catalogue products" },
  { label: "Shopper", email: "demo@visioncart.ai", password: "Demo@12345", note: "Scan, search and save" },
];

function AuthLayout({ children }) {
  return (
    <div className="auth-page">
      <section className="auth-art">
        <Link to="/" className="brand" style={{ padding: 0 }}><div className="brand-mark"><ScanSearch size={20} /></div><span>VisionCart <b>AI</b></span></Link>
        <div>
          <h1>Point a camera at any product.<br /><span>Know exactly what it is.</span></h1>
          <p>Visual recognition, barcode decoding and AI identification fused into one calibrated match score — with a catalogue, analytics and a developer API around it.</p>
          <div className="feature-list">
            <div><ScanSearch size={18} /> Visual embeddings + object localisation in ~50 ms</div>
            <div><Barcode size={18} /> EAN-13 / UPC-A / EAN-8 barcode decoding</div>
            <div><Bot size={18} /> Live camera recognition — names any object with Gemini AI</div>
            <div><Palette size={18} /> Shop by colour and search by image</div>
            <div><Gauge size={18} /> Live progress, analytics and feedback learning</div>
          </div>
        </div>
        <div className="row" style={{ color: "#7f90a9", fontSize: 12 }}><ShieldCheck size={14} /> Rotating refresh tokens · role-based access · audit trail</div>
      </section>
      <section className="auth-form-wrap">{children}</section>
    </div>
  );
}

export function Login() {
  const login = useAuth((s) => s.login);
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e, creds = form) {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(creds.email, creds.password);
      navigate(location.state?.from || "/", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit}>
        <Link to="/" className="subtle" style={{ fontSize: 13 }}>← Back to home</Link>
        <div>
          <h2>Welcome back</h2>
          <p className="muted" style={{ margin: "6px 0 0" }}>Sign in to your VisionCart workspace.</p>
        </div>
        {error && <Alert tone="bad">{error}</Alert>}
        <label className="field"><span>Email</span>
          <div className="input-icon"><Mail size={16} /><input className="input" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" /></div>
        </label>
        <label className="field"><span>Password</span>
          <div className="input-icon"><Lock size={16} /><input className="input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••" /></div>
        </label>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? <Spinner size={16} /> : null} Sign in</button>
        <p className="muted" style={{ margin: 0, textAlign: "center" }}>New here? <Link to="/register" style={{ color: "var(--accent)", fontWeight: 600 }}>Create an account</Link></p>
        {import.meta.env.DEV && (
          <>
            <div className="divider">Demo accounts (local development)</div>
            <div className="demo-accounts">
              {DEMO.map((d) => (
                <button type="button" key={d.email} className="demo-account" disabled={busy} onClick={() => { setForm(d); submit(null, d); }}>
                  <span className="avatar">{d.label.slice(0, 2).toUpperCase()}</span>
                  <span style={{ flex: 1 }}><strong style={{ display: "block", fontSize: 13 }}>{d.label}</strong><span className="subtle" style={{ fontSize: 12 }}>{d.note}</span></span>
                  <span className="subtle mono" style={{ fontSize: 11 }}>{d.email}</span>
                </button>
              ))}
            </div>
            <p className="subtle" style={{ fontSize: 11.5, margin: 0, textAlign: "center" }}>Created by <span className="mono">npm run seed</span> in backend/</p>
          </>
        )}
      </form>
    </AuthLayout>
  );
}

export function Register() {
  const register = useAuth((s) => s.register);
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", password: "", company: "", accountType: "user" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const strong = form.password.length >= 8 && /[A-Za-z]/.test(form.password) && /\d/.test(form.password);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = { ...form, company: form.company || undefined };
      await register(payload);
      navigate("/scan", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit}>
        <Link to="/" className="subtle" style={{ fontSize: 13 }}>← Back to home</Link>
        <div>
          <h2>Create your account</h2>
          <p className="muted" style={{ margin: "6px 0 0" }}>Start identifying products in seconds.</p>
        </div>
        {error && <Alert tone="bad">{error}</Alert>}
        <div className="segmented" style={{ width: "100%" }}>
          <button type="button" style={{ flex: 1, justifyContent: "center" }} className={form.accountType === "user" ? "active" : ""} onClick={() => setForm({ ...form, accountType: "user" })}><User size={14} /> Shopper</button>
          <button type="button" style={{ flex: 1, justifyContent: "center" }} className={form.accountType === "business" ? "active" : ""} onClick={() => setForm({ ...form, accountType: "business" })}><Building2 size={14} /> Business</button>
        </div>
        <label className="field"><span>Full name</span><input className="input" required minLength={2} value={form.name} onChange={set("name")} autoComplete="name" /></label>
        {form.accountType === "business" && <label className="field"><span>Company</span><input className="input" value={form.company} onChange={set("company")} autoComplete="organization" /></label>}
        <label className="field"><span>Email</span><input className="input" type="email" required value={form.email} onChange={set("email")} autoComplete="email" /></label>
        <label className="field"><span>Password</span>
          <input className="input" type="password" required minLength={8} value={form.password} onChange={set("password")} autoComplete="new-password" />
          <small className={form.password && !strong ? "error" : ""}>At least 8 characters with a letter and a number.</small>
        </label>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy || !strong}>{busy ? <Spinner size={16} /> : null} Create account</button>
        <p className="muted" style={{ margin: 0, textAlign: "center" }}>Already have an account? <Link to="/login" style={{ color: "var(--accent)", fontWeight: 600 }}>Sign in</Link></p>
      </form>
    </AuthLayout>
  );
}
