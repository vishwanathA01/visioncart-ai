import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ScanSearch } from "lucide-react";
import Layout from "./components/Layout";
import Toaster from "./components/Toaster";
import { Spinner } from "./components/ui";
import { useAuth, hasRole } from "./store/auth";

const Landing = lazy(() => import("./pages/Landing"));
const Login = lazy(() => import("./pages/Auth").then((m) => ({ default: m.Login })));
const Register = lazy(() => import("./pages/Auth").then((m) => ({ default: m.Register })));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Scanner = lazy(() => import("./pages/Scanner"));
const LiveScan = lazy(() => import("./pages/LiveScan"));
const ScanResult = lazy(() => import("./pages/ScanResult"));
const History = lazy(() => import("./pages/History"));
const Catalog = lazy(() => import("./pages/Catalog"));
const ProductDetail = lazy(() => import("./pages/ProductDetail"));
const Discover = lazy(() => import("./pages/Discover"));
const Saved = lazy(() => import("./pages/Saved"));
const Developer = lazy(() => import("./pages/Developer"));
const Settings = lazy(() => import("./pages/Settings"));
const AdminAnalytics = lazy(() => import("./pages/admin/Analytics"));
const AdminUsers = lazy(() => import("./pages/admin/Users"));
const AdminAudit = lazy(() => import("./pages/admin/Audit"));
const AdminSystem = lazy(() => import("./pages/admin/System"));
const NotFound = lazy(() => import("./pages/NotFound"));

function Splash() {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <div className="row" style={{ gap: 12, color: "var(--text-2)" }}>
        <div className="brand-mark"><ScanSearch size={20} /></div>
        <Spinner /> Loading VisionCart…
      </div>
    </div>
  );
}

function RequireAuth({ children, roles }) {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === "loading") return <Splash />;
  if (status !== "authenticated") {
    // Visitors who aren't signed in get the public home page at "/"; everything else asks them to sign in.
    if (location.pathname === "/" && !roles) return <Landing />;
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  if (roles && !hasRole(user, ...roles)) return <Navigate to="/" replace />;
  return children;
}

function GuestOnly({ children }) {
  const { status } = useAuth();
  if (status === "loading") return <Splash />;
  if (status === "authenticated") return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const bootstrap = useAuth((s) => s.bootstrap);
  useEffect(() => { bootstrap(); }, [bootstrap]);

  return (
    <>
      <Suspense fallback={<Splash />}>
        <Routes>
          <Route path="/welcome" element={<Landing />} />
          <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
          <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route index element={<Dashboard />} />
            <Route path="live" element={<LiveScan />} />
            <Route path="scan" element={<Scanner />} />
            <Route path="scan/:id" element={<ScanResult />} />
            <Route path="history" element={<History />} />
            <Route path="catalog" element={<Catalog />} />
            <Route path="catalog/:slug" element={<ProductDetail />} />
            <Route path="discover" element={<Discover />} />
            <Route path="saved" element={<Saved />} />
            <Route path="developer" element={<Developer />} />
            <Route path="settings" element={<Settings />} />
            <Route path="admin" element={<RequireAuth roles={["admin"]}><AdminAnalytics /></RequireAuth>} />
            <Route path="admin/users" element={<RequireAuth roles={["admin"]}><AdminUsers /></RequireAuth>} />
            <Route path="admin/audit" element={<RequireAuth roles={["admin"]}><AdminAudit /></RequireAuth>} />
            <Route path="admin/system" element={<RequireAuth roles={["admin"]}><AdminSystem /></RequireAuth>} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
      <Toaster />
    </>
  );
}
