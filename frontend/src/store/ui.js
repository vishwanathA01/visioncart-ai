import { create } from "zustand";

function resolveTheme(theme) {
  if (theme === "system") return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  return theme;
}

function applyTheme(theme) {
  const resolved = resolveTheme(theme);
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "light" ? "#f4f6fa" : "#080e19");
}

let toastId = 0;

export const useUI = create((set, get) => ({
  theme: localStorage.getItem("vc-theme") || "dark",
  toasts: [],
  paletteOpen: false,
  sidebarOpen: false,

  setTheme(theme) {
    localStorage.setItem("vc-theme", theme);
    applyTheme(theme);
    set({ theme });
  },
  toggleTheme() {
    const next = resolveTheme(get().theme) === "dark" ? "light" : "dark";
    get().setTheme(next);
  },

  toast(toast) {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, type: "info", ...toast }] }));
    setTimeout(() => get().dismiss(id), toast.duration || 4500);
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setPalette: (paletteOpen) => set({ paletteOpen }),
  setSidebar: (sidebarOpen) => set({ sidebarOpen }),
}));

applyTheme(useUI.getState().theme);
window.matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", () => {
  if (useUI.getState().theme === "system") applyTheme("system");
});

export const toast = {
  success: (title, message) => useUI.getState().toast({ type: "success", title, message }),
  error: (title, message) => useUI.getState().toast({ type: "error", title, message, duration: 6500 }),
  info: (title, message) => useUI.getState().toast({ type: "info", title, message }),
};
