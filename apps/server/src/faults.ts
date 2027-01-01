// Failures on purpose: errors, slow answers and lost answers for the requests of bots. The gateway holds the servers that are down.
import type { Gateway } from "./gateway.ts";
import { ApiError, type ID } from "./types.ts";
import type { World } from "./world.ts";

export type Fault = {
  id: string /** Null is every bot. */;
  app_id: ID | null;
  method:
    | string
    | null /** "*" is one part of the address, and "**" at the end is all that follows. */;
  path: string | null;
  /** Null: the request works, but it is slow or its answer gets lost. */ status: number | null;
  code: number | null;
  message: string | null;
  retry_after: number;
  global: boolean;
  /** Seconds before the answer. */ delay: number;
  lost: boolean /** How many more requests. Null is until it is stopped. */;
  times: number | null;
  until: number | null;
};
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/** What Discord says most of the time with this status. */
const USUAL: Record<number, [number, string]> = {
  400: [50035, "Invalid Form Body"],
  401: [0, "401: Unauthorized"],
  403: [50013, "Missing Permissions"],
  404: [0, "404: Not Found"],
  405: [0, "405: Method Not Allowed"],
  500: [0, "500: Internal Server Error"],
};
const GATE: Record<number, string> = {
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Time-out",
};
const wrong = (text: string) => new ApiError(400, 50035, text);
const number = (v: unknown, name: string, min: number, max: number, whole = false): number => {
  if (typeof v !== "number" || !(v >= min && v <= max) || (whole && !Number.isInteger(v))) {
    throw wrong(`${name} must be a ${whole ? "whole " : ""}number from ${min} to ${max}.`);
  }
  return v;
};
export const outageSeconds = (v: unknown) => (v == null ? null : number(v, "seconds", 0.05, 86400));

export class Faults {
  #list: Fault[] = [];
  #n = 0;
  constructor(
    private world: World,
    private gateway: Gateway,
  ) {}

