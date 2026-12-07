import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "node:url";

const configDir = path.dirname(fileURLToPath(import.meta.url));

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async ({ command, mode }) => ({
  plugins: [react()],

  esbuild:
    command === "build" && (mode === "production" || mode === "web")
      ? {
          drop: ["console", "debugger"],
        }
      : undefined,

  resolve: {
    dedupe: ["react", "react-dom", "zustand"],
    alias: {
      "@smart-cut/core": path.resolve(configDir, "../packages/core/src"),
    },
  },

  worker: {
    format: "es",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("@salusoft89/planegcs")) {
            return "vendor-planegcs";
          }
        },
      },
    },
  },

  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("@salusoft89/planegcs")) {
            return "vendor-planegcs";
          }
          if (!id.includes("node_modules")) {
            return undefined;
          }
          if (id.includes("/three/")) {
            return "vendor-three";
          }
          if (id.includes("/konva/") || id.includes("/react-konva/")) {
            return "vendor-konva";
          }
          if (id.includes("/sql.js/")) {
            return "vendor-sql";
          }
          if (id.includes("/exceljs/")) {
            return "vendor-exceljs";
          }
          if (id.includes("/jspdf/") || id.includes("/html2canvas/")) {
            return "vendor-pdf";
          }
          if (id.includes("/@mui/") || id.includes("/@emotion/")) {
            return "vendor-mui";
          }
          if (id.includes("/recharts/") || id.includes("/d3-")) {
            return "vendor-charts";
          }
          return "vendor-libs";
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: mode !== "web",
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
