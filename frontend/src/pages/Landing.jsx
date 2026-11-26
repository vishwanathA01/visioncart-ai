import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, Barcode, Bot, Check, ChevronRight, Code, Copy, Gauge, Heart, ImagePlus, Layers, Menu, Palette, Radio,
  ScanSearch, ShieldCheck, Sparkles, ThumbsUp, X, Zap,
} from "lucide-react";
import api, { assetUrl, errorMessage } from "../lib/api";
import { money, modelLabel } from "../lib/format";
import { useAuth } from "../store/auth";
import { prepareImage } from "../lib/image";
import samples from "../data/samples.json";
import "./landing.css";

// Real outputs of the VisionCart engine on the bundled sample photos (bbox, best match, score, colours).
const SCENES = [
  { img: "/samples/sneaker-street.jpg", bbox: [0.1914, 0.3945, 0.6172, 0.3789], name: "Strider Run Pro — Crimson", score: 0.82, tag: "Footwear", colors: ["#c42030", "#f4f2f0", "#a12330", "#252227"] },
  { img: "/samples/headphones-desk.jpg", bbox: [0.1758, 0.1914, 0.5508, 0.5508], name: "Sonora Studio ANC Headphones", score: 0.83, tag: "Audio", colors: ["#181f2f", "#4e5869", "#a09e9a"] },
  { img: "/samples/watch-closeup.jpg", bbox: [0.3047, 0.0078, 0.3867, 0.9531], name: "Pulsewear Active Smartwatch", score: 0.99, tag: "Wearables", colors: ["#010203", "#029cf1", "#bdc6d3"] },
  { img: "/samples/camera-small.jpg", bbox: [0.1719, 0.418, 0.4023, 0.3398], name: "Framewise M20 Mirrorless", score: 0.84, tag: "Cameras", colors: ["#242227", "#841a1b", "#cdcfd5"] },
];
const TRY_SAMPLES = ["sneaker-street", "bottle-table", "camera-small", "barcode-label", "backpack-park", "unknown-lamp"]
  .map((key) => samples.find((s) => s.file.includes(key))).filter(Boolean);

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ------------------------------------------------------------------ effects */

function useReveal(rootRef) {
  useEffect(() => {
    const nodes = rootRef.current?.querySelectorAll(".reveal") || [];
    if (reducedMotion() || !("IntersectionObserver" in window)) {
      nodes.forEach((n) => n.classList.add("is-in"));
      return undefined;
    }
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
    }), { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [rootRef]);
}

/** Drifting "embedding space" constellation that reacts to the pointer. */
function ParticleField() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const still = reducedMotion();
    const mouse = { x: -9999, y: -9999 };
    let w = 0; let h = 0; let raf = 0; let visible = true; let pts = [];

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = rect.width; h = rect.height;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.max(28, Math.min(84, Math.round(w / 17)));
      if (pts.length !== n) {
        pts = Array.from({ length: n }, () => ({
          x: Math.random() * w, y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.28, vy: (Math.random() - 0.5) * 0.28,
          r: Math.random() * 1.5 + 0.7, warm: Math.random() < 0.28,
        }));
      }
    }

    function draw() {
      ctx.clearRect(0, 0, w, h);
      for (const p of pts) {
        if (!still) { p.x += p.vx; p.y += p.vy; }
        if (p.x < 0 || p.x > w) p.vx *= -1;
        if (p.y < 0 || p.y > h) p.vy *= -1;
      }
      const LINK = 128;
      for (let i = 0; i < pts.length; i += 1) {
        for (let j = i + 1; j < pts.length; j += 1) {
          const dx = pts[i].x - pts[j].x; const dy = pts[i].y - pts[j].y;
          const d = Math.hypot(dx, dy);
          if (d < LINK) {
            ctx.strokeStyle = `rgba(110, 160, 235, ${(1 - d / LINK) * 0.16})`;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[j].x, pts[j].y); ctx.stroke();
          }
        }
        const md = Math.hypot(pts[i].x - mouse.x, pts[i].y - mouse.y);
        if (md < 190) {
          ctx.strokeStyle = `rgba(242, 179, 78, ${(1 - md / 190) * 0.45})`;
          ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
        }
      }
      for (const p of pts) {
        ctx.fillStyle = p.warm ? "rgba(246, 186, 92, 0.9)" : "rgba(140, 186, 255, 0.75)";
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      if (!still && visible) raf = requestAnimationFrame(draw);
    }

    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left; mouse.y = e.clientY - rect.top;
      if (still) draw();
    };
    const onLeave = () => { mouse.x = -9999; mouse.y = -9999; };
    const io = new IntersectionObserver(([entry]) => {
      const was = visible; visible = entry.isIntersecting;
      if (visible && !was && !still) raf = requestAnimationFrame(draw);
    });
    resize(); draw();
    io.observe(canvas);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove);
    document.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf); io.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);
  return <canvas ref={ref} className="l-particles" aria-hidden="true" />;
}

