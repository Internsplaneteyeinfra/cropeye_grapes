import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";

const grapesDev: ProxyOptions = {
  target: "http://127.0.0.1:3001",
  changeOrigin: false,
  ws: true,
};

const grapesPublic: ProxyOptions = {
  target: "http://127.0.0.1:3001",
  changeOrigin: false,
  rewrite: (path) => `/grapes${path}`,
};

const sugarcaneDev: ProxyOptions = {
  target: "http://127.0.0.1:3002",
  changeOrigin: false,
  ws: true,
};

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // When deployed behind one domain (Render + nginx), gateway is served under /login/
  base: mode === "production" ? "/login/" : "/",
  server: {
    host: true,
    port: 5175,
    strictPort: true,
    allowedHosts: [
      "localhost",

    ],
    proxy: {
      // Canopy vigour portfolio average → live Railway admin (not ngrok).
      "/api/canopy-vigour-average": {
        target: "https://cropeye-grapes-admin-production.up.railway.app",
        changeOrigin: true,
        timeout: 120_000,
        proxyTimeout: 120_000,
        rewrite: () => "/grapes/canopy-vigour/average",
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.setHeader("Accept", "application/json");
            proxyReq.setHeader(
              "Origin",
              "https://cropeye-grapes-admin-production.up.railway.app",
            );
          });
          proxy.on("proxyRes", (proxyRes) => {
            proxyRes.headers["Access-Control-Allow-Origin"] = "*";
          });
        },
      },
      // One ngrok tunnel → gateway, then grapes/sugarcane Vite apps.
      "/grapes": grapesDev,
      "/sugarcan": sugarcaneDev,
      "/Image": grapesPublic,
      "/Pest.json": grapesPublic,
      "/fertilizer.json": grapesPublic,
      "/irrigation.json": grapesPublic,
      "/grape-farm-record-book.pdf": grapesPublic,
      "/location-data-part1.json": grapesPublic,
    },
  },
}));
