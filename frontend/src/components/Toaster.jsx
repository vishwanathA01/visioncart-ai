import { CircleCheck, CircleX, Info, X } from "lucide-react";
import { useUI } from "../store/ui";

const ICONS = { success: CircleCheck, error: CircleX, info: Info };

export default function Toaster() {
  const { toasts, dismiss } = useUI();
  return (
    <div className="toaster" aria-live="polite">
      {toasts.map((t) => {
        const Icon = ICONS[t.type] || Info;
        return (
          <div key={t.id} className={`toast ${t.type}`} role={t.type === "error" ? "alert" : "status"}>
            <Icon size={18} className="toast-icon" />
            <div style={{ flex: 1 }}>
              <strong>{t.title}</strong>
              {t.message && <p>{t.message}</p>}
            </div>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => dismiss(t.id)} aria-label="Dismiss"><X size={14} /></button>
          </div>
        );
      })}
    </div>
  );
}
