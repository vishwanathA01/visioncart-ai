import { create } from "zustand";
import api, { refreshSession, setAccessToken, setAuthLostHandler } from "../lib/api";

export const useAuth = create((set) => ({
  user: null,
  status: "loading", // loading | authenticated | guest

  async bootstrap() {
    try {
      const data = await refreshSession();
      set({ user: data.user, status: "authenticated" });
    } catch {
      set({ user: null, status: "guest" });
    }
  },

  async login(email, password) {
    const { data } = await api.post("/auth/login", { email, password });
    setAccessToken(data.data.accessToken);
    set({ user: data.data.user, status: "authenticated" });
    return data.data.user;
  },

  async register(payload) {
    const { data } = await api.post("/auth/register", payload);
    setAccessToken(data.data.accessToken);
    set({ user: data.data.user, status: "authenticated" });
    return data.data.user;
  },

  async logout() {
    try { await api.post("/auth/logout"); } catch { /* ignore */ }
    setAccessToken(null);
    set({ user: null, status: "guest" });
  },

  setUser: (user) => set({ user }),
}));

setAuthLostHandler(() => {
  setAccessToken(null);
  useAuth.setState({ user: null, status: "guest" });
});

export const hasRole = (user, ...roles) => Boolean(user && roles.includes(user.role));
