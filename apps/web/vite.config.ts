import type { ClientRequest, IncomingMessage } from "node:http";
import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type ProxyOptions } from "vite";

const server = "http://127.0.0.1:4500";
/** The server refuses other websites by their origin. So only the origin of our own page may change. */
export const devOrigin = (origin: string | undefined, host: string | undefined) =>
  origin === `http://${host}` ? server : origin;
const proxy: ProxyOptions = {
  target: server,
  changeOrigin: true,
  ws: true,
  configure: (p) => {
    for (const event of ["proxyReq", "proxyReqWs"] as const) {
      p.on(event, (out: ClientRequest, req: IncomingMessage) => {
        const origin = devOrigin(req.headers.origin, req.headers.host);
        if (origin) {
          out.setHeader("origin", origin);
        }
      });
    }
  },
};

export default defineConfig({
  plugins: [react(), tailwind()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Fixed file names, because the server imports these files and the one-file build packs them.
  // The font goes into the CSS file, so there is no more file to serve.
  build: {
    assetsInlineLimit: 100_000,
    modulePreload: false,
    rollupOptions: {
      output: {
        entryFileNames: "app.js",
        chunkFileNames: "app-[name].js",
        assetFileNames: "app.[ext]",
      },
    },
  },
  base: "/assets/",
  server: { proxy: { "/sandcord": proxy, "/cdn": proxy } },
});