  add(b: any): Fault {
    const status = b.status == null ? null : number(b.status, "status", 400, 599, true);
    const delay = b.delay == null ? 0 : number(b.delay, "delay", 0, 60);
    const lost = b.lost === true;
    if (status === null && !delay && !lost) {
      throw wrong("Give a status, a delay, or lost.");
    }
    if (status !== null && lost) {
      throw wrong("A lost answer has no status.");
    }
    const method = b.method == null ? null : String(b.method).toUpperCase();
    const path =
      b.path == null
        ? null
        : String(b.path)
            .replace(/^\/api(\/v\d+)?(?=\/)/, "")
            .replace(/\?.*/, "");
    if (method && !METHODS.includes(method)) {
      throw wrong(`method must be one of ${METHODS.join(", ")}.`);
    }
    if (path !== null && !path.startsWith("/")) {
      throw wrong("path must start with /, for example /channels/*/messages");
    }
    if (b.app_id != null && !this.world.apps.has(b.app_id)) {
      throw wrong("There is no bot with this app_id.");
    }
    const f: Fault = {
      id: String(++this.#n),
      app_id: b.app_id ?? null,
      method,
      path,
      status,
      code: b.code == null ? null : number(b.code, "code", 0, 1e9, true),
      message: b.message == null ? null : String(b.message),
      retry_after: b.retry_after == null ? 1 : number(b.retry_after, "retry_after", 0, 86400),
      global: b.global === true,
      delay,
      lost,
      times:
        b.times === null
          ? null
          : b.times === undefined
            ? 1
            : number(b.times, "times", 1, 1e6, true),
      until:
        b.seconds == null ? null : Date.now() + number(b.seconds, "seconds", 0.05, 86400) * 1000,
    };
    this.#list.push(f);
    return f;
  }
  list(): Fault[] {
    return (this.#list = this.#list.filter((f) => f.until === null || f.until > Date.now()));
  }
  /** The same with a sentence for people, for the terminal and the admin panel. */
  show(f: Fault) {
    const s = (n: number) => `${n} ${n === 1 ? "second" : "seconds"}`;
    const bot = f.app_id && this.world.users.get(f.app_id)?.username;
    const what = [
      f.status && `${f.status}${f.status === 429 ? `, wait ${s(f.retry_after)},` : ""}`,
      f.delay && `slow by ${s(f.delay)}`,
      f.lost && "no answer",
    ]
      .filter(Boolean)
      .join(" and ");
    return {
      ...f,
      text: `${what} for ${f.times === 1 ? "the next request" : f.times ? `the next ${f.times} requests` : "all requests"}${f.method ? ` ${f.method}` : ""}${f.path ? ` ${f.path}` : ""}${bot ? ` of ${bot}` : ""}${f.until ? `, for ${s(Math.ceil((f.until - Date.now()) / 1000))}` : ""}`,
    };
  }
  clear(id?: string): void {
    this.#list = id === undefined ? [] : this.#list.filter((f) => f.id !== id);
  }

  /** The failure for this request, if there is one. It counts as used. */
  take(method: string, path: string, appId: ID | null): Fault | undefined {
    const f = this.list().find(
      (x) =>
        (!x.app_id || x.app_id === appId) &&
        (!x.method || x.method === method) &&
        (!x.path || matches(x.path, path)),
    );
    if (f?.times && !--f.times) {
      this.clear(f.id);
    }
    return f;
  }
  /** Says if this address is in a server that is down. */
  isDown(path: string): boolean {
    const [, kind, id] = /^\/(guilds|channels|webhooks)\/(\d+)/.exec(path) ?? [];
    const guild =
      kind === "guilds"
        ? id
        : kind === "channels"
          ? this.world.channels.get(id!)?.guild_id
          : kind
            ? this.world.webhooks.get(id!)?.guild_id
            : null;
    return !!guild && this.gateway.down.has(guild);
  }
}
const matches = (pattern: string, path: string): boolean => {
  const open = pattern.endsWith("/**");
  const parts = (open ? pattern.slice(0, -3) : pattern).replace(/\/$/, "").split("/");
  const real = path.replace(/\/$/, "").split("/");
  return (
    (open ? real.length >= parts.length : real.length === parts.length) &&
    parts.every((p, i) => p === "*" || p === real[i])
  );
};
/** The error that a bot gets. */
export const errorOf = (f: Fault): ApiError =>
  new ApiError(
    f.status!,
    f.code ?? USUAL[f.status!]?.[0] ?? 0,
    f.message ?? USUAL[f.status!]?.[1] ?? `${f.status}: Error`,
  );
/** The machine in front of Discord answers with a page and not with JSON. */
export const pageOf = (f: Fault): Response | null => {
  const text = f.code === null && f.message === null && GATE[f.status!];
  return text
    ? new Response(
        `<html>\r\n<head><title>${f.status} ${text}</title></head>\r\n<body>\r\n<center><h1>${f.status} ${text}</h1></center>\r\n<hr><center>cloudflare</center>\r\n</body>\r\n</html>\r\n`,
        { status: f.status!, headers: { "content-type": "text/html" } },
      )
    : null;
};
/** The header that tells server.ts to give no answer. */
export const LOST = "x-sandcord-lost";
const CUTS = Bun.semver.satisfies(Bun.version, ">=1.5.0");
/** Closes the connection with no answer. Before Bun 1.5 a broken body still arrives as an empty 200, so there we stay silent until Bun closes the line, after 4 seconds. */
export const noAnswer = (req: Request, srv: Bun.Server<any>): Response | Promise<Response> => {
  if (CUTS) {
    return new Response(
      new ReadableStream({
        start(c) {
          c.error();
        },
      }),
    ); // With an error in it, Bun would print it.
  }
  srv.timeout(req, 1);
  return new Promise(() => {});
};
