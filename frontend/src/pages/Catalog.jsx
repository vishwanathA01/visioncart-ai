import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Boxes, Download, ImagePlus, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import api, { errorMessage } from "../lib/api";
import { useDebounced, useFetch } from "../hooks/useFetch";
import { money } from "../lib/format";
import { hasRole, useAuth } from "../store/auth";
import { toast } from "../store/ui";
import ProductCard from "../components/ProductCard";
import ProductForm from "../components/ProductForm";
import { Empty, PageHeader, Pagination, Skeleton } from "../components/ui";

const SORTS = [
  ["relevance", "Relevance"], ["popular", "Most matched"], ["newest", "Newest"], ["price_asc", "Price: low to high"], ["price_desc", "Price: high to low"], ["name", "Name"],
];

export default function Catalog() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") || "");
  const [price, setPrice] = useState({ min: params.get("minPrice") || "", max: params.get("maxPrice") || "" });
  const [formOpen, setFormOpen] = useState(false);
  const [showFilters, setShowFilters] = useState(true);
  const debounced = useDebounced(query, 300);
  const canManage = hasRole(user, "admin", "business");

  const update = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!("page" in patch)) next.delete("page");
    setParams(next, { replace: true });
  };

  useEffect(() => { if ((params.get("q") || "") !== debounced) update({ q: debounced }); }, [debounced]); // eslint-disable-line react-hooks/exhaustive-deps

  const apiParams = Object.fromEntries(params.entries());
  const { data, raw, loading, error, reload } = useFetch("/products", { params: { limit: 24, ...apiParams } });
  const facets = raw?.facets;
  const active = ["category", "brand", "color", "minPrice", "maxPrice", "q"].filter((k) => params.get(k));

  async function exportCsv() {
    try {
      const res = await api.get("/products/export.csv", { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = Object.assign(document.createElement("a"), { href: url, download: `visioncart-products-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error("Export failed", errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={<><Boxes size={13} /> Catalogue</>}
        title="Products"
        description="Every product here is visually indexed — scans and image searches match against these photos."
        actions={
          <>
            <Link to="/discover?tab=image" className="btn btn-secondary"><ImagePlus size={16} /> Search by image</Link>
            {canManage && <button className="btn btn-secondary" onClick={exportCsv}><Download size={16} /> Export CSV</button>}
            {canManage && <button className="btn btn-primary" onClick={() => setFormOpen(true)}><Plus size={16} /> Add product</button>}
          </>
        }
      />
      <div className="toolbar">
        <div className="input-icon"><Search size={16} /><input className="input" placeholder="Search by name, brand, tag, SKU or barcode…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search products" /></div>
        <select className="select" style={{ width: 200 }} value={params.get("sort") || "relevance"} onChange={(e) => update({ sort: e.target.value })} aria-label="Sort">
          {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button className="btn btn-secondary" onClick={() => setShowFilters((s) => !s)}><SlidersHorizontal size={15} /> Filters</button>
      </div>
      {active.length > 0 && (
        <div className="row wrap" style={{ marginBottom: 14, gap: 8 }}>
          {active.map((k) => (
            <button key={k} className="chip active" onClick={() => { if (k === "q") setQuery(""); if (k.endsWith("Price")) setPrice((p) => ({ ...p, [k === "minPrice" ? "min" : "max"]: "" })); update({ [k]: "" }); }}>
              {k === "minPrice" ? `≥ ${money(params.get(k))}` : k === "maxPrice" ? `≤ ${money(params.get(k))}` : k === "q" ? `“${params.get(k)}”` : params.get(k)} <X size={12} />
            </button>
          ))}
          <button className="btn btn-ghost btn-sm" onClick={() => { setQuery(""); setPrice({ min: "", max: "" }); setParams({}, { replace: true }); }}>Clear all</button>
        </div>
      )}

      <div className="catalog-layout" style={showFilters ? undefined : { gridTemplateColumns: "1fr" }}>
        {showFilters && (
          <aside className="filters" aria-label="Filters">
            <div className="filter-group">
              <h4>Category</h4>
              {(facets?.categories || []).map((c) => (
                <button key={c.name} className={`filter-option ${params.get("category") === c.name ? "active" : ""}`} onClick={() => update({ category: params.get("category") === c.name ? "" : c.name })}>{c.name} <em>{c.count}</em></button>
              ))}
            </div>
            <div className="filter-group">
              <h4>Brand</h4>
              {(facets?.brands || []).map((b) => (
                <button key={b.name} className={`filter-option ${params.get("brand") === b.name ? "active" : ""}`} onClick={() => update({ brand: params.get("brand") === b.name ? "" : b.name })}>{b.name} <em>{b.count}</em></button>
              ))}
            </div>
            <div className="filter-group">
              <h4>Colour</h4>
              <div className="row wrap" style={{ gap: 6 }}>
                {(facets?.colors || []).map((c) => (
                  <button key={c.name} className={`chip ${params.get("color") === c.name ? "active" : ""}`} style={{ padding: "4px 9px" }} onClick={() => update({ color: params.get("color") === c.name ? "" : c.name })} title={`${c.count} products`}>
                    <span className="swatch" style={{ background: c.hex }} />{c.name}
                  </button>
                ))}
              </div>
            </div>
            <form className="filter-group" onSubmit={(e) => { e.preventDefault(); update({ minPrice: price.min, maxPrice: price.max }); }}>
              <h4>Price{facets?.price?.max ? ` (${money(facets.price.min)} – ${money(facets.price.max)})` : ""}</h4>
              <div className="row">
                <input className="input" type="number" min="0" placeholder="Min" value={price.min} onChange={(e) => setPrice({ ...price, min: e.target.value })} aria-label="Minimum price" />
                <input className="input" type="number" min="0" placeholder="Max" value={price.max} onChange={(e) => setPrice({ ...price, max: e.target.value })} aria-label="Maximum price" />
              </div>
              <button className="btn btn-secondary btn-sm btn-block" style={{ marginTop: 8 }}>Apply</button>
            </form>
          </aside>
        )}
        <section>
          {error ? <Empty title="Could not load products">{error}</Empty> : !data ? (
            <div className="product-grid">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} height={290} />)}</div>
          ) : data.length === 0 ? (
            <div className="card"><Empty icon={Search} title="No products match" action={canManage && <button className="btn btn-primary btn-sm" onClick={() => setFormOpen(true)}><Plus size={14} /> Add product</button>}>Try a different search or clear some filters.</Empty></div>
          ) : (
            <>
              <p className="subtle" style={{ margin: "0 0 12px", fontSize: 12.5 }}>{raw.meta.total} product{raw.meta.total === 1 ? "" : "s"}</p>
              <div className="product-grid" style={{ opacity: loading ? 0.6 : 1, transition: "opacity .2s" }}>{data.map((p) => <ProductCard key={p._id} product={p} />)}</div>
              <Pagination meta={raw.meta} onPage={(page) => update({ page: String(page) })} />
            </>
          )}
        </section>
      </div>
      <ProductForm open={formOpen} onClose={() => setFormOpen(false)} onSaved={() => reload()} />
    </>
  );
}
