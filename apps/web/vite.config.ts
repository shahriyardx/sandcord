import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = "http://127.0.0.1:4500";
const proxy = { target: server, changeOrigin: true, ws: true, headers: { origin: server } };

export default defineConfig({
  plugins: [react()],
  // Fixed file names, because the server imports these files and the one-file build packs them.
  build: { modulePreload: false, rollupOptions: { output: { entryFileNames: "app.js", chunkFileNames: "app-[name].js", assetFileNames: "app.[ext]" } } },
  base: "/assets/",
  server: { proxy: { "/fakecord": proxy, "/cdn": proxy } },
});
