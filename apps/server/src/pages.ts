import { isAbsolute, join } from "node:path";
// The web pages. "bun run build" in apps/web makes these files. A one-file build packs them.
// @ts-ignore: the files do not exist before the first build
import css from "../../web/dist/app.css" with { type: "file" };
// @ts-ignore
import js from "../../web/dist/app.js" with { type: "file" };
// @ts-ignore
import page from "../../web/dist/index.html" with { type: "text" };

/** In the npm package this is a path next to the script, not a full one. */
const file = (path: string) => Bun.file(isAbsolute(path) ? path : join(import.meta.dir, path));
const safe = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-cache",
  // Only our own script can run. Pictures can come from other sites, because an embed can link to them.
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src data:; img-src 'self' data: blob: https: http:; media-src 'self' https: http:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
/** It changes with each build of the page. */
export const pageVersion = async () => Bun.hash(await file(js).arrayBuffer()).toString(36);
export function pages(path: string): Response | null {
  if (
    path === "/" ||
    path === "/admin" ||
    path === "/developers" ||
    path === "/oauth2/authorize" ||
    path.startsWith("/invite/") ||
    path.startsWith("/channels/")
  ) {
    return new Response(page as unknown as string, {
      headers: { ...safe, "content-type": "text/html; charset=utf-8" },
    });
  }
  if (path === "/assets/app.js") {
    return new Response(file(js), {
      headers: { ...safe, "content-type": "text/javascript; charset=utf-8" },
    });
  }
  if (path === "/assets/app.css") {
    return new Response(file(css), {
      headers: { ...safe, "content-type": "text/css; charset=utf-8" },
    });
  }
  return null;
}
