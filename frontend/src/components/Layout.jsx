import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Bot, Camera, ChevronRight, Cpu, LogOut, Menu, Moon, ScanSearch, Search, Settings, Sun } from "lucide-react";
import api from "../lib/api";
import { initials, modelLabel } from "../lib/format";
import { useAuth } from "../store/auth";
import { useUI } from "../store/ui";
import CommandPalette from "./CommandPalette";
import { navFor, titleFor } from "./nav";
import { Badge } from "./ui";

function useHealth() {
  const [health, setHealth] = useState(null);
  useEffect(() => {
    let live = true;
    const load = () => api.get("/health").then(({ data }) => live && setHealth(data)).catch(() => live && setHealth({ status: "unhealthy" }));
    load();
    const t = setInterval(load, 30000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return health;
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme, setPalette, sidebarOpen, setSidebar } = useUI();
  const location = useLocation();
  const navigate = useNavigate();
  const health = useHealth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => { setSidebar(false); setMenuOpen(false); window.scrollTo(0, 0); }, [location.pathname, setSidebar]);
  useEffect(() => {
    const close = (e) => menuRef.current && !menuRef.current.contains(e.target) && setMenuOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const aiUp = health?.aiService?.status === "healthy";
  const resolvedDark = document.documentElement.dataset.theme !== "light";

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`} aria-label="Main navigation">
        <Link to="/" className="brand"><div className="brand-mark"><ScanSearch size={20} /></div><span>VisionCart <b>AI</b></span></Link>
        {navFor(user).map((group) => (
          <div key={group.group}>
            <div className="side-label">{group.group.toUpperCase()}</div>
            {group.items.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}>
                <Icon size={17} /> {label}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="side-bottom">
          <div className="engine-card" aria-live="polite">
            <div className="engine-row"><Cpu size={14} /> Vision engine <strong className="row" style={{ gap: 6 }}><span className={`dot ${health ? (aiUp ? "good live" : "bad") : "warn"}`} />{health ? (aiUp ? "Online" : "Offline") : "…"}</strong></div>
            <div className="engine-row" title={health?.visionAI?.configuredModel || ""}><Bot size={14} /> AI vision <strong>{health?.visionAI?.enabled ? "On" : "Off"}</strong></div>
            {health?.visionAI?.enabled && <div className="engine-row subtle" style={{ fontSize: 11 }}>{modelLabel(health.visionAI.model)}</div>}
            {health?.index?.vectors > 0 && <div className="engine-row subtle" style={{ fontSize: 11 }}>{health.index.vectors} vectors · {health.index.model}</div>}
          </div>
        </div>
      </aside>
      <div className={`scrim ${sidebarOpen ? "open" : ""}`} onClick={() => setSidebar(false)} />

      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon menu-btn" onClick={() => setSidebar(true)} aria-label="Open navigation"><Menu size={19} /></button>
          <div className="crumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{titleFor(location.pathname)}</strong></div>
          <div className="top-right">
            <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Search (Command K)">
              <Search size={15} /> <span className="label">Search products, pages…</span> <span className="kbd">⌘K</span>
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => navigate("/scan")}><Camera size={15} /> <span className="hide-sm">Scan</span></button>
            <button className="btn btn-ghost btn-icon" onClick={toggleTheme} aria-label={`Switch to ${resolvedDark ? "light" : "dark"} theme`} title={`Theme: ${theme}`}>
              {resolvedDark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <div className="user-menu" ref={menuRef}>
              <button className="btn btn-ghost btn-icon" onClick={() => setMenuOpen((o) => !o)} aria-label="Account menu" aria-expanded={menuOpen}>
                <span className="avatar">{initials(user?.name)}</span>
              </button>
              {menuOpen && (
                <div className="dropdown">
                  <div className="dropdown-head">
                    <strong style={{ display: "block" }}>{user?.name}</strong>
                    <span className="subtle" style={{ fontSize: 12.5 }}>{user?.email}</span>
                    <div style={{ marginTop: 8 }}><Badge tone="accent">{user?.role}</Badge></div>
                  </div>
                  <button className="dropdown-item" onClick={() => navigate("/settings")}><Settings size={15} /> Settings</button>
                  <button className="dropdown-item" onClick={async () => { await logout(); navigate("/"); }}><LogOut size={15} /> Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="content" key={location.pathname}>
          <Outlet context={{ health }} />
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
