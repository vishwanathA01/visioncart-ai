import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Barcode, Eye, Heart, Layers, Pencil, ScanSearch, Trash2 } from "lucide-react";
import api, { assetUrl, errorMessage } from "../lib/api";
import { useFetch } from "../hooks/useFetch";
import { compact, dateTime, money, pct } from "../lib/format";
import { toast } from "../store/ui";
import ProductCard from "../components/ProductCard";
import ProductForm from "../components/ProductForm";
import { Badge, Empty, Skeleton } from "../components/ui";

export default function ProductDetail() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { data: product, error, reload, setData } = useFetch(`/products/${slug}`);
  const { data: similar } = useFetch(product ? `/products/${product._id}/similar` : null, { params: { limit: 8 } });
  const [imageIndex, setImageIndex] = useState(0);
  const [editing, setEditing] = useState(false);

  if (error) return <Empty title="Product not found" action={<Link to="/catalog" className="btn btn-secondary">Back to catalogue</Link>}>{error}</Empty>;
  if (!product) return <div className="detail-layout"><Skeleton height={480} /><div className="stack"><Skeleton height={40} /><Skeleton height={24} width="40%" /><Skeleton height={160} /></div></div>;

  async function toggleSave() {
    try {
      if (product.saved) await api.delete(`/products/${product._id}/save`);
      else await api.post(`/products/${product._id}/save`);
      setData({ ...product, saved: !product.saved, stats: { ...product.stats, saves: product.stats.saves + (product.saved ? -1 : 1) } });
    } catch (err) {
      toast.error("Could not update", errorMessage(err));
    }
  }

  async function remove() {
    if (!window.confirm(`Delete “${product.name}”? Its images and visual index entries will be removed.`)) return;
    try {
      await api.delete(`/products/${product._id}`);
      toast.success("Product deleted");
      navigate("/catalog");
    } catch (err) {
      toast.error("Delete failed", errorMessage(err));
    }
  }

  const image = product.images?.[imageIndex] || product.images?.[0];
  const discount = product.compareAtPrice > product.price ? 1 - product.price / product.compareAtPrice : 0;

  return (
    <>
      <button className="btn btn-ghost btn-sm" style={{ marginLeft: -10, marginBottom: 14 }} onClick={() => navigate(-1)}><ArrowLeft size={15} /> Back</button>
      <div className="detail-layout" style={{ marginBottom: 28 }}>
        <div>
          <div className="gallery-main">{image ? <img src={assetUrl(image.url)} alt={product.name} /> : <Empty title="No image" />}</div>
          {product.images?.length > 1 && (
            <div className="gallery-thumbs">
              {product.images.map((img, i) => <button key={img._id} className={i === imageIndex ? "active" : ""} onClick={() => setImageIndex(i)} aria-label={`Image ${i + 1}`}><img src={assetUrl(img.url)} alt="" /></button>)}
            </div>
          )}
        </div>
        <div className="stack" style={{ alignContent: "start", gap: 18 }}>
          <div>
            <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
              {product.brand && <Link to={`/catalog?brand=${encodeURIComponent(product.brandName)}`}><Badge tone="accent">{product.brandName}</Badge></Link>}
              {product.categoryName && <Link to={`/catalog?category=${encodeURIComponent(product.categoryName)}`}><Badge>{product.categoryName}</Badge></Link>}
              {product.status !== "active" && <Badge tone="warn">{product.status}</Badge>}
              <Badge tone={product.embeddingStatus === "ready" ? "good" : "warn"}><Layers size={11} /> {product.embeddingStatus === "ready" ? `Indexed · ${product.embeddings} vector${product.embeddings === 1 ? "" : "s"}` : `Index ${product.embeddingStatus}`}</Badge>
            </div>
            <h1 style={{ fontSize: 28, fontWeight: 800 }}>{product.name}</h1>
            <div className="row" style={{ marginTop: 12, gap: 12 }}>
              <span style={{ font: "800 28px var(--font-display)" }}>{money(product.price, product.currency)}</span>
              {discount > 0 && <><s className="subtle">{money(product.compareAtPrice, product.currency)}</s><Badge tone="good">Save {pct(discount)}</Badge></>}
            </div>
          </div>
          {product.description && <p className="muted" style={{ margin: 0, lineHeight: 1.7 }}>{product.description}</p>}
          {product.colors?.length > 0 && (
            <div>
              <div className="subtle" style={{ fontSize: 12, marginBottom: 8 }}>Detected colours — click to shop similar</div>
              <div className="row wrap" style={{ gap: 8 }}>
                {product.colors.map((c) => <Link key={c.hex} to={`/discover?hex=${encodeURIComponent(c.hex)}`} className="chip"><span className="swatch" style={{ background: c.hex }} />{c.name} <span className="subtle">{pct(c.ratio)}</span></Link>)}
              </div>
            </div>
          )}
          <div className="actions">
            <button className={`btn ${product.saved ? "btn-secondary" : "btn-primary"}`} onClick={toggleSave}><Heart size={16} fill={product.saved ? "currentColor" : "none"} /> {product.saved ? "Saved" : "Save"}</button>
            <Link to="/scan" className="btn btn-secondary"><ScanSearch size={16} /> Scan to compare</Link>
            {product.canEdit && <button className="btn btn-secondary" onClick={() => setEditing(true)}><Pencil size={15} /> Edit</button>}
            {product.canEdit && <button className="btn btn-danger btn-icon" onClick={remove} aria-label="Delete product"><Trash2 size={16} /></button>}
          </div>
          <div className="card card-pad">
            <dl className="spec-list">
              {product.sku && <><dt>SKU</dt><dd className="mono">{product.sku}</dd></>}
              {product.barcode && <><dt>Barcode</dt><dd className="row" style={{ gap: 6 }}><Barcode size={14} /><span className="mono">{product.barcode}</span></dd></>}
              {product.modelNumber && <><dt>Model</dt><dd className="mono">{product.modelNumber}</dd></>}
              {product.attributes?.map((a) => <span key={a.name} style={{ display: "contents" }}><dt>{a.name}</dt><dd>{a.value}</dd></span>)}
              {product.tags?.length > 0 && <><dt>Tags</dt><dd className="tag-list">{product.tags.map((t) => <Link key={t} to={`/catalog?q=${encodeURIComponent(t)}`} className="badge">{t}</Link>)}</dd></>}
              <dt>Added</dt><dd>{dateTime(product.createdAt)}{product.createdBy?.company ? ` by ${product.createdBy.company}` : ""}</dd>
            </dl>
          </div>
          <div className="grid grid-3">
            <div className="card stat"><span className="stat-label"><Eye size={14} /> Views</span><span className="stat-value">{compact(product.stats?.views || 0)}</span></div>
            <div className="card stat"><span className="stat-label"><ScanSearch size={14} /> Scan matches</span><span className="stat-value">{compact(product.stats?.scanMatches || 0)}</span></div>
            <div className="card stat"><span className="stat-label"><Heart size={14} /> Saves</span><span className="stat-value">{compact(product.stats?.saves || 0)}</span></div>
          </div>
        </div>
      </div>

      <div className="card card-pad">
        <div className="card-head"><div><h3>Visually similar</h3><p>Nearest neighbours in the visual embedding space — shape, colour and texture</p></div></div>
        {!similar ? <div className="product-grid">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={280} />)}</div> : similar.length === 0 ? <p className="subtle">This product has no visual index entry yet.</p> : (
          <div className="product-grid">
            {similar.map((p) => <ProductCard key={p._id} product={p} badge={<Badge tone="info">{Math.round(p.similarity * 100)}% similar</Badge>} />)}
          </div>
        )}
      </div>
      <ProductForm open={editing} onClose={() => setEditing(false)} product={product} onSaved={(p) => (p.slug !== slug ? navigate(`/catalog/${p.slug}`, { replace: true }) : reload())} />
    </>
  );
}
