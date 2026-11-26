import { useLayoutEffect, useRef, useState } from "react";
import { ChartColumn, Table2 } from "lucide-react";
import { compact, shortDate } from "../lib/format";

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// Smallest "nice" axis maximum with 4 equal integer steps (counts never get fractional ticks).
function niceMax(value) {
  if (value <= 4) return 4;
  const raw = value / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((s) => s * pow).find((s) => s >= raw && Number.isInteger(s)) ?? Math.ceil(raw);
  return step * 4;
}

// Rounded data-end (top), square at the baseline.
function columnPath(x, y, w, h, r = 4) {
  if (h <= 0) return "";
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/**
 * Stacked column chart for daily series.
 * data: [{ date, ...values }]; series: [{ key, name, color }]
 * Hover/focus a column for every series' value; toggle a table view for full access.
 */
export function ColumnChart({ data, series, height = 220, title = "Chart", extraTooltip }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const [view, setView] = useState("chart");
  const margin = { top: 12, right: 6, bottom: 26, left: 34 };
  const innerW = Math.max(0, width - margin.left - margin.right);
  const innerH = height - margin.top - margin.bottom;
  const totals = data.map((d) => series.reduce((s, sr) => s + (d[sr.key] || 0), 0));
  const max = niceMax(Math.max(1, ...totals));
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const band = data.length ? innerW / data.length : 0;
  const barW = Math.max(4, Math.min(24, band * 0.62));
  const y = (v) => innerH - (v / max) * innerH;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(innerW / 58))));

  return (
    <div>
      <div className="row-between" style={{ marginBottom: 12 }}>
        {series.length > 1 ? (
          <div className="legend">{series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.name}</span>)}</div>
        ) : <span />}
        <div className="segmented" role="tablist" aria-label={`${title} view`}>
          <button className={view === "chart" ? "active" : ""} onClick={() => setView("chart")} aria-label="Chart view"><ChartColumn size={13} /></button>
          <button className={view === "table" ? "active" : ""} onClick={() => setView("table")} aria-label="Table view"><Table2 size={13} /></button>
        </div>
      </div>

      {view === "table" ? (
        <div className="table-wrap" style={{ maxHeight: height + 10, overflowY: "auto" }}>
          <table className="table">
            <thead><tr><th>Date</th>{series.map((s) => <th key={s.key} className="num">{s.name}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>
              {data.map((d, i) => (
                <tr key={d.date}><td>{shortDate(d.date)}</td>{series.map((s) => <td key={s.key} className="num">{d[s.key] || 0}</td>)}<td className="num">{totals[i]}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart" ref={ref} onMouseLeave={() => setActive(null)}>
          {width > 0 && (
            <svg width={width} height={height} role="img" aria-label={title}>
              <g transform={`translate(${margin.left},${margin.top})`}>
                {ticks.map((t) => (
                  <g key={t} transform={`translate(0,${y(t)})`}>
                    <line className={t === 0 ? "axis-line" : "grid-line"} x1={0} x2={innerW} />
                    <text className="tick" x={-8} dy="0.32em" textAnchor="end">{compact(t)}</text>
                  </g>
                ))}
                {data.map((d, i) => {
                  const x = i * band + (band - barW) / 2;
                  let acc = 0;
                  const visible = series.filter((s) => (d[s.key] || 0) > 0);
                  return (
                    <g key={d.date} className={`bar ${active != null && active !== i ? "dim" : ""}`}>
                      {visible.map((s, si) => {
                        const v = d[s.key];
                        const top = y(acc + v);
                        const h = y(acc) - top - (si > 0 ? 2 : 0); // 2px surface gap between stacked segments
                        acc += v;
                        const isTop = si === visible.length - 1;
                        return isTop
                          ? <path key={s.key} d={columnPath(x, top, barW, Math.max(0, h))} fill={s.color} />
                          : <rect key={s.key} x={x} y={top} width={barW} height={Math.max(0, h)} fill={s.color} />;
                      })}
                      {i % labelEvery === 0 && <text className="tick" x={x + barW / 2} y={innerH + 17} textAnchor="middle">{shortDate(d.date)}</text>}
                      <rect
                        className="hit" x={i * band} y={0} width={band} height={innerH} tabIndex={0}
                        aria-label={`${shortDate(d.date)}: ${series.map((s) => `${s.name} ${d[s.key] || 0}`).join(", ")}`}
                        onMouseMove={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                      />
                    </g>
                  );
                })}
              </g>
            </svg>
          )}
          {active != null && data[active] && (() => {
            // Keep the tooltip inside the plot: anchor left/right near the edges.
            const cx = margin.left + active * band + band / 2;
            const shift = cx < 90 ? "0%" : cx > width - 90 ? "-100%" : "-50%";
            return (
            <div className="chart-tooltip" style={{ left: cx, top: margin.top + y(totals[active]), transform: `translate(${shift}, calc(-100% - 12px))` }}>
              <div className="tt-title">{shortDate(data[active].date)}</div>
              {[...series].reverse().map((s) => (
                <div className="tt-row" key={s.key}><i className="tt-key" style={{ background: s.color }} /><strong>{data[active][s.key] || 0}</strong><span>{s.name}</span></div>
              ))}
              {extraTooltip?.(data[active])}
            </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}

/** Horizontal magnitude bars with the value at the tip. Single series → no legend. */
export function BarList({ items, format = (v) => v, emptyLabel = "No data yet" }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="subtle" style={{ margin: 0 }}>{emptyLabel}</p>;
  return (
    <div className="bar-list">
      {items.map((item) => (
        <div className="bar-list-row" key={item.label} title={`${item.label}: ${format(item.value)}`}>
          <div className="row-between"><span className="truncate">{item.label}</span><strong className="tabular">{format(item.value)}</strong></div>
          <div className="bar-list-fill" style={{ width: `${(item.value / max) * 100}%` }} />
        </div>
      ))}
    </div>
  );
}

/** One whole split into ordered parts (tall segmented bar), labelled with shares where they fit. */
export function SegmentedBar({ parts, ariaLabel }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <p className="subtle" style={{ margin: 0 }}>No completed scans yet</p>;
  return (
    <div>
      <div className="segbar" role="img" aria-label={ariaLabel || parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        {parts.filter((p) => p.value > 0).map((p) => {
          const share = p.value / total;
          return (
            <div key={p.label} style={{ flex: p.value, background: p.color, color: p.ink || "#fff" }} title={`${p.label}: ${p.value} (${Math.round(share * 100)}%)`} tabIndex={0}>
              {share >= 0.14 ? `${Math.round(share * 100)}%` : ""}
            </div>
          );
        })}
      </div>
      <div className="legend" style={{ marginTop: 12 }}>
        {parts.map((p) => <span key={p.label}><i style={{ background: p.color }} />{p.label} · {p.value}</span>)}
      </div>
    </div>
  );
}
