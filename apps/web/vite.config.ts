import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The API listens on 127.0.0.1:8787 (apps/api/src/config.ts). The page talks to
// it through this proxy, so the browser only ever sees one origin.
const API = `http://127.0.0.1:${process.env.BANANA_API_PORT ?? "8787"}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: { "/jobs": API, "/health": API },
  },
  test: { include: ["test/**/*.test.{ts,tsx}"] },
});
