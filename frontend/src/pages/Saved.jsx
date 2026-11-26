import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import { useFetch } from "../hooks/useFetch";
import ProductCard from "../components/ProductCard";
import { Empty, PageHeader, Skeleton } from "../components/ui";

export default function Saved() {
  const { data, error, setData } = useFetch("/products/saved");
  return (
    <>
      <PageHeader eyebrow={<><Heart size={13} /> Saved</>} title="Saved products" description="Products you've bookmarked from scans, searches and the catalogue." />
      {error ? <Empty title="Could not load saved products">{error}</Empty> : !data ? (
        <div className="product-grid">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={280} />)}</div>
      ) : data.length === 0 ? (
        <div className="card"><Empty icon={Heart} title="Nothing saved yet" action={<Link to="/catalog" className="btn btn-primary btn-sm">Browse catalogue</Link>}>Tap the heart on any product to keep it here.</Empty></div>
      ) : (
        <div className="product-grid">
          {data.map((p) => <ProductCard key={p._id} product={p} onSavedChange={(prod, saved) => !saved && setData((list) => list.filter((x) => x._id !== prod._id))} />)}
        </div>
      )}
    </>
  );
}
