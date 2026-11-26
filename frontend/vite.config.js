import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // In development the SPA calls /api on its own origin and Vite proxies it,
  // so cookies stay first-party and no CORS setup is needed.
  const target = env.VITE_PROXY_TARGET || "http://127.0.0.1:5300";
  const proxy = { "/api": { target, changeOrigin: true }, "/uploads": { target, changeOrigin: true } };
  return {
    plugins: [react()],
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, proxy },
    build: { chunkSizeWarningLimit: 900 },
  };
});
