import { createHash, timingSafeEqual } from "node:crypto";
import type { ServerWebSocket } from "bun";
import { createControl } from "./control.ts";
import { Faults, LOST, noAnswer } from "./faults.ts";
import { findLogin, metadata } from "./features/oauth.ts";
import { standardSound } from "./features/sounds.ts";
import { defaultAvatar } from "./files.ts";
import { Gateway, type GatewayData } from "./gateway.ts";
import { Interactions } from "./interactions.ts";
import { Log } from "./log.ts";
import { faces, icons } from "./looks.ts";
import { pages, pageVersion } from "./pages.ts";
import { createRest, json, Limits, NO_TOKEN } from "./rest.ts";
import { openDb } from "./store.ts";
import type { App } from "./types.ts";
import { type VoiceData, VoiceServer } from "./voice.ts";
import * as wire from "./wire.ts";
import { World } from "./world.ts";

export interface Options {
  port?: number;
  host?: string;
  dbPath?: string;
  password?: string;
  /** True in a container that shares its port with 127.0.0.1 only. The port rule of the container then does the work of `host`. */
  container?: boolean;
}
interface LiveData {
  kind: "live";
  stop?: () => void;
}
type SocketData = GatewayData | VoiceData | LiveData;

const same = (a: string, b: string) => {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
};
const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const isLoopback = (h: string) => ["localhost", "127.0.0.1", "[::1]", "::1"].includes(h);

