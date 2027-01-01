import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";
import { code } from "./src/code.mjs";

export default defineConfig({
  site: "https://sandcord.com",
  integrations: [sitemap()],
  markdown: { shikiConfig: code },
  trailingSlash: "always",
});
