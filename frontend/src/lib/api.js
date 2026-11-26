import axios from "axios";

export const API_BASE = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");
const API_ORIGIN = /^https?:/.test(API_BASE) ? new URL(API_BASE).origin : "";

/** Resolves stored image paths (/uploads/...) against the API origin. */
export const assetUrl = (path) => (!path ? "" : /^(https?:|blob:|data:)/.test(path) ? path : `${API_ORIGIN}${path}`);

let accessToken = null;
let onAuthLost = () => {};
export const setAccessToken = (token) => { accessToken = token; };
export const getAccessToken = () => accessToken;
export const setAuthLostHandler = (fn) => { onAuthLost = fn; };

const api = axios.create({ baseURL: API_BASE, withCredentials: true, timeout: 90000 });

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

// One in-flight refresh shared by every caller (parallel 401s, StrictMode double effects).
let refreshing = null;
export function refreshSession() {
  if (!refreshing) {
    refreshing = axios
      .post(`${API_BASE}/auth/refresh`, null, { withCredentials: true })
      .then((res) => {
        if (!res.data.data) throw new Error("No active session");
        setAccessToken(res.data.data.accessToken);
        return res.data.data;
      })
      .finally(() => setTimeout(() => { refreshing = null; }, 0));
  }
  return refreshing;
}

const AUTH_FLOW = /\/auth\/(login|register|refresh|logout)$/;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && original && !original._retried && !AUTH_FLOW.test(original.url || "")) {
      original._retried = true;
      try {
        await refreshSession();
        original.headers.Authorization = `Bearer ${accessToken}`;
        return api(original);
      } catch {
        onAuthLost();
      }
    }
    return Promise.reject(error);
  },
);

export function errorMessage(error, fallback = "Something went wrong") {
  if (error?.code === "ERR_NETWORK") return "Cannot reach the VisionCart API — is the backend running?";
  const data = error?.response?.data;
  if (data?.errors?.length) return `${data.message}: ${data.errors.map((e) => `${e.path ? `${e.path} ` : ""}${e.message}`).join("; ")}`;
  return data?.message || error?.message || fallback;
}

/**
 * Streams recognition progress over Server-Sent Events (fetch-based so the
 * bearer token can be sent). Falls back to polling if streaming fails.
 * Returns a cancel function.
 */
export function watchJob(id, onEvent) {
  const controller = new AbortController();
  let stopped = false;
  const terminal = (s) => s === "completed" || s === "failed";

  async function poll() {
    while (!stopped) {
      try {
        const { data } = await api.get(`/recognition/jobs/${id}`);
        const job = data.data;
        onEvent({ id, status: job.status, stage: job.stage, progress: job.progress, error: job.error });
        if (terminal(job.status)) return;
      } catch { /* keep trying */ }
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  async function stream(retried = false) {
    try {
      const res = await fetch(`${API_BASE}/recognition/jobs/${id}/events`, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "text/event-stream" },
        credentials: "include",
        signal: controller.signal,
      });
      if (res.status === 401 && !retried) {
        await refreshSession();
        return stream(true);
      }
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      while (!stopped) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index;
        while ((index = buffer.indexOf("\n\n")) >= 0) {
          const chunk = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          for (const line of chunk.split("\n")) {
            if (!line.startsWith("data: ")) continue;
            const evt = JSON.parse(line.slice(6));
            onEvent(evt);
            if (terminal(evt.status)) finished = true;
          }
        }
      }
      if (!finished && !stopped) await poll();
    } catch (error) {
      if (!stopped && error.name !== "AbortError") await poll();
    }
  }

  stream();
  return () => { stopped = true; controller.abort(); };
}

export default api;