export function startServer({
  port = 4500,
  host = "127.0.0.1",
  dbPath = ":memory:",
  password = "",
  container = false,
}: Options = {}) {
  if (!isLoopback(host) && !password && !container) {
    throw new Error(
      "Set a password with --password or SANDCORD_PASSWORD before you open sandcord to other computers.",
    );
  }

  const db = openDb(dbPath);
  const world = new World(db);
  const log = new Log();
  const limits = new Limits();
  const gateway = new Gateway(world, log, limits);
  const interactions = new Interactions(world, gateway, log);
  const faults = new Faults(world, gateway);
  const rest = createRest(world, log, limits, interactions, faults);
  const control = createControl(world, gateway, log, limits, interactions, faults, !!password);
  const secret = crypto.randomUUID();
  world.sign = (path) =>
    `?hm=${createHash("sha256")
      .update(secret + path)
      .digest("hex")}`;

  /** Pictures and files. Links to files are signed, because a picture tag or a bot sends no password. */
  const cdn = (path: string, query: URLSearchParams): Response => {
    const [, kind, owner, name, file] = path.slice(4).split("/").map(safeDecode);
    if (kind === "embed" && owner === "avatars") {
      return defaultAvatar(parseInt(name ?? "0", 10) || 0);
    }
    if (kind === "stickers" && wire.packSticker(owner?.replace(/\.\w+$/, "") ?? "")) {
      return defaultAvatar(Number(owner!.replace(/\.\w+$/, "").slice(-1)));
    }
    if (kind === "emojis" || kind === "stickers") {
      return world.files.response(`${kind}/${owner?.replace(/\.\w+$/, "")}`);
    }
    if (kind === "soundboard-sounds") {
      return (
        standardSound(owner ?? "") ??
        world.files.response(`${kind}/${owner?.replace(/\.\w+$/, "")}`)
      );
    }
    if (kind === "attachments") {
      const key = `attachments/${owner}/${name}`;
      if (password && !same(query.get("hm") ?? "", world.sign(key).slice(4))) {
        return new Response("This link is not valid.", { status: 403 });
      }
      return world.files.response(key, file?.replace(/["\\\r\n]/g, "_"));
    }
    if (kind === "guild-tag-badges") {
      const badge = icons.get(name?.replace(/\.\w+$/, "") ?? "");
      return badge
        ? new Response(Buffer.from(badge, "base64"), { headers: { "content-type": "image/png" } })
        : new Response("Not found", { status: 404 });
    }
    // The look of a person in one server: guilds/{server}/users/{person}/avatars/{picture}.
    if (kind === "guilds") {
      const [, , , , , user, what, hash] = path.split("/").map(safeDecode);
      return world.files.response(`member-${what}/${owner}-${user}/${hash?.replace(/\.\w+$/, "")}`);
    }
    // A webhook can use a picture from another website.
    const link =
      kind === "avatars" && world.files.get(`avatars/${owner}/${name?.replace(/\.\w+$/, "")}`);
    if (link && link.type === "text/x-link") {
      return Response.redirect(Buffer.from(link.bytes).toString(), 302);
    }
    const face =
      !link &&
      (kind === "avatars" ? faces : kind === "icons" ? icons : undefined)?.get(
        name?.replace(/\.\w+$/, "") ?? "",
      );
    if (face) {
      return new Response(Buffer.from(face, "base64"), {
        headers: {
          "content-type": "image/png",
          "cache-control": "max-age=86400",
          "x-content-type-options": "nosniff",
        },
      });
    }
    return world.files.response(`${kind}/${owner}/${name?.replace(/\.\w+$/, "")}`);
  };

  /** Takes the password out of an address. */
  const cut = (path: string): { prefix: string; path: string } => {
    const end = path.indexOf("/", 1);
    const first = path.slice(1, end === -1 ? undefined : end);
    return password && same(safeDecode(first), password)
      ? { prefix: `/${first}`, path: path.slice(first.length + 1) }
      : { prefix: "", path };
  };
  /** Stops other websites from using this server through the user's browser. */
  /** "null" is the origin of any page in a closed frame, so it is never good. A saved address like myapp://x also has it. */
  const saved = (app: App | undefined, from: string) =>
    from !== "null" &&
    !!app?.redirect_uris?.some((u) => URL.canParse(u) && new URL(u).origin === from);
  /** A login in the browser: only from an address that the same app has saved, and only for the login and for a person's token. */
  const mayLogIn = async (req: Request, path: string, from: string): Promise<boolean> => {
    // The router decodes "%74oken" to "token", so an address with a code in it could get around the checks below.
    if (!path.startsWith("/api/") || path.includes("%")) {
      return false;
    }
    if (req.method === "OPTIONS") {
      return [...world.apps.values()].some((a) => saved(a, from));
    }
    const auth = req.headers.get("authorization");
    // Calls that do not read this token must not get in with it.
    if (auth) {
      return (
        !NO_TOKEN.test(path.replace(/^\/api(\/v\d+)?/, "")) &&
        /^Bearer /i.test(auth) &&
        saved(world.apps.get(findLogin(world, auth.slice(7))?.app_id ?? ""), from)
      );
    }
    const end = /^\/api(?:\/v\d+)?\/oauth2\/token(\/revoke)?$/.exec(path);
    if (
      !end ||
      req.method !== "POST" ||
      !(req.headers.get("content-type") ?? "").startsWith("application/x-www-form-urlencoded")
    ) {
      return false;
    }
    const form = Object.fromEntries(new URLSearchParams(await req.clone().text())); // The same reading as in rest.ts.
    if ("payload_json" in form) {
      return false;
    }
    // "client_credentials" gives a token with no consent, so it is not for websites.
    return (
      saved(world.apps.get(form.client_id ?? ""), from) &&
      (!!end[1] || form.grant_type === "authorization_code" || form.grant_type === "refresh_token")
    );
  };
  const refuseWebsite = async (req: Request, url: URL): Promise<Response | null> => {
    if (!password && !isLoopback(url.hostname)) {
      return json({ message: "Open sandcord on localhost.", code: 0 }, 403);
    }
    const from = req.headers.get("origin");
    if (from && from !== url.origin && !(await mayLogIn(req, cut(url.pathname).path, from))) {
      return json({ message: "Requests from other websites are blocked.", code: 0 }, 403);
    }
    return null;
  };
  const pagePassword = `Basic ${Buffer.from(`sandcord:${password}`).toString("base64")}`;
  const refuseGuest = (req: Request): Response | null => {
    if (password && !same(req.headers.get("authorization") ?? "", pagePassword)) {
      return new Response("Password needed. The user name is sandcord.", {
        status: 401,
        headers: { "www-authenticate": 'Basic realm="sandcord"' },
      });
    }
    return null;
  };

  const server = Bun.serve<SocketData>({
    port,
    hostname: host,
    async fetch(req, srv) {
      const url = new URL(req.url);
      const no = await refuseWebsite(req, url);
      if (no) {
        return no;
      }

      // Bots use the Authorization header for their token. So with a password, their address is http://host:port/PASSWORD.
      let { prefix, path } = cut(url.pathname);
      // Some libraries write "@me" as "%40me". Only this code is decoded here, the router does the others.
      path = path.replaceAll("%40", "@");
      // Many apps open the login page at this address.
      if (/^\/api(\/v\d+)?\/oauth2\/authorize$/.test(path) && req.method === "GET") {
        path = "/oauth2/authorize";
      }
      const isBot =
        path.startsWith("/api/") ||
        path.startsWith("/.well-known/") ||
        path === "/gateway" ||
        path === "/gateway/";
      if (isBot && password && !prefix) {
        return json(
          {
            message: "sandcord: put the password in the address, as http://host:port/PASSWORD",
            code: 0,
          },
          401,
        );
      }
      const gatewayUrl = `ws://${url.host}${prefix}/gateway`;
      if (path === "/gateway" || path === "/gateway/") {
        if (url.searchParams.get("encoding") === "etf") {
          return new Response("sandcord supports encoding=json only", { status: 400 });
        }
        const compress = url.searchParams.get("compress");
        return srv.upgrade(req, { data: { kind: "gateway", compress, url: gatewayUrl } })
          ? undefined
          : new Response("WebSocket needed", { status: 426 });
      }
      // A bot brings a token for this, so the address has no password.
      if (path === "/voice" || path === "/voice/") {
        const at = url.hostname.replace(/^\[|\]$/g, "");
        return srv.upgrade(req, {
          data: {
            kind: "voice",
            host: at === "localhost" ? "127.0.0.1" : at,
            version: Math.min(8, Number(url.searchParams.get("v")) || 8),
          },
        })
          ? undefined
          : new Response("WebSocket needed", { status: 426 });
      }
      // Links to files use the address that the bot uses.
      if (path.startsWith("/api/")) {
        world.baseUrl = url.origin;
      }
      if (path.startsWith("/cdn/")) {
        return cdn(path, url.searchParams);
      }
      if (path.startsWith("/api/")) {
        const from = req.headers.get("origin");
        const cors: Record<string, string> =
          from && from !== url.origin
            ? { "access-control-allow-origin": from, vary: "origin" }
            : {};
        if (cors.vary && req.method === "OPTIONS") {
          return new Response(null, {
            status: 204,
            headers: {
              ...cors,
              "access-control-allow-headers": "authorization, content-type",
              "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
            },
          });
        }
        srv.timeout(req, 120); // An answer can be slow on purpose, and Bun gives up after 10 seconds.
        const r = await rest.fetch(new Request(new URL(path + url.search, url.origin), req), {
          gatewayUrl,
        });
        if (r.headers.has(LOST)) {
          return noAnswer(req, srv);
        }
        for (const k in cors) {
          r.headers.set(k, cors[k]!);
        }
        return r;
      }
      if (
        path === "/.well-known/oauth-authorization-server" ||
        path === "/.well-known/openid-configuration"
      ) {
        return json(metadata(`${url.origin}${prefix}`));
      }
      if (path === "/sandcord/health") {
        return json({ sandcord: true });
      }
      const guest = refuseGuest(req);
      if (guest) {
        return guest;
      }
      if (path === "/sandcord/live") {
        return srv.upgrade(req, { data: { kind: "live" } })
          ? undefined
          : new Response("WebSocket needed", { status: 426 });
      }
      const as = /^\/sandcord\/as\/([^/]+)(\/.*)$/.exec(path);
      if (as) {
        return rest.fetch(new Request(new URL(`/api/v10${as[2]}${url.search}`, url.origin), req), {
          gatewayUrl,
          as: as[1],
        });
      }
      if (path.startsWith("/sandcord/clone")) {
        srv.timeout(req, 0); // Discord can say "wait", and Bun gives up after 10 seconds.
      }
      if (path.startsWith("/sandcord/")) {
        return control.fetch(req);
      }
      const page = pages(path);
      if (page) {
        return page;
      }
      return new Response("Not found", { status: 404 });
    },
    websocket: {
      open(ws) {
        if (ws.data.kind === "gateway") {
          return gateway.open(ws as ServerWebSocket<GatewayData>);
        }
        if (ws.data.kind === "voice") {
          return voice.open(ws as ServerWebSocket<VoiceData>);
        }
        listeners.add(ws);
        void pageVersion().then((version) => ws.send(JSON.stringify({ type: "page", version })));
        const a = world.onEvent((e) =>
          ws.send(
            JSON.stringify({
              type: "event",
              ...e,
              ...(e.guild_id === null && e.channel_id
                ? { recipient_ids: world.channels.get(e.channel_id)?.recipient_ids }
                : {}),
            }),
          ),
        );
        const b = log.onEntry((e) => ws.send(JSON.stringify({ type: "log", ...e })));
        ws.data.stop = () => {
          a();
          b();
          listeners.delete(ws);
        };
      },
      message(ws, raw) {
        if (ws.data.kind === "gateway") {
          return gateway.message(ws as ServerWebSocket<GatewayData>, raw);
        }
        if (ws.data.kind === "voice") {
          return voice.message(ws as ServerWebSocket<VoiceData>, raw);
        }
        let m: any;
        try {
          m = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (m?.type === "say") {
          voice.say(String(m.user_id), String(m.guild_id), Buffer.from(String(m.data), "base64"));
        }
      },
      close(ws, code) {
        if (ws.data.kind === "gateway") {
          gateway.close(ws as ServerWebSocket<GatewayData>, code);
        } else if (ws.data.kind === "voice") {
          voice.close(ws as ServerWebSocket<VoiceData>);
        } else {
          ws.data.stop?.();
        }
      },
    },
  });
  const voice = new VoiceServer(
    world,
    gateway,
    log,
    ["localhost", "::1", "[::1]"].includes(host) ? "127.0.0.1" : host,
    server.port!,
  );
  const listeners = new Set<ServerWebSocket<SocketData>>();
  voice.onSound = (sound) => {
    const text = JSON.stringify({ type: "sound", ...sound });
    for (const ws of listeners) {
      ws.send(text);
    }
  };
  const clock = setInterval(() => world.tick(), 5000);
  clock.unref();
  const origin = `http://${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${server.port}`;
  world.baseUrl = origin;
  if (password) {
    world.secretPath = `/${encodeURIComponent(password)}`;
  }
  return {
    url: origin,
    world,
    log,
    gateway,
    limits,
    interactions,
    stop: async () => {
      clearInterval(clock);
      gateway.stop();
      voice.stop();
      await server.stop(true);
      db.close();
    },
  };
}
