import { ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Info, Loader2, TriangleAlert } from "lucide-react";
import { confidenceTone, statusTone } from "../lib/format";

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="page-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 style={{ marginTop: eyebrow ? 8 : 0 }}>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export const Badge = ({ tone = "neutral", children, ...rest }) => (
  <span className={`badge ${tone !== "neutral" ? `badge-${tone}` : ""}`} {...rest}>{children}</span>
);

export const ConfidenceBadge = ({ value }) => (
  <Badge tone={confidenceTone(value)}>
    {value === "high" ? <CircleCheck size={12} /> : value === "medium" ? <Info size={12} /> : <CircleAlert size={12} />}
    {value ? `${value[0].toUpperCase()}${value.slice(1)} confidence` : "No match"}
  </Badge>
);

export const StatusBadge = ({ status }) => (
  <Badge tone={statusTone(status)}>
    {(status === "processing" || status === "queued") && <Loader2 size={11} className="spin" />}
    {status}
  </Badge>
);

export const Spinner = ({ size = 18 }) => <Loader2 size={size} className="spin" />;

export function Empty({ icon: Icon = Info, title, children, action }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon size={24} /></div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export const Skeleton = ({ height = 16, width = "100%", style }) => <div className="skeleton" style={{ height, width, ...style }} />;

export function Alert({ tone = "info", title, children }) {
  const Icon = tone === "good" ? CircleCheck : tone === "info" ? Info : TriangleAlert;
  return (
    <div className={`alert alert-${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <Icon size={17} />
      <div>{title && <strong style={{ display: "block", marginBottom: 2 }}>{title}</strong>}{children}</div>
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta || meta.pages <= 1) return null;
  const from = (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.total, meta.page * meta.limit);
  return (
    <div className="pagination">
      <span>{from}–{to} of {meta.total}</span>
      <div className="row">
        <button className="btn btn-secondary btn-sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}><ChevronLeft size={15} /> Prev</button>
        <span className="tabular">{meta.page} / {meta.pages}</span>
        <button className="btn btn-secondary btn-sm" disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)}>Next <ChevronRight size={15} /></button>
      </div>
    </div>
  );
}

export function Stat({ icon: Icon, label, value, foot, loading }) {
  return (
    <div className="card stat">
      <div className="stat-label">{Icon && <span className="stat-icon"><Icon size={16} /></span>}{label}</div>
      {loading ? <Skeleton height={30} width="55%" /> : <div className="stat-value">{value}</div>}
      {foot && <div className="stat-foot">{foot}</div>}
    </div>
  );
}

/** Circular gauge for a 0-1 match score. Color encodes the confidence band, the number carries the value. */
export function ScoreRing({ score = 0, size = 74, label = "match" }) {
  const stroke = 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const tone = score >= 0.75 ? "var(--good)" : score >= 0.45 ? "var(--warn)" : "var(--bad)";
  return (
    <div className="score-ring" style={{ width: size, height: size }} role="img" aria-label={`${Math.round(score * 100)}% ${label}`}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--surface-3)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={tone} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(1, score)))} style={{ transition: "stroke-dashoffset 0.8s ease" }} />
      </svg>
      <div className="value"><strong>{Math.round(score * 100)}</strong><small>{label}</small></div>
    </div>
  );
}

export const Swatches = ({ colors = [], max = 4 }) => (
  <div className="swatches">
    {colors.slice(0, max).map((c) => <span key={c.hex} style={{ background: c.hex }} title={c.name} />)}
  </div>
);
