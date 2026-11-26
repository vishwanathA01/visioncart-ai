import { useEffect, useRef, useState } from "react";
import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import api, { assetUrl, errorMessage } from "../lib/api";
import { toast } from "../store/ui";
import { validateFiles } from "./ImageDropzone";
import { prepareImage } from "../lib/image";
import Modal from "./Modal";
import { Alert, Spinner } from "./ui";

const EMPTY = { name: "", brand: "", category: "", price: "", compareAtPrice: "", currency: "USD", sku: "", barcode: "", modelNumber: "", tags: "", description: "", status: "active" };

function fromProduct(p) {
  if (!p) return EMPTY;
  return {
    ...EMPTY,
    name: p.name || "", brand: p.brandName || p.brand || "", category: p.categoryName || p.category || "",
    price: p.price ?? "", compareAtPrice: p.compareAtPrice ?? "", currency: p.currency || "USD",
    sku: p.sku || "", barcode: p.barcode || "", modelNumber: p.modelNumber || "",
    tags: (p.tags || []).join(", "), description: p.description || "", status: p.status || "active",
  };
}

export default function ProductForm({ open, onClose, product, initial, initialFiles = [], onSaved }) {
  const editing = Boolean(product?._id);
  const [form, setForm] = useState(EMPTY);
  const [attributes, setAttributes] = useState([]);
  const [files, setFiles] = useState([]);
  const [removed, setRemoved] = useState([]);
  const [brands, setBrands] = useState([]);
  const [categories, setCategories] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const source = product || initial;
    setForm(fromProduct(source));
    setAttributes(source?.attributes?.length ? source.attributes.map((a) => ({ ...a })) : []);
    setFiles(initialFiles.map((f) => ({ file: f, preview: URL.createObjectURL(f) })));
    setRemoved([]);
    setError("");
    api.get("/catalog/brands").then(({ data }) => setBrands(data.data)).catch(() => {});
    api.get("/catalog/categories").then(({ data }) => setCategories(data.data)).catch(() => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const existing = (product?.images || []).filter((img) => !removed.includes(img._id));

  function addFiles(list) {
    const valid = validateFiles(list, 6 - existing.length - files.length);
    setFiles((prev) => [...prev, ...valid.map((f) => ({ file: f, preview: URL.createObjectURL(f) }))]);
  }

  async function submit(e) {
    e.preventDefault();
    if (!editing && !files.length) return setError("Add at least one product photo — it powers visual recognition.");
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== "" || editing) body.append(k, String(v).trim()); });
      body.append("attributes", JSON.stringify(attributes.filter((a) => a.name.trim())));
      if (removed.length) body.append("removeImages", removed.join(","));
      for (const { file } of files) body.append("images", await prepareImage(file, { maxSide: 1600, quality: 0.86 }));
      const { data } = editing ? await api.patch(`/products/${product._id}`, body) : await api.post("/products", body);
      toast.success(editing ? "Product updated" : "Product created", data.data.name);
      (data.warnings || []).forEach((w) => toast.info(w.type === "possible_duplicate" ? "Possible duplicate" : "Heads up", w.message));
      onSaved?.(data.data);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `Edit ${product.name}` : "Add product"}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} type="button">Cancel</button>
          <button className="btn btn-primary" form="product-form" disabled={busy}>{busy && <Spinner size={15} />} {editing ? "Save changes" : "Create product"}</button>
        </>
      }
    >
      <form id="product-form" onSubmit={submit} className="stack">
        {error && <Alert tone="bad">{error}</Alert>}
        <div>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <strong style={{ fontSize: 13 }}>Photos</strong>
            <span className="subtle" style={{ fontSize: 12 }}>Up to 6 · the first photo is the cover and is used for visual matching</span>
          </div>
          <div className="row wrap" style={{ gap: 10 }}>
            {existing.map((img) => (
              <div key={img._id} style={{ position: "relative" }}>
                <img src={assetUrl(img.url)} alt="" className="thumb" style={{ width: 86, height: 86 }} />
                <button type="button" className="btn btn-danger btn-icon btn-sm" style={{ position: "absolute", top: 4, right: 4, width: 26, height: 26 }} onClick={() => setRemoved([...removed, img._id])} aria-label="Remove image"><Trash2 size={13} /></button>
              </div>
            ))}
            {files.map((f, i) => (
              <div key={f.preview} style={{ position: "relative" }}>
                <img src={f.preview} alt="" className="thumb" style={{ width: 86, height: 86 }} />
                <button type="button" className="btn btn-secondary btn-icon btn-sm" style={{ position: "absolute", top: 4, right: 4, width: 26, height: 26 }} onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label="Remove image"><X size={13} /></button>
              </div>
            ))}
            {existing.length + files.length < 6 && (
              <button type="button" className="sample" style={{ width: 86, height: 86, display: "grid", placeItems: "center", color: "var(--text-3)" }} onClick={() => fileRef.current?.click()}>
                <ImagePlus size={22} />
              </button>
            )}
            <input ref={fileRef} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,image/gif,image/bmp" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          </div>
        </div>

        <div className="form-grid">
          <label className="field span-2"><span>Product name *</span><input className="input" required minLength={2} value={form.name} onChange={set("name")} /></label>
          <label className="field"><span>Brand</span><input className="input" list="brand-options" value={form.brand} onChange={set("brand")} placeholder="Type or pick" /></label>
          <label className="field"><span>Category</span><input className="input" list="category-options" value={form.category} onChange={set("category")} placeholder="Type or pick" /></label>
          <label className="field"><span>Price</span><input className="input" type="number" min="0" step="0.01" value={form.price} onChange={set("price")} /></label>
          <label className="field"><span>Compare-at price</span><input className="input" type="number" min="0" step="0.01" value={form.compareAtPrice} onChange={set("compareAtPrice")} /></label>
          <label className="field"><span>SKU</span><input className="input" value={form.sku} onChange={set("sku")} /></label>
          <label className="field"><span>Barcode (EAN/UPC)</span><input className="input" inputMode="numeric" pattern="\d{8}|\d{12,14}" value={form.barcode} onChange={set("barcode")} /></label>
          <label className="field"><span>Model number</span><input className="input" value={form.modelNumber} onChange={set("modelNumber")} /></label>
          <label className="field"><span>Status</span>
            <select className="select" value={form.status} onChange={set("status")}><option value="active">Active</option><option value="draft">Draft</option><option value="archived">Archived</option></select>
          </label>
          <label className="field span-2"><span>Tags</span><input className="input" value={form.tags} onChange={set("tags")} placeholder="comma, separated, tags" /></label>
          <label className="field span-2"><span>Description</span><textarea className="textarea" value={form.description} onChange={set("description")} maxLength={4000} /></label>
        </div>

        <div>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <strong style={{ fontSize: 13 }}>Attributes</strong>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAttributes([...attributes, { name: "", value: "" }])}><Plus size={14} /> Add attribute</button>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            {attributes.map((a, i) => (
              <div key={i} className="row">
                <input className="input" placeholder="Name (e.g. Colour)" value={a.name} onChange={(e) => setAttributes(attributes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <input className="input" placeholder="Value" value={a.value} onChange={(e) => setAttributes(attributes.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <button type="button" className="btn btn-ghost btn-icon" onClick={() => setAttributes(attributes.filter((_, j) => j !== i))} aria-label="Remove attribute"><Trash2 size={15} /></button>
              </div>
            ))}
          </div>
        </div>
        <datalist id="brand-options">{brands.map((b) => <option key={b._id} value={b.name} />)}</datalist>
        <datalist id="category-options">{categories.map((c) => <option key={c._id} value={c.name} />)}</datalist>
      </form>
    </Modal>
  );
}
