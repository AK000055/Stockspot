import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiTarget = process.env.STOCKSPOT_API_PROXY_TARGET || "http://localhost:4000";

const apiProxy = {
  "/api": {
    target: apiTarget,
    changeOrigin: true,
    configure(proxy) {
      proxy.on("error", (_err, _req, res) => {
        if (!res || res.headersSent || res.writableEnded) {
          return;
        }
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: {
              code: "SERVICE_UNAVAILABLE",
              message: "Backend service is temporarily unavailable. Please try again.",
            },
          })
        );
      });
    },
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-vendor",
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom)[\\/]/,
            },
            {
              name: "motion-vendor",
              test: /node_modules[\\/]framer-motion[\\/]/,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/tests/setup.js"],
    exclude: ["node_modules/**", "dist/**"],
  },
});
