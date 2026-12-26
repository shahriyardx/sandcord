import type { ServerWebSocket } from "bun";
import { createHash, timingSafeEqual } from "node:crypto";
import adminPage from "./admin.html" with { type: "text" };
import { createControl } from "./control.ts";
import { Gateway, type GatewayData } from "./gateway.ts";
import { Log } from "./log.ts";
import { createRest, json } from "./rest.ts";
import { openDb } from "./store.ts";
import { World } from "./world.ts";

export interface Options { port?: number; host?: string; dbPath?: string; password?: string }
interface LiveData { kind: "live"; stop?: () => void }

const same = (a: string, b: string) => {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
};
const isLoopback = (h: string) => ["localhost", "127.0.0.1", "[::1]", "::1"].includes(h);

export function startServer({ port = 4500, host = "127.0.0.1", dbPath = ":memory:", password = "" }: Options = {}) {
  if (!isLoopback(host) && !password)
    throw new Error("Set FAKECORD_PASSWORD before you open fakecord to other computers.");

  const db = openDb(dbPath);
  const world = new World(db), log = new Log();
  const gateway = new Gateway(world, log);
  const rest = createRest(world, log), control = createControl(world, gateway, log);

  /** Stops other websites from using this server through the user's browser. */
  const refuseWebsite = (req: Request, url: URL): Response | null => {
    if (!password && !isLoopback(url.hostname)) return json({ message: "Open fakecord on localhost.", code: 0 }, 403);
    const from = req.headers.get("origin");
    if (from && from !== url.origin) return json({ message: "Requests from other websites are blocked.", code: 0 }, 403);
    return null;
  };
  const pagePassword = `Basic ${Buffer.from(`fakecord:${password}`).toString("base64")}`;
  const refuseGuest = (req: Request): Response | null => {
    if (password && !same(req.headers.get("authorization") ?? "", pagePassword))
      return new Response("Password needed. The user name is fakecord.", { status: 401, headers: { "www-authenticate": 'Basic realm="fakecord"' } });
    return null;
  };

  const server = Bun.serve<GatewayData | LiveData>({
    port, hostname: host,
    async fetch(req, srv) {
      const url = new URL(req.url);
      let path = url.pathname;
      const no = refuseWebsite(req, url);
      if (no) return no;

      // Bots use the Authorization header for their token. So with a password, their address is http://host:port/PASSWORD.
      let prefix = "";
      if (password) {
        const end = path.indexOf("/", 1), first = path.slice(1, end === -1 ? undefined : end);
        if (same(first, encodeURIComponent(password))) { prefix = `/${first}`; path = path.slice(prefix.length); }
      }
      const isBot = path.startsWith("/api/") || path === "/gateway" || path === "/gateway/";
      if (isBot && password && !prefix) return json({ message: "fakecord: put the password in the address, as http://host:port/PASSWORD", code: 0 }, 401);
      const gatewayUrl = `ws://${url.host}${prefix}/gateway`;
      if (path === "/gateway" || path === "/gateway/") {
        if (url.searchParams.get("encoding") === "etf") return new Response("fakecord supports encoding=json only", { status: 400 });
        const compress = url.searchParams.get("compress");
        return srv.upgrade(req, { data: { kind: "gateway", compress, url: gatewayUrl } }) ? undefined : new Response("WebSocket needed", { status: 426 });
      }
      if (path.startsWith("/api/")) return rest.fetch(new Request(new URL(path + url.search, url.origin), req), { gatewayUrl });
      if (path === "/fakecord/health") return json({ fakecord: true });
      const guest = refuseGuest(req);
      if (guest) return guest;
      if (path === "/fakecord/live") return srv.upgrade(req, { data: { kind: "live" } }) ? undefined : new Response("WebSocket needed", { status: 426 });
      if (path.startsWith("/fakecord/")) return control.fetch(req);
      if (path === "/admin") return new Response(adminPage as unknown as string, { headers: { "content-type": "text/html; charset=utf-8" } });
      if (path === "/") return Response.redirect("/admin");
      return new Response("Not found", { status: 404 });
    },
    websocket: {
      open(ws) {
        if (ws.data.kind === "gateway") return gateway.open(ws as ServerWebSocket<GatewayData>);
        const a = world.onEvent((e) => ws.send(JSON.stringify({ type: "event", ...e })));
        const b = log.onEntry((e) => ws.send(JSON.stringify({ type: "log", ...e })));
        ws.data.stop = () => { a(); b(); };
      },
      message(ws, raw) { if (ws.data.kind === "gateway") gateway.message(ws as ServerWebSocket<GatewayData>, raw); },
      close(ws) { if (ws.data.kind === "gateway") gateway.close(ws as ServerWebSocket<GatewayData>); else ws.data.stop?.(); },
    },
  });
  const origin = `http://${isLoopback(host) ? "127.0.0.1" : host}:${server.port}`;
  return { url: origin, world, log, gateway, stop: async () => { gateway.stop(); await server.stop(true); db.close(); } };
}
