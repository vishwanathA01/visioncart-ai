import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ImagePlus, Palette, Pipette } from "lucide-react";
import api, { errorMessage } from "../lib/api";
import { pct } from "../lib/format";
import { toast } from "../store/ui";
import { prepareImage } from "../lib/image";
import ImageDropzone from "../components/ImageDropzone";
import ProductCard from "../components/ProductCard";
import { Badge, Empty, PageHeader, Skeleton, Spinner } from "../components/ui";

const PRESETS = ["#e0262d", "#f07a1a", "#f5d90a", "#2e9e4f", "#118a8a", "#2563eb", "#14244f", "#7a3fd1", "#f06aa6", "#6b4423", "#d9c7a3", "#f7f7f5", "#8a8d91", "#111111"];

function ColorSearch({ initialHex }) {
  const [hex, setHex] = useState(initialHex || "#e0262d");
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const valid = /^#[0-9a-fA-F]{6}$/.test(hex);

  useEffect(() => {
    if (!valid) return undefined;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const { data } = await api.get("/search/color", { params: { hex, limit: 24 } });
        setResults(data.data);
      } catch (err) {
        toast.error("Colour search failed", errorMessage(err));
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [hex, valid]);

  return (
    <div className="stack">
      <div className="card card-pad">
        <div className="row wrap" style={{ gap: 14 }}>
          <label className="row" style={{ gap: 10, cursor: "pointer" }}>
            <input type="color" value={valid ? hex : "#000000"} onChange={(e) => setHex(e.target.value)} style={{ width: 48, height: 48, border: 0, background: "none", padding: 0, cursor: "pointer" }} aria-label="Pick a colour" />
            <Pipette size={16} className="subtle" />
          </label>
          <input className="input mono" style={{ width: 120 }} value={hex} onChange={(e) => setHex(e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`)} aria-label="Hex colour" />
          <div className="row wrap" style={{ gap: 6 }}>
            {PRESETS.map((p) => <button key={p} onClick={() => setHex(p)} aria-label={`Use ${p}`} style={{ width: 28, height: 28, borderRadius: 8, border: hex.toLowerCase() === p ? "2px solid var(--accent)" : "1px solid var(--border-strong)", background: p, cursor: "pointer" }} />)}
          </div>
          {loading && <Spinner />}
        </div>
        <p className="subtle" style={{ margin: "12px 0 0", fontSize: 12.5 }}>Ranked by perceptual distance (CIELAB ΔE) to each product's dominant colours, weighted by how much of the product they cover.</p>
      </div>
      {!results ? <div className="product-grid">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={280} />)}</div> : results.length === 0 ? <Empty icon={Palette} title="No close colour matches">Try a different shade.</Empty> : (
        <div className="product-grid" style={{ opacity: loading ? 0.6 : 1 }}>
          {results.map((p) => <ProductCard key={p._id} product={p} badge={<Badge><span className="dot" style={{ background: p.matchedColor?.hex }} /> {p.matchedColor?.name} · ΔE {p.matchedColor?.deltaE}</Badge>} />)}
        </div>
      )}
    </div>
  );
}

function ImageSearch() {
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);

  async function search(files) {
    const file = files[0];
    setPreview(URL.createObjectURL(file));
    setLoading(true);
    setResult(null);
    try {
      const form = new FormData();
      form.append("image", await prepareImage(file));
      const { data } = await api.post("/search/visual", form, { params: { limit: 12 } });
      setResult(data.data);
    } catch (err) {
      toast.error("Image search failed", errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack">
      <div className="grid grid-main-side">
        <ImageDropzone multiple={false} onFiles={search} title="Search the catalogue with a photo" subtitle="Find visually similar products — nothing is saved to your history." />
        <div className="card card-pad">
          {preview ? (
            <div className="stack">
              <div className="preview-stage"><div className="preview-frame"><img src={preview} alt="Query" />{loading && <div className="scan-overlay" />}</div></div>
              {result && (
                <>
                  <div className="palette-row">{result.analysis.colors.map((c) => <div key={c.hex} style={{ flex: c.ratio, background: c.hex }} title={`${c.name} ${pct(c.ratio)}`} />)}</div>
                  <p className="subtle" style={{ margin: 0, fontSize: 12.5 }}>Searched in {result.latencyMs} ms · quality {Math.round(result.analysis.quality.score)}/100{result.analysis.barcode ? ` · barcode ${result.analysis.barcode.code}` : ""}</p>
                </>
              )}
            </div>
          ) : <Empty icon={ImagePlus} title="No image yet">Your query image and its colour palette will appear here.</Empty>}
        </div>
      </div>
      {result && (result.results.length === 0 ? <Empty title="No similar products found">Nothing in the catalogue resembles this image.</Empty> : (
        <div className="product-grid">
          {result.results.map((r) => <ProductCard key={r.product._id} product={r.product} badge={<Badge tone={r.confidence === "high" ? "good" : r.confidence === "medium" ? "warn" : "neutral"}>{Math.round(r.score * 100)}% match</Badge>} />)}
        </div>
      ))}
    </div>
  );
}

export default function Discover() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "color";
  return (
    <>
      <PageHeader eyebrow={<><Palette size={13} /> Visual discovery</>} title="Discover visually" description="Shop by colour or search the catalogue with any photo — powered by the same vision engine as the scanner." />
      <div className="tabs">
        <button className={`tab ${tab === "color" ? "active" : ""}`} onClick={() => setParams({ tab: "color" })}><Palette size={15} /> Shop by colour</button>
        <button className={`tab ${tab === "image" ? "active" : ""}`} onClick={() => setParams({ tab: "image" })}><ImagePlus size={15} /> Search by image</button>
      </div>
      {tab === "image" ? <ImageSearch /> : <ColorSearch initialHex={params.get("hex")} />}
    </>
  );
}
