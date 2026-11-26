import { useEffect, useRef, useState } from "react";
import { Camera, ClipboardPaste, ImagePlus } from "lucide-react";
import { toast } from "../store/ui";

const ACCEPT = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"];
const MAX_MB = 25; // originals are downscaled in the browser before upload

export function validateFiles(list, max = 10) {
  const files = [...list].filter((f) => {
    if (!ACCEPT.includes(f.type)) { toast.error("Unsupported file", `${f.name || "File"} must be JPEG, PNG, WEBP, GIF or BMP`); return false; }
    if (f.size > MAX_MB * 1024 * 1024) { toast.error("File too large", `${f.name} is over ${MAX_MB} MB`); return false; }
    return true;
  });
  if (files.length > max) toast.info(`Only the first ${max} images will be used`);
  return files.slice(0, max);
}

export default function ImageDropzone({ onFiles, onCamera, multiple = true, title = "Drop a product photo", subtitle }) {
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        const valid = validateFiles(files, multiple ? 10 : 1);
        if (valid.length) onFiles(valid);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [onFiles, multiple]);

  const handle = (list) => {
    const valid = validateFiles(list, multiple ? 10 : 1);
    if (valid.length) onFiles(valid);
  };

  return (
    <div
      className={`dropzone ${drag ? "drag" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files); }}
    >
      <input ref={inputRef} type="file" hidden accept={ACCEPT.join(",")} multiple={multiple} onChange={(e) => { handle(e.target.files); e.target.value = ""; }} />
      <div>
        <div className="dropzone-icon"><ImagePlus size={30} /></div>
        <h3>{title}</h3>
        <p>{subtitle || (multiple ? "Drag & drop up to 10 images, browse, or paste from your clipboard." : "Drag & drop, browse, or paste from your clipboard.")}</p>
        <div className="actions" style={{ justifyContent: "center" }}>
          <button type="button" className="btn btn-primary" onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }}><ImagePlus size={16} /> Choose image{multiple ? "s" : ""}</button>
          {onCamera && <button type="button" className="btn btn-secondary" onClick={(e) => { e.stopPropagation(); onCamera(); }}><Camera size={16} /> Live camera</button>}
        </div>
        <p className="subtle paste-tip" style={{ fontSize: 12, margin: "16px 0 0", display: "flex", gap: 6, justifyContent: "center", alignItems: "center" }}>
          <ClipboardPaste size={13} /> Tip: press <span className="kbd" style={{ margin: 0 }}>⌘V</span> anywhere on this page to paste an image
        </p>
      </div>
    </div>
  );
}