function MiniRing({ value, size = 46 }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="l-ring" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,.12)" strokeWidth="5" fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke="url(#lgrad)" strokeWidth="5" fill="none" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - value)} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: "stroke-dashoffset .9s cubic-bezier(.2,.8,.2,1)" }} />
      <defs><linearGradient id="lgrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f7c46c" /><stop offset="1" stopColor="#e5822a" /></linearGradient></defs>
      <text x="50%" y="54%" textAnchor="middle" dominantBaseline="middle" fill="#fff" fontSize="12" fontWeight="800">{Math.round(value * 100)}</text>
    </svg>
  );
}

/** Animated phone mock-up running a live scan over real sample photos. */
function HeroDevice({ showcase }) {
  const [index, setIndex] = useState(0);
  const [locked, setLocked] = useState(reducedMotion());
  useEffect(() => {
    if (reducedMotion()) return undefined;
    let lockTimer = setTimeout(() => setLocked(true), 1100);
    const cycle = setInterval(() => {
      setLocked(false);
      setIndex((i) => (i + 1) % SCENES.length);
      clearTimeout(lockTimer);
      lockTimer = setTimeout(() => setLocked(true), 1100);
    }, 4200);
    return () => { clearInterval(cycle); clearTimeout(lockTimer); };
  }, []);
  const scene = SCENES[index];
  const box = locked ? scene.bbox : [0.1, 0.1, 0.8, 0.8];

  return (
    <div className="l-device-wrap reveal" data-delay="2">
      <div className="l-device">
        <div className="l-device-notch" />
        <div className="l-app-top">
          <span className="l-live"><i /> LIVE</span>
          <span className="l-app-meta">5.0 fps · 31 ms</span>
        </div>
        <div className="l-cam">
          {SCENES.map((s, k) => <img key={s.img} src={s.img} alt="" className={k === index ? "on" : ""} />)}
          {!locked && <div className="l-scanline" />}
          <div className={`l-box ${locked ? "locked" : ""}`} style={{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${box[2] * 100}%`, height: `${box[3] * 100}%` }}>
            <span className="l-box-tag">{locked ? `${scene.name} · ${Math.round(scene.score * 100)}%` : "Analysing…"}</span>
          </div>
        </div>
        <div className="l-sheet">
          <div className="l-sheet-row">
            <MiniRing value={locked ? scene.score : 0} />
            <div className="l-sheet-text">
              <small>{scene.tag} · catalogue match</small>
              <strong>{locked ? scene.name : "Recognising…"}</strong>
            </div>
          </div>
          <div className="l-sheet-colors">
            {scene.colors.map((c, k) => <span key={c} className={locked ? "on" : ""} style={{ background: c, transitionDelay: `${k * 90}ms` }} />)}
          </div>
          <div className="l-sheet-btn"><ScanSearch size={14} /> Save scan</div>
        </div>
      </div>

      <div className="l-float l-float-a">
        <span className="l-float-icon blue"><Barcode size={16} /></span>
        <div><small>Barcode · EAN-13</small><strong className="mono">2 020100 000043</strong><em>HydroPeak Bottle — Glacier ✓</em></div>
      </div>
      <div className="l-float l-float-b">
        <span className="l-float-icon violet"><Bot size={16} /></span>
        <div><small>AI vision</small><strong>“Desk lamp”</strong><em>Names anything — even if it isn't stocked</em></div>
      </div>
      <div className="l-float l-float-c">
        <small>Visually similar</small>
        <div className="l-float-thumbs">
          {(showcase?.length ? showcase.slice(0, 4).map((p) => assetUrl(p.image)) : SCENES.map((s) => s.img)).map((src) => <img key={src} src={src} alt="" />)}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ try it */

function TryDemo({ authed }) {
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const inputRef = useRef(null);

  const run = useCallback(async (file) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif|bmp)$/.test(file.type)) { setError("Please use a JPEG, PNG, WEBP, GIF or BMP image."); return; }
    if (file.size > 25 * 1024 * 1024) { setError("That image is over 25 MB."); return; }
    setPreview(URL.createObjectURL(file));
    setLoading(true); setError(""); setResult(null);
    try {
      const form = new FormData();
      form.append("image", await prepareImage(file));
      const { data } = await api.post("/public/try", form, { timeout: 20000 });
      setResult(data.data);
    } catch (err) {
      setError(errorMessage(err, "The demo is unavailable right now."));
    } finally {
      setLoading(false);
    }
  }, []);

  const trySample = async (s) => {
    try {
      const blob = await fetch(s.file).then((r) => r.blob());
      run(new File([blob], s.file.split("/").pop(), { type: blob.type || "image/jpeg" }));
    } catch { setError("Could not load that sample."); }
  };

  useEffect(() => {
    const onPaste = (e) => {
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));
      if (file) run(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [run]);

  const top = result?.results?.[0];
  const matched = top && top.score >= 0.45;

  return (
    <div className="l-try reveal">
      <div className="l-try-left">
        <div
          className={`l-drop ${drag ? "drag" : ""}`}
          role="button" tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); run(e.dataTransfer.files?.[0]); }}
        >
          <input ref={inputRef} type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif,image/bmp" onChange={(e) => { run(e.target.files?.[0]); e.target.value = ""; }} />
          <span className="l-drop-icon"><ImagePlus size={26} /></span>
          <strong>Drop a photo here</strong>
          <span>or click to browse · paste with ⌘V</span>
        </div>
        <div className="l-try-samples">
          <small>Or try one of these</small>
          <div className="l-try-grid">
            {TRY_SAMPLES.map((s) => (
              <button key={s.file} onClick={() => trySample(s)} disabled={loading} title={s.title}>
                <img src={s.file} alt={s.title} loading="lazy" />
                <span>{s.title}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="l-try-right">
        {!preview ? (
          <div className="l-try-empty">
            <Sparkles size={22} />
            <strong>Your result appears here</strong>
            <span>We'll find the object, extract its colours, read any barcode and match it against the demo catalogue — in milliseconds. Nothing you upload is stored.</span>
          </div>
        ) : (
          <>
            <div className="l-try-stage">
              <div className="l-try-frame">
                <img src={preview} alt="Your upload" />
                {loading && <div className="l-scanline" />}
                {result?.objectFound && (
                  <div className="l-box locked" style={{ left: `${result.bbox[0] * 100}%`, top: `${result.bbox[1] * 100}%`, width: `${result.bbox[2] * 100}%`, height: `${result.bbox[3] * 100}%` }}>
                    <span className="l-box-tag">{matched ? `${top.product.brandName || "Match"} · ${Math.round(top.score * 100)}%` : "Object detected"}</span>
                  </div>
                )}
              </div>
            </div>
            {error && <div className="l-try-error">{error}</div>}
            {result && (
              <div className="l-try-result">
                <div className="l-try-meta">
                  <span><Zap size={13} /> {result.latencyMs} ms</span>
                  {result.barcode?.code && <span><Barcode size={13} /> {result.barcode.symbology} {result.barcode.code}</span>}
                  <span className="l-try-colors">{result.colors.map((c) => <i key={c.hex} style={{ background: c.hex }} title={`${c.name} ${c.hex}`} />)}</span>
                </div>
                {matched ? (
                  <div className="l-try-match">
                    <img src={assetUrl(top.product.image)} alt="" />
                    <div>
                      <small>{top.confidence} confidence match</small>
                      <strong>{top.product.name}</strong>
                      <span>{top.product.brandName} · {top.product.categoryName} · {money(top.product.price, top.product.currency)}</span>
                    </div>
                    <MiniRing value={top.score} size={52} />
                  </div>
                ) : (
                  <div className="l-try-nomatch">
                    <Bot size={18} />
                    <div><strong>Not in the demo catalogue.</strong><span>Create a free account and AI vision will name <em>any</em> object — like this one.</span></div>
                  </div>
                )}
                {result.results.slice(matched ? 1 : 0, 3).map((r) => (
                  <div key={r.product._id} className="l-try-alt">
                    <img src={assetUrl(r.product.image)} alt="" />
                    <span>{r.product.name}</span>
                    <div className="l-bar"><i style={{ width: `${Math.round(r.score * 100)}%` }} /></div>
                    <b>{Math.round(r.score * 100)}%</b>
                  </div>
                ))}
                <Link to={authed ? "/live" : "/register"} className="l-btn l-btn-primary l-btn-block">
                  {authed ? "Open live scan" : "Unlock live camera + AI naming — free"} <ArrowRight size={16} />
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ page */

const FEATURES = [
  { icon: Radio, title: "Live recognition", text: "Point your camera and predictions update about five times a second. No shutter, no waiting.", art: "live", wide: true },
  { icon: Bot, title: "Names anything", text: "AI vision identifies products, food, plants and gadgets — and reads brands and model numbers.", art: "ai" },
  { icon: Barcode, title: "Barcode decoding", text: "EAN-13, UPC-A and EAN-8 are decoded on the server and live in the browser.", art: "barcode" },
  { icon: Palette, title: "Shop by colour", text: "Every product's dominant colours are extracted in CIELAB, so you can search by any shade.", art: "colors" },
  { icon: ThumbsUp, title: "Learns from you", text: "Confirm a match and that photo joins the index — the next similar scan matches better.", art: "learn" },
  { icon: Code, title: "Developer API", text: "Scoped API keys, monthly quotas, live progress over SSE and a synchronous mode.", art: "api", wide: true },
];

const STEPS = [
  { icon: ScanSearch, title: "Localise", text: "Find the object and crop away the background." },
  { icon: Layers, title: "Embed", text: "Describe colour, shape, texture and silhouette as a 527-d vector." },
  { icon: Barcode, title: "Decode", text: "Read any EAN or UPC barcode in view." },
  { icon: Bot, title: "Identify", text: "AI vision names the object and reads printed text." },
  { icon: Sparkles, title: "Rank", text: "Fuse every signal into one calibrated confidence." },
];

function FeatureArt({ kind }) {
  if (kind === "live") {
    return (
      <div className="l-art-live">
        {SCENES.slice(0, 3).map((s, i) => (
          <div key={s.img} className="l-art-tile">
            <img src={s.img} alt="" loading="lazy" />
            {i === 1 && <div className="l-scanline" />}
            <div className="l-box locked" style={{ left: `${s.bbox[0] * 100}%`, top: `${s.bbox[1] * 100}%`, width: `${s.bbox[2] * 100}%`, height: `${s.bbox[3] * 100}%` }}>
              <span className="l-box-tag">{s.tag} · {Math.round(s.score * 100)}%</span>
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (kind === "ai") {
    return <div className="l-art-chips">{["Desk lamp", "Over-ear headphones", "Low-top sneaker", "Smartwatch", "Insulated bottle"].map((t, i) => <span key={t} style={{ animationDelay: `${i * 0.6}s` }}><Bot size={12} /> {t}</span>)}</div>;
  }
  if (kind === "barcode") {
    const bars = "10100011010111101001101100100110110001010101000010100010010011101011100101101100101".split("");
    return <div className="l-art-barcode">{bars.map((b, i) => <i key={i} className={b === "1" ? "on" : ""} />)}<span className="l-laser" /></div>;
  }
  if (kind === "colors") {
    return <div className="l-art-colors">{["#c42030", "#f07a1a", "#f5d90a", "#2e9e4f", "#118a8a", "#2563eb", "#7a3fd1", "#f06aa6"].map((c, i) => <span key={c} style={{ background: c, animationDelay: `${i * 0.12}s` }} />)}</div>;
  }
  if (kind === "learn") {
    return <div className="l-art-learn"><span className="l-pulse"><ThumbsUp size={18} /></span><span className="l-plus">+1 vector</span><span className="l-plus l-plus-2">match ↑</span></div>;
  }
  return (
    <pre className="l-art-code"><span className="c-k">curl</span> -X POST <span className="c-s">"…/recognition/identify?wait=true"</span>{"\n"}  -H <span className="c-s">"x-api-key: $KEY"</span> -F <span className="c-s">"image=@photo.jpg"</span>{"\n"}<span className="c-c"># → {"{"} bestMatch, score, signals, reasons {"}"}</span></pre>
  );
}

function CopyCode({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button className="l-copy" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? "Copied" : "Copy"}
    </button>
  );
}

export default function Landing() {
  const { status } = useAuth();
  const authed = status === "authenticated";
  const rootRef = useRef(null);
  const heroRef = useRef(null);
  const [overview, setOverview] = useState(null);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useReveal(rootRef);

  useEffect(() => {
    document.title = "VisionCart AI — point your camera at anything";
    api.get("/public/overview").then(({ data }) => setOverview(data.data)).catch(() => {});
    const onScroll = () => setScrolled(window.scrollY > 12);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); document.title = "VisionCart AI"; };
  }, []);

  const onHeroMove = (e) => {
    if (reducedMotion() || !heroRef.current) return;
    const r = heroRef.current.getBoundingClientRect();
    heroRef.current.style.setProperty("--rx", `${(((e.clientY - r.top) / r.height) - 0.5) * -8}deg`);
    heroRef.current.style.setProperty("--ry", `${(((e.clientX - r.left) / r.width) - 0.5) * 12}deg`);
  };

  const primary = authed ? { to: "/live", label: "Open live scan" } : { to: "/register", label: "Start scanning free" };
  const aiModel = overview?.aiVision?.enabled ? modelLabel(overview.aiVision.model) : null;
  const curl = `curl -X POST "${window.location.origin}/api/v1/recognition/identify?wait=true" \\\n  -H "x-api-key: $VISIONCART_KEY" \\\n  -F "image=@product.jpg"`;

  return (
    <div className="landing" ref={rootRef}>
      <header className={`l-nav ${scrolled ? "scrolled" : ""}`}>
        <div className="l-container l-nav-inner">
          <Link to="/" className="l-brand"><span className="l-brand-mark"><ScanSearch size={19} /></span>VisionCart <b>AI</b></Link>
          <nav className={`l-links ${menu ? "open" : ""}`} onClick={() => setMenu(false)}>
            <a href="#try">Try it</a>
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#developers">Developers</a>
            {!authed && <Link to="/login" className="l-mobile-only">Sign in</Link>}
          </nav>
          <div className="l-nav-cta">
            {authed ? <Link to="/" className="l-btn l-btn-primary l-btn-sm">Open dashboard <ArrowRight size={15} /></Link> : (
              <>
                <Link to="/login" className="l-signin">Sign in</Link>
                <Link to="/register" className="l-btn l-btn-primary l-btn-sm">Get started</Link>
              </>
            )}
            <button className="l-menu" onClick={() => setMenu((m) => !m)} aria-label="Menu">{menu ? <X size={20} /> : <Menu size={20} />}</button>
          </div>
        </div>
      </header>

      <section className="l-hero" ref={heroRef} onPointerMove={onHeroMove}>
        <ParticleField />
        <div className="l-aurora" aria-hidden="true"><i /><i /><i /></div>
        <div className="l-floor" aria-hidden="true" />
        <div className="l-container l-hero-inner">
          <div className="l-hero-copy">
            <a href="#try" className="l-announce reveal"><span className="l-tag">New</span> Live recognition{aiModel ? ` with ${aiModel}` : ""} <ChevronRight size={14} /></a>
            <h1 className="reveal" data-delay="1">Point your camera <span className="l-nw">at anything.</span><br /><span className="l-gradient">Know exactly <span className="l-nw">what it is.</span></span></h1>
            <p className="reveal" data-delay="2">VisionCart recognises objects in real time — matching products against your catalogue, reading barcodes and naming everything else with AI. Right in your browser.</p>
            <div className="l-cta-row reveal" data-delay="3">
              <Link to={primary.to} className="l-btn l-btn-primary l-btn-lg">{primary.label} <ArrowRight size={18} /></Link>
              <a href="#try" className="l-btn l-btn-glass l-btn-lg"><ImagePlus size={18} /> Try without signing up</a>
            </div>
            <div className="l-trust reveal" data-delay="4">
              <span><Check size={14} /> Free account</span>
              <span><Check size={14} /> Works on phone &amp; desktop</span>
              <span><ShieldCheck size={14} /> Live frames never stored</span>
            </div>
          </div>
          <HeroDevice showcase={overview?.showcase} />
        </div>
        {overview?.showcase?.length > 0 && (
          <div className="l-marquee" aria-label="Products in the demo catalogue">
            <div className="l-marquee-track">
              {[...overview.showcase, ...overview.showcase].map((p, i) => (
                <div className="l-marquee-item" key={`${p.slug}-${i}`}><img src={assetUrl(p.image)} alt="" /><span>{p.name}</span></div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section id="try" className="l-section">
        <div className="l-container">
          <div className="l-section-head reveal">
            <span className="l-eyebrow"><Zap size={13} /> Try it now</span>
            <h2>See it work in <span className="l-gradient">under a second</span></h2>
            <p>No account needed. Drop any photo or pick a sample — the real recognition engine answers instantly.</p>
          </div>
          <TryDemo authed={authed} />
        </div>
      </section>

      <section id="features" className="l-section">
        <div className="l-container">
          <div className="l-section-head reveal">
            <span className="l-eyebrow"><Sparkles size={13} /> Features</span>
            <h2>Everything you need to <span className="l-gradient">recognise anything</span></h2>
            <p>One platform for live scanning, visual search, catalogue management and developer access.</p>
          </div>
          <div className="l-bento">
            {FEATURES.map(({ icon: Icon, title, text, art, wide }, i) => (
              <article key={title} className={`l-card reveal ${wide ? "wide" : ""}`} data-delay={String((i % 3) + 1)}>
                <div className="l-card-art"><FeatureArt kind={art} /></div>
                <div className="l-card-body">
                  <span className="l-card-icon"><Icon size={18} /></span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="l-section">
        <div className="l-container">
          <div className="l-section-head reveal">
            <span className="l-eyebrow"><Layers size={13} /> How it works</span>
            <h2>From pixels to a <span className="l-gradient">confident answer</span></h2>
            <p>Every frame runs through the same pipeline. Each signal is calibrated, so a match score means something.</p>
          </div>
          <div className="l-steps">
            <div className="l-steps-line" aria-hidden="true"><i /></div>
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <div key={title} className="l-step reveal" data-delay={String(i + 1)}>
                <span className="l-step-node"><Icon size={20} /><b>{i + 1}</b></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="l-section l-stats-section">
        <div className="l-container l-stats reveal">
          <div><strong>~30<small>ms</small></strong><span>to analyse a live frame</span></div>
          <div><strong>5<small>fps</small></strong><span>live predictions</span></div>
          <div><strong>527</strong><span>dimensions per visual embedding</span></div>
          <div><strong>{overview?.products ?? "—"}</strong><span>products in the demo catalogue</span></div>
        </div>
      </section>

      <section id="developers" className="l-section">
        <div className="l-container l-dev">
          <div className="reveal">
            <span className="l-eyebrow"><Code size={13} /> Developers</span>
            <h2>Recognition in <span className="l-gradient">one request</span></h2>
            <p>Create a scoped API key in the dashboard and call the same engine from your own app, website or warehouse scanner.</p>
            <ul className="l-checklist">
              <li><Check size={16} /> Scoped, hashed API keys with monthly quotas</li>
              <li><Check size={16} /> Synchronous <code>?wait=true</code> or async jobs with live SSE progress</li>
              <li><Check size={16} /> Signal breakdown and reasons with every match</li>
              <li><Check size={16} /> Catalogue, colour and visual search endpoints</li>
            </ul>
            <Link to={authed ? "/developer" : "/register"} className="l-btn l-btn-glass">Get an API key <ArrowRight size={16} /></Link>
          </div>
          <div className="l-code reveal" data-delay="2">
            <div className="l-code-head"><span /><span /><span /><em>identify.sh</em><CopyCode text={curl} /></div>
            <pre>
              <span className="c-k">curl</span> -X POST <span className="c-s">"{window.location.origin}/api/v1/recognition/identify?wait=true"</span> \{"\n"}
              {"  "}-H <span className="c-s">"x-api-key: $VISIONCART_KEY"</span> \{"\n"}
              {"  "}-F <span className="c-s">"image=@product.jpg"</span>{"\n\n"}
              <span className="c-c"># Response (abridged)</span>{"\n"}
              {"{"} <span className="c-p">"bestMatch"</span>: {"{"} <span className="c-p">"name"</span>: <span className="c-s">"Strider Run Pro — Crimson"</span> {"}"},{"\n"}
              {"  "}<span className="c-p">"results"</span>: [{"{"} <span className="c-p">"score"</span>: <span className="c-n">0.82</span>, <span className="c-p">"confidence"</span>: <span className="c-s">"high"</span>,{"\n"}
              {"    "}<span className="c-p">"reasons"</span>: [<span className="c-s">"Visual similarity 91%"</span>] {"}"}],{"\n"}
              {"  "}<span className="c-p">"timings"</span>: {"{"} <span className="c-p">"totalMs"</span>: <span className="c-n">31</span> {"}"} {"}"}
            </pre>
          </div>
        </div>
      </section>

      <section className="l-section">
        <div className="l-container">
          <div className="l-final reveal">
            <div className="l-final-glow" aria-hidden="true" />
            <Gauge size={30} className="l-final-icon" />
            <h2>Ready to see what your camera sees?</h2>
            <p>Create a free account and start a live scan in under a minute.</p>
            <div className="l-cta-row" style={{ justifyContent: "center" }}>
              <Link to={primary.to} className="l-btn l-btn-primary l-btn-lg">{primary.label} <ArrowRight size={18} /></Link>
              {!authed && <Link to="/login" className="l-btn l-btn-glass l-btn-lg">I already have an account</Link>}
            </div>
          </div>
        </div>
      </section>

      <footer className="l-footer">
        <div className="l-container l-footer-inner">
          <div>
            <Link to="/" className="l-brand"><span className="l-brand-mark"><ScanSearch size={19} /></span>VisionCart <b>AI</b></Link>
            <p>Real-time object recognition, visual search and catalogue intelligence.</p>
          </div>
          <div className="l-footer-links">
            <div><strong>Product</strong><a href="#try">Try it</a><a href="#features">Features</a><Link to={authed ? "/live" : "/register"}>Live scan</Link></div>
            <div><strong>Account</strong><Link to="/login">Sign in</Link><Link to="/register">Create account</Link><Link to={authed ? "/developer" : "/register"}>API keys</Link></div>
          </div>
        </div>
        <div className="l-container l-footer-bottom">
          <span>© {new Date().getFullYear()} VisionCart AI</span>
          <span className="row"><Heart size={13} /> Frames analysed in memory — never stored</span>
        </div>
      </footer>
    </div>
  );
}
