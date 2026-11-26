import { useState } from "react";
import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import api, { assetUrl, errorMessage } from "../lib/api";
import { money } from "../lib/format";
import { toast } from "../store/ui";
import { Swatches } from "./ui";

export default function ProductCard({ product, badge, onSavedChange }) {
  const [saved, setSaved] = useState(Boolean(product.saved));
  const [busy, setBusy] = useState(false);

  async function toggleSave(e) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    try {
      if (saved) await api.delete(`/products/${product._id}/save`);
      else await api.post(`/products/${product._id}/save`);
      setSaved(!saved);
      onSavedChange?.(product, !saved);
      if (!saved) toast.success("Saved", product.name);
    } catch (error) {
      toast.error("Could not update saved items", errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Link to={`/catalog/${product.slug}`} className="card product-card">
      <div className="product-media">
        {badge && <span className="card-tag">{badge}</span>}
        <button className={`save-btn ${saved ? "saved" : ""}`} onClick={toggleSave} disabled={busy} aria-label={saved ? "Remove from saved" : "Save product"}>
          <Heart size={16} fill={saved ? "currentColor" : "none"} />
        </button>
        <img src={assetUrl(product.images?.[0]?.url)} alt={product.name} loading="lazy" />
      </div>
      <div className="product-body">
        <span className="product-brand">{product.brandName || "Unbranded"}</span>
        <span className="product-name">{product.name}</span>
        <div className="row-between" style={{ marginTop: 4 }}>
          <span className="price">
            {money(product.price, product.currency)}
            {product.compareAtPrice > product.price && <s>{money(product.compareAtPrice, product.currency)}</s>}
          </span>
          <Swatches colors={product.colors} />
        </div>
      </div>
    </Link>
  );
}
