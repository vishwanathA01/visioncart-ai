import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { Boxes, Camera, LogOut, Moon, Search, Tag } from "lucide-react";
import api, { assetUrl } from "../lib/api";
import { useDebounced } from "../hooks/useFetch";
import { useAuth } from "../store/auth";
import { useUI } from "../store/ui";
import { navFor } from "./nav";

export default function CommandPalette() {
  const { paletteOpen, setPalette, toggleTheme } = useUI();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState({ products: [], brands: [], categories: [] });
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);
  const debounced = useDebounced(query, 180);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(!useUI.getState().paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPalette]);

  useEffect(() => {
    if (paletteOpen) { setQuery(""); setIndex(0); setTimeout(() => inputRef.current?.focus(), 10); }
  }, [paletteOpen]);

  useEffect(() => {
    if (!debounced.trim()) { setResults({ products: [], brands: [], categories: [] }); return; }
    let live = true;
    api.get("/search/suggest", { params: { q: debounced } }).then(({ data }) => live && setResults(data.data)).catch(() => {});
    return () => { live = false; };
  }, [debounced]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pages = navFor(user).flatMap((g) => g.items.map((i) => ({ group: "Pages", label: i.label, icon: i.icon, run: () => navigate(i.to) })));
    const actions = [
      { group: "Actions", label: "New scan", icon: Camera, run: () => navigate("/scan") },
      { group: "Actions", label: "Toggle light / dark theme", icon: Moon, run: toggleTheme },
      { group: "Actions", label: "Sign out", icon: LogOut, run: async () => { await logout(); navigate("/"); } },
    ];
    const match = (i) => !q || i.label.toLowerCase().includes(q);
    const products = results.products.map((p) => ({ group: "Products", label: p.name, image: p.images?.[0]?.url, hint: p.brandName, run: () => navigate(`/catalog/${p.slug}`) }));
    const brands = results.brands.map((b) => ({ group: "Brands", label: b.name, icon: Tag, hint: "Brand", run: () => navigate(`/catalog?brand=${encodeURIComponent(b.name)}`) }));
    const cats = results.categories.map((c) => ({ group: "Categories", label: c.name, icon: Boxes, hint: "Category", run: () => navigate(`/catalog?category=${encodeURIComponent(c.name)}`) }));
    const searchAll = q ? [{ group: "Search", label: `Search catalogue for “${query.trim()}”`, icon: Search, run: () => navigate(`/catalog?q=${encodeURIComponent(query.trim())}`) }] : [];
    return [...products, ...brands, ...cats, ...pages.filter(match), ...actions.filter(match), ...searchAll];
  }, [query, results, user, navigate, toggleTheme, logout]);

  useEffect(() => { setIndex(0); }, [items.length]);

  if (!paletteOpen) return null;

  const run = (item) => { setPalette(false); item?.run(); };
  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
    if (e.key === "Enter") { e.preventDefault(); run(items[index]); }
    if (e.key === "Escape") setPalette(false);
  };

  let lastGroup = null;
  return createPortal(
    <div className="modal-backdrop palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setPalette(false)}>
      <div className="palette" role="dialog" aria-label="Command palette">
        <div className="palette-input">
          <Search size={18} className="subtle" />
          <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} placeholder="Search products, brands, pages…" aria-label="Search" />
          <span className="kbd">esc</span>
        </div>
        <div className="palette-list" role="listbox">
          {!items.length && <div className="empty" style={{ padding: 28 }}><p>No results for “{query}”</p></div>}
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? <div className="palette-group">{item.group}</div> : null;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={`${item.group}-${item.label}-${i}`}>
                {header}
                <div className={`palette-item ${i === index ? "active" : ""}`} role="option" aria-selected={i === index} onMouseEnter={() => setIndex(i)} onClick={() => run(item)}>
                  {item.image ? <img src={assetUrl(item.image)} alt="" /> : Icon ? <Icon size={17} /> : null}
                  <span className="truncate">{item.label}</span>
                  {item.hint && <span className="hint">{item.hint}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
