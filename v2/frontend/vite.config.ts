import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const api = process.env.API_URL ?? "http://127.0.0.1:8001";

export default defineConfig({
  plugins: [react()],
  server: { port: 5174, strictPort: true, proxy: { "/api": { target: api, changeOrigin: true, ws: true } } },
  preview: { port: 5174, strictPort: true, proxy: { "/api": { target: api, changeOrigin: true, ws: true } } },
});
