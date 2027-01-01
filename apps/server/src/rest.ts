import { type Context, Hono } from "hono";
import { checkCommand, permissionsOf } from "./commands.ts";
import { errorOf, type Faults, LOST, pageOf } from "./faults.ts";
import { automod } from "./features/automod.ts";
import { community } from "./features/community.ts";
import { expressions } from "./features/expressions.ts";
import { groups, makeGroup } from "./features/groups.ts";
import { invites } from "./features/invites.ts";
import { lobbies } from "./features/lobbies.ts";
import { checkRedirect, checkScope, findLogin, oauth } from "./features/oauth.ts";
import { polls } from "./features/polls.ts";
import { profiles } from "./features/profiles.ts";
import { scheduled } from "./features/scheduled.ts";
import { shop } from "./features/shop.ts";
import { sounds } from "./features/sounds.ts";
import { stages } from "./features/stage.ts";
import { threads } from "./features/threads.ts";
import { webhooks } from "./features/webhooks.ts";
import { botIdFromToken, newId, parseJson, readTime, toJson } from "./ids.ts";
import type { Interactions } from "./interactions.ts";
import type { Log } from "./log.ts";
import { P } from "./permissions.ts";
import {
  ApiError,
  type App,
  type Guild,
  type ID,
  type Login,
  type Message,
  type Upload,
} from "./types.ts";
import * as wire from "./wire.ts";
import { type Actor, int, invalidForm, required, SYSTEM, str, type World } from "./world.ts";

/** `as` is set when one of our own pages acts as a test user, or as "system" (the admin). */
export interface RestEnv {
  gatewayUrl: string;
  as?: string;
}
type Env = {
  Bindings: RestEnv;
  Variables: {
    app: App | undefined /** Set when a person's token does the request. */;
    login: Login | undefined;
    actor: Actor;
    body: any;
    uploads: Upload[];
  };
};
export type C = Context<Env>;
export type Router = Hono<Env>;
/** What the files in features/ need to answer a request. */
export interface Kit {
  world: World;
  interactions: Interactions;
  me(c: C): Actor;
  self(c: C): ID;
  appOf(c: C): App;
  ownApp(c: C): App;
  guildOf(c: C, perm?: bigint): Guild;
  target(c: C, name?: string): ID;
  show(c: C, m: Message): any;
}

/** discord.py needs exactly "application/json", with no charset. */
export const json = (data: unknown, status = 200) =>
  new Response(toJson(data), { status, headers: { "content-type": "application/json" } });
export const none = () => new Response(null, { status: 204 });
export const errorBody = (e: ApiError) => ({
  message: e.message,
  code: e.code,
  ...(e.errors ? { errors: e.errors } : {}),
  ...e.extra,
});

async function readBody(req: Request): Promise<{ body: any; uploads: Upload[] }> {
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => {
      throw new ApiError(400, 50035, "Invalid Form Body");
    });
    const uploads: Upload[] = [];
    const fields: Record<string, unknown> = {};
    for (const [key, v] of form.entries() as Iterable<[string, string | File]>) {
      if (typeof v === "string") {
        fields[key] = v;
        continue;
      }
      uploads.push({
        field: key,
        key: /^files\[(\d+)\]$/.exec(key)?.[1] ?? String(uploads.length),
        filename: v.name,
        type: v.type.split(";")[0]!,
        bytes: new Uint8Array(await v.arrayBuffer()),
      });
    }
    return { body: fromForm(fields), uploads };
  }
  const text = await req.text();
  if ((req.headers.get("content-type") ?? "").startsWith("application/x-www-form-urlencoded")) {
    return { body: fromForm(Object.fromEntries(new URLSearchParams(text))), uploads: [] };
  }
  return { body: text ? parse(text) : {}, uploads: [] };
}
/** Libraries put the JSON in one field when they send a form. */
function fromForm(fields: Record<string, any>): any {
  return fields.payload_json ? parse(String(fields.payload_json)) : fields;
}
/** These addresses hold their own secret or read it from the body. They do not look at the Authorization header as a token. */
export const NO_TOKEN =
  /^\/(interactions|webhooks)\/\d+\/[\w.-]{20,}(\/|$)|^\/guilds\/\d+\/widget\.(json|png)$|^\/oauth2\/(token(\/revoke)?|keys)$|^\/partner-sdk\/(token|provisional-accounts\/unmerge)$|^\/sticker-packs(\/\d+)?$/;
/** Discord gives these no rate limit headers. */
const NO_LIMIT = /^\/interactions\/\d+\/[^/]+\/callback$|^\/oauth2\/token(\/revoke)?$/;
/** Takes the secrets out of what we write in the log. */
const hidePath = (path: string) =>
  path.replace(/^(\/(?:webhooks|interactions)\/\d+\/)[^/]+/, "$1(hidden)");
const SECRET = new Set([
  "access_token",
  "refresh_token",
  "client_secret",
  "code_verifier",
  "id_token",
  "external_auth_token",
  "secret",
]);
const hide = (v: any): any =>
  Array.isArray(v)
    ? v.map(hide)
    : v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).map(([k, x]) => [
            k,
            SECRET.has(k) ||
            (k === "code" && typeof v.grant_type === "string") ||
            k === "token" ||
            k === "webhook" ||
            (k === "url" && typeof x === "string" && x.includes("/api/webhooks/"))
              ? "(hidden)"
              : x,
          ]),
        )
      : v;
function parse(text: string): any {
  try {
    return parseJson(text);
  } catch {
    throw new ApiError(400, 50109, "The request body contains invalid JSON.");
  }
}
export const object = (v: any) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw invalidForm("_root", "DICT_TYPE_CONVERT", "Only dictionaries may be used in a DictType");
  }
  return v;
};
export const list = (v: any): any[] => {
  if (!Array.isArray(v)) {
    throw invalidForm("_root", "LIST_TYPE_CONVERT", "Only iterables may be used in a ListType");
  }
  return v;
};
export function numberOf(c: C, name: string, normal: number, min: number, max: number): number {
  const raw = c.req.query(name);
  if (raw === undefined) {
    return normal;
  }
  return int(raw, name, min, max);
}
/** Libraries write a yes in more than one way. */
export const yes = (c: C, name: string) => ["true", "True", "1"].includes(c.req.query(name) ?? "");
export const limitOf = (c: C, max: number, normal: number) => numberOf(c, "limit", normal, 1, max);
export function idOf(c: C, name: string): ID | undefined {
  const v = c.req.query(name);
  if (v !== undefined && !/^\d{1,20}$/.test(v)) {
    throw invalidForm(name, "NUMBER_TYPE_COERCE", "Value is not snowflake.");
  }
  return v;
}
/** Here Discord says 400 and not 404 for a message that is not there. The rights come first, so nobody can look for messages in this way. */
const unknownIs400 = <T>(act: () => T): T => {
  try {
    return act();
  } catch (e) {
    throw e instanceof ApiError && e.code === 10008 ? new ApiError(400, e.code, e.message) : e;
  }
};
/** The bot sends the audit log reason as URL-encoded text. */
const reasonOf = (c: C) => {
  const r = c.req.header("x-audit-log-reason");
  if (!r) {
    return null;
  }
  try {
    return decodeURIComponent(r);
  } catch {
    return r;
  }
};

type Rate = [limit: number, seconds: number, steady?: boolean];
/** Real rate limits. They are off until a developer turns them on. */
export class Limits {
  on = false;
  #used = new Map<string, { left: number; reset: number }>();
  constructor(private clock = () => Date.now() / 1000) {}
  /** Two kinds, as on Discord. A window gives all requests back at its end. A steady limit gives one back after each part of the time. */
  take(
    key: string,
    limit = 1000,
    seconds = 1,
    steady = false,
  ): { left: number; wait: number; limit: number; ok: boolean } {
    if (!this.on) {
      return { left: 49, wait: 1, limit: 50, ok: true };
    }
    const now = this.clock();
    if (this.#used.size > 5000) {
      for (const [k, x] of this.#used) {
        if (x.reset <= now) {
          this.#used.delete(k);
        }
      }
    }
    let b = this.#used.get(key);
    if (!b || b.reset <= now) {
      this.#used.set(key, (b = { left: limit, reset: steady ? now : now + seconds }));
    }
    if (!steady) {
      return { ok: b.left-- > 0, left: Math.max(0, b.left), wait: b.reset - now, limit };
    }
    // `reset` is when all requests are back.
    const part = seconds / limit;
    const next = b.reset + part - now;
    if (next > seconds + 1e-6) {
      return { ok: false, left: 0, wait: next - seconds, limit };
    }
    b.reset += part;
    return { ok: true, left: Math.floor((seconds - next) / part + 1e-6), wait: next, limit };
  }
}

/** The events that Discord can send to the web address of an app. */
const WEBHOOK_EVENTS = [
  "APPLICATION_AUTHORIZED",
  "APPLICATION_DEAUTHORIZED",
  "ENTITLEMENT_CREATE",
  "ENTITLEMENT_UPDATE",
  "ENTITLEMENT_DELETE",
  "QUEST_USER_ENROLLMENT",
  "LOBBY_MESSAGE_CREATE",
  "LOBBY_MESSAGE_UPDATE",
  "LOBBY_MESSAGE_DELETE",
  "GAME_DIRECT_MESSAGE_CREATE",
  "GAME_DIRECT_MESSAGE_UPDATE",
  "GAME_DIRECT_MESSAGE_DELETE",
];

const DAY = 86_400;
const CHANNEL = "/channels/\\d+";
const GUILD = "/guilds/\\d+";
const HOOK = "/webhooks/\\d+/[^/]+";
/** The limits that real Discord sent on 2026-12-27, see test/real. It does not publish them and can change them, so a bot must read the headers. */
// ponytail: seen with one bot and mostly one request each. Where one number does not tell the kind of the limit, this takes the window.
const RATES: [RegExp, ...Rate][] = (
  [
    ["(PUT|DELETE) .*/reactions", 1, 0.25],
    [`GET ${CHANNEL}/messages/:id/reactions`, 5, 5],
    [`GET ${CHANNEL}/(messages/)?pins`, 6, 6, true],
    [`(PUT|DELETE) ${CHANNEL}/(messages/)?pins/:id`, 5, 5, true],
    [`(GET|POST|PATCH) ${CHANNEL}/messages(/:id)?`, 5, 5, true],
    [`DELETE ${CHANNEL}/messages/:id`, 3, 1],
    [`POST ${CHANNEL}/messages/bulk-delete`, 1, 3],
    [`POST ${CHANNEL}/messages/:id/crosspost`, 5, 5, true],
    [`POST ${CHANNEL}/typing`, 5, 5, true],
    [`PATCH ${CHANNEL}`, 10, 15],
    [`(PUT|DELETE) ${CHANNEL}/permissions/:id`, 10, 10],
    [`POST ${CHANNEL}/(messages/:id/)?threads`, 50, 300],
    [`GET ${CHANNEL}/threads/archived/.*`, 10, 1],
    [`GET ${CHANNEL}/thread-members/[^/]+`, 5, 1],
    [`POST ${CHANNEL}/invites`, 5, 15, true],
    ["GET /invites/[^/]+", 50, 1],
    ["DELETE /invites/[^/]+", 5, 5, true],
    [`(GET|POST|PATCH|DELETE) ${HOOK}(/messages/[^/]+)?`, 5, 2],
    ["GET /users/\\d+", 30, 30, true],
    ["GET /gateway/bot", 2, 5],
    ["GET /gateway", 100, 1],
    [`PATCH ${GUILD}`, 100, 60],
    [`GET ${GUILD}/preview`, 5, 5],
    [`GET ${GUILD}/channels`, 10, 1],
    [`POST ${GUILD}/channels`, 2000, DAY],
    [`POST ${GUILD}/roles`, 250, 2 * DAY, true],
    [`DELETE ${GUILD}/roles/:id`, 5, 5, true],
    [`GET ${GUILD}/members(/search)?`, 10, 10],
    [`GET ${GUILD}/members/:id`, 5, 1],
    [`GET ${GUILD}/onboarding`, 5, 12],
    [`(PATCH|DELETE) ${GUILD}/emojis/:id`, 10, 20],
    [`POST ${GUILD}/scheduled-events`, 5, 60, true],
    [`GET ${GUILD}/scheduled-events/:id`, 1, 5],
    [`GET ${GUILD}/scheduled-events/:id/users`, 5, 6],
    [`(PATCH|DELETE) ${GUILD}/scheduled-events/:id`, 5, 20, true],
    [`POST ${GUILD}/auto-moderation/rules`, 5, 30, true],
    [`GET ${GUILD}/auto-moderation/rules/:id`, 5, 2],
    [`PATCH ${GUILD}/auto-moderation/rules/:id`, 10, 30, true],
    [`DELETE ${GUILD}/auto-moderation/rules/:id`, 5, 30, true],
    ["POST /applications/\\d+/(guilds/:id/)?commands", 5, 20, true],
    ["(PATCH|DELETE) /applications/\\d+/(guilds/:id/)?commands/:id", 5, 20, true],
  ] as [string, ...Rate][]
).map(([route, ...rate]) => [new RegExp(`^${route}$`), ...rate]);
/** All other routes: so many that only the limit of 50 in a second for the whole bot counts. */
export const rateOf = (bucket: string): Rate => {
  const [, ...rate] = RATES.find(([route]) => route.test(bucket)) ?? [null, 1000, 1];
  return rate as Rate;
};
/** Requests that count together. The part of a path that Discord counts as its own limit is the first id. */
export const bucketOf = (method: string, path: string): string => {
  let n = 0;
  return `${method} ${path.replace(/\/\d{17,20}/g, (id) => (n++ ? "/:id" : id)).replace(/\/reactions\/.*/, "/reactions")}`;
};
const limited = (wait: number, global = false) =>
  new ApiError(429, 0, "You are being rate limited.", undefined, {
    retry_after: Math.ceil(wait * 1000) / 1000,
    global,
  });

/** The ways to install an app: "0" is a server and "1" is a person. */
export function installWays(v: unknown) {
  const ways = object(v);
  const wrong = Object.keys(ways).find((k) => k !== "0" && k !== "1");
  if (wrong !== undefined || !Object.keys(ways).length) {
    throw invalidForm(
      "integration_types_config",
      "BASE_TYPE_CHOICES",
      "Keys must be one of (0, 1).",
    );
  }
  return Object.fromEntries(
    Object.entries(ways).map(([k, x]) => {
      const p = object(x).oauth2_install_params;
      return [
        k,
        p
          ? {
              oauth2_install_params: {
                scopes: list(object(p).scopes).map(String),
                permissions: String(object(p).permissions ?? "0"),
              },
            }
          : {},
      ];
    }),
  );
}
export function createRest(
  world: World,
  log: Log,
  limits: Limits,
  interactions: Interactions,
  faults: Faults,
): Hono<Env> {
  const api = new Hono<Env>();
  const plain = (path: string) => path.replace(/^\/api(\/v\d+)?/, "");

  api.onError((err) => {
    if (err instanceof ApiError) {
      return json(errorBody(err), err.status);
    }
    console.error(err);
    return json({ message: "sandcord: internal error, see the server output", code: 0 }, 500);
  });
  api.notFound((c) =>
    /^\/api\/v\d+\//.test(c.req.path) && !/^\/api\/v(6|9|10)\//.test(c.req.path)
      ? json({ message: "Invalid API version", code: 50041 }, 400)
      : json(
          {
            message: `sandcord: ${c.req.method} ${plain(c.req.path)} is not supported yet`,
            code: 0,
          },
          404,
        ),
  );

  api.use("*", async (c, next) => {
    const path = plain(c.req.path);
    const as = c.env.as;
    let failed: ApiError | null = null;
    let limit: ReturnType<Limits["take"]> | null = null;
    const bucket = bucketOf(c.req.method, path);
    const count = (who: string) => {
      limit = limits.take(`${who} ${bucket}`, ...rateOf(bucket));
      if (!limit.ok) {
        throw limited(limit.wait);
      }
    };
    let renames = "";
    if (path !== "/gateway") {
      try {
        // These addresses hold their own secret, so libraries send no bot token.
        if (NO_TOKEN.test(path)) {
          c.set("actor", "0");
          if (path.startsWith("/webhooks/") && !as) {
            count("webhook");
          }
        } else if (as) {
          c.set("actor", as === "system" ? SYSTEM : world.requireUser(as).id);
          c.set("app", world.apps.get(as));
        } else if (/^Bearer /i.test(c.req.header("authorization") ?? "")) {
          const login = findLogin(world, c.req.header("authorization")!.slice(7));
          if (!login) {
            throw new ApiError(401, 0, "401: Unauthorized");
          }
          checkScope(login, c.req.method, path);
          c.set("login", login);
          c.set("actor", login.user_id);
          if (/^\/applications\/[^/]+(\/guilds\/\d+)?\/(commands(\/\d+)?|attachment)$/.test(path)) {
            c.set("app", world.apps.get(login.app_id));
          }
        } else {
          const id = botIdFromToken((c.req.header("authorization") ?? "").replace(/^Bot /, ""));
          if (!id) {
            throw new ApiError(401, 0, "401: Unauthorized");
          }
          c.set("app", world.ensureApp(id));
          c.set("actor", id);
          const all = limits.take(`${id} global`, 50, 1);
          if (!all.ok) {
            throw limited(all.wait, true);
          }
          count(id);
          if (/^PATCH \/channels\/\d+$/.test(bucket)) {
            renames = `${id} rename ${path}`;
          }
        }
        const [, kind, word] = /^\/(channel|guild|user)s\/([^/]+)/.exec(path) ?? [];
        if (
          kind &&
          !/^\d{1,20}$/.test(word!) &&
          word !== "@me" &&
          !(kind === "guild" && word === "templates")
        ) {
          throw invalidForm(
            `${kind}_id`,
            "NUMBER_TYPE_COERCE",
            `Value "${word}" is not snowflake.`,
          );
        }
        const { body, uploads } =
          c.req.method === "GET" || c.req.method === "HEAD"
            ? { body: {}, uploads: [] }
            : await readBody(c.req.raw);
        // A new name or topic has a hard limit of its own: 2 in 10 minutes.
        if (renames && (body.name !== undefined || body.topic !== undefined)) {
          const r = limits.take(renames, 2, 600);
          if (!r.ok) {
            limit = r;
            throw limited(r.wait);
          }
        }
        c.set("body", body);
        c.set("uploads", uploads);
      } catch (e) {
        if (e instanceof ApiError) {
          failed = e;
        } else {
          throw e;
        }
      }
    }
    // Failures on purpose are only for bots, never for our own pages.
    const appId =
      c.get("app")?.id ??
      c.get("login")?.app_id ??
      (NO_TOKEN.test(path) ? interactions.appOf(path) : null);
    const fault = as || failed ? undefined : faults.take(c.req.method, path, appId);
    if (fault?.delay) {
      await Bun.sleep(fault.delay * 1000);
    }
    if (fault?.status === 429) {
      failed = limited(fault.retry_after, fault.global);
    } else if (fault?.status) {
      failed = errorOf(fault);
    }
    // ponytail: Discord does not say how its API answers for a server that is down, so this is a plain 500.
    else if (!as && !failed && faults.isDown(path)) {
      failed = new ApiError(500, 0, "500: Internal Server Error");
    }
    if (failed) {
      c.res = (fault && pageOf(fault)) ?? json(errorBody(failed), failed.status);
    } else {
      // Handlers run at once and do not wait for anything, so this value cannot reach another request.
      world.reason = reasonOf(c);
      const done = next();
      world.reason = null;
      await done;
    }
    if (as) {
      return;
    }
    c.header("via", "1.1 google"); // discord.py takes a 429 without this for a ban, and gives up.

    // Discord puts no limit on these, and hikari writes an error when it sees the headers here.
    if (!NO_LIMIT.test(path)) {
      const wait = limit?.wait ?? 1;
      c.header("x-ratelimit-limit", String(limit?.limit ?? 50));
      c.header("x-ratelimit-remaining", String(limit?.left ?? 49));
      c.header("x-ratelimit-reset", (Date.now() / 1000 + wait).toFixed(3));
      c.header("x-ratelimit-reset-after", wait.toFixed(3));
      c.header("x-ratelimit-bucket", new Bun.CryptoHasher("md5").update(bucket).digest("hex"));
    }
    if (c.res.status === 429) {
      const { retry_after = 1, global: all } = (failed?.extra ?? {}) as {
        retry_after?: number;
        global?: boolean;
      };
      c.header("retry-after", String(Math.ceil(retry_after)));
      c.header("x-ratelimit-scope", all ? "global" : "user");
      if (all) {
        c.header("x-ratelimit-global", "true");
      }
    }
    // The gateway address can hold the password, so it stays out of the log.
    const response =
      !path.startsWith("/gateway") && c.res.headers.get("content-type") === "application/json"
        ? await c.res.clone().json()
        : undefined;
    log.add({
      kind: "rest",
      app_id: c.get("app")?.id ?? c.get("login")?.app_id ?? null,
      method: c.req.method,
      path: hidePath(path),
      status: fault?.lost ? 0 : c.res.status,
      request: hide(c.get("body")),
      response: hide(response),
      ...(fault ? { made_up: true as const } : {}),
    });
    if (fault?.lost) {
      c.header(LOST, "1");
    }
  });

  /** Who does this request. Null is the admin. */
  const me = (c: C) => c.get("actor");
  /** The same, for things that only a real person or bot can do. */
  const self = (c: C): ID => {
    const id = me(c);
    if (id === SYSTEM) {
      throw new ApiError(400, 0, "sandcord: choose a user for this action");
    }
    return id;
  };
  const appOf = (c: C): App => {
    const app = c.get("app");
    if (!app) {
      throw new ApiError(403, 20001, "Bots only");
    }
    return app;
  };
  const target = (c: C, name = "user"): ID =>
    c.req.param(name) === "@me" ? self(c) : c.req.param(name)!;
  const guildOf = (c: C, perm = 0n) => world.guild(me(c), c.req.param("guild")!, perm);
  const r = new Hono<Env>();

  // ---- Bot ----
  r.get("/gateway", (c) => json({ url: c.env.gatewayUrl }));
  r.get("/gateway/bot", (c) =>
    json({
      url: c.env.gatewayUrl,
      shards: 1,
      session_start_limit: { total: 1000, remaining: 1000, reset_after: 0, max_concurrency: 1 },
    }),
  );
  const ownApp = (c: C) => {
    const app = appOf(c);
    const id = c.req.param("app");
    if (id !== undefined && id !== "@me" && id !== app.id) {
      throw new ApiError(
        403,
        20012,
        "You are not authorized to perform this action on this application",
      );
    }
    return app;
  };
  r.get("/oauth2/applications/@me", (c) => json(wire.application(world, appOf(c))));
  r.get("/applications/:app", (c) => json(wire.application(world, ownApp(c))));
  r.patch("/applications/:app", async (c) => {
    const app = ownApp(c);
    const { description, interactions_endpoint_url: url } = object(c.get("body"));
    if (url !== undefined) {
      app.interactions_endpoint_url = await interactions.checkUrl(app, url);
    }
    const events = object(c.get("body"));
    const { tags, custom_install_url, install_params, icon } = events;
    if (tags !== undefined) {
      app.about = {
        ...app.about,
        tags: list(tags)
          .slice(0, 5)
          .map((t) => str(t, "tags", 0, 20)),
      };
    }
    if (custom_install_url !== undefined) {
      app.about = {
        ...app.about,
        custom_install_url: custom_install_url ? checkRedirect(custom_install_url) : null,
      };
    }
    if (install_params !== undefined) {
      app.about = {
        ...app.about,
        install_params: install_params && {
          scopes: list(object(install_params).scopes).map(String),
          permissions: String(object(install_params).permissions ?? "0"),
        },
      };
    }
    if (icon !== undefined) {
      world.editUser(app.id, { avatar: icon });
    }
    if (events.cover_image !== undefined) {
      const cover = world.files.putImage("app-icons", app.id, events.cover_image);
      const { cover_image: _, ...rest } = app.about ?? {};
      app.about = { ...rest, ...(cover ? { cover_image: cover } : {}) };
    }
    if (events.integration_types_config !== undefined) {
      app.about = {
        ...app.about,
        integration_types_config: installWays(events.integration_types_config),
      };
    }
    if (events.flags !== undefined) {
      app.privileged_intents = wire.intentsOf(Number(events.flags));
    }
    if (events.event_webhooks_types !== undefined) {
      const types = list(events.event_webhooks_types).map(String);
      const odd = types.find((t) => !WEBHOOK_EVENTS.includes(t));
      if (odd !== undefined) {
        throw invalidForm("event_webhooks_types", "BASE_TYPE_CHOICES", `Unknown event "${odd}".`);
      }
      app.event_webhooks_types = types;
    }
    if (events.event_webhooks_url !== undefined) {
      app.event_webhooks_url = await interactions.checkEventsUrl(app, events.event_webhooks_url);
    }
    if (events.event_webhooks_status !== undefined) {
      app.event_webhooks_status = events.event_webhooks_status === 2 ? 2 : 1;
    }
    if (description !== undefined) {
      if (typeof description !== "string" || description.length > 400) {
        throw invalidForm(
          "description",
          "BASE_TYPE_BAD_LENGTH",
          "Must be between 0 and 400 in length.",
        );
      }
      app.description = description;
    }
    const { role_connections_verification_url: link } = c.get("body");
    if (link !== undefined) {
      app.role_connections_verification_url = link ? checkRedirect(link) : null;
    }
    world.apps.set(app.id, app);
    return json(wire.application(world, app));
  });
  r.patch("/users/@me", (c) => {
    const { username, avatar, banner } = object(c.get("body"));
    return json(wire.selfUser(world.editUser(self(c), { username, avatar, banner })));
  });
  r.get("/users/@me/guilds", (c) => {
    const before = idOf(c, "before");
    const after = idOf(c, "after");
    // ponytail: only this answer has the old form (an address with no version is version 6), because websites still use it. Add others when an app needs them.
    const old = !/^\/api\/v([89]|\d\d)\//.test(c.req.path);
    const rights = (all: bigint) =>
      old
        ? { permissions: Number(all & 0x7fffffffn), permissions_new: all.toString() }
        : { permissions: all.toString() };
    return json(
      world
        .guildsOf(self(c))
        .filter(
          (g) =>
            (!before || BigInt(g.id) < BigInt(before)) && (!after || BigInt(g.id) > BigInt(after)),
        )
        .slice(0, limitOf(c, 200, 200))
        .map((g) => ({
          id: g.id,
          name: g.name,
          icon: g.icon ?? null,
          banner: g.banner ?? null,
          owner: g.owner_id === me(c),
          features: wire.features(world, g),
          ...rights(world.permissions(me(c), g.id)),
          ...(yes(c, "with_counts") ? counts(g.id) : {}),
        })),
    );
  });
  const counts = (guildId: ID) => {
    const m = world.membersOf(guildId);
    return {
      approximate_member_count: m.length,
      approximate_presence_count: m.filter((x) => world.presence(x.user_id).status !== "offline")
        .length,
    };
  };
  r.delete("/users/@me/guilds/:guild", (c) => {
    world.leave(c.req.param("guild"), self(c));
    return none();
  });
  r.post("/users/@me/channels", (c) => {
    const b = object(c.get("body"));
    const id = String(b.recipient_id);
    if (b.access_tokens !== undefined) {
      return json(wire.channel(world, makeGroup(world, self(c), b), me(c)));
    }
    return json(wire.channel(world, world.openDm(self(c), id), me(c)));
  });
  r.get("/users/:user{\\d+}", (c) => json(wire.user(world.requireUser(c.req.param("user")))));

  // ---- Command registration ----
  for (const base of ["/applications/:app/commands", "/applications/:app/guilds/:guild/commands"]) {
    const scope = (c: C) => {
      ownApp(c);
      return c.req.param("guild") ? guildOf(c).id : null;
    };
    const upsert = (app: App, guild: ID | null, input: any, id?: ID) => {
      const body = checkCommand(object(input));
      const same = app.commands.find((x) =>
        id
          ? x.id === id
          : x.guild_id === guild && x.body.name === body.name && (x.body.type ?? 1) === body.type,
      );
      const most = (body.type ?? 1) === 1 ? 100 : 15;
      if (
        !same &&
        app.commands.filter(
          (x) => x.guild_id === guild && ((x.body as any).type ?? 1) === (body.type ?? 1),
        ).length >= most
      ) {
        throw new ApiError(400, 30032, `Maximum number of application commands reached (${most})`);
      }
      const command = { id: same?.id ?? newId(), guild_id: guild, body };
      app.commands = same
        ? app.commands.map((x) => (x === same ? command : x))
        : [...app.commands, command];
      return command;
    };
    const find = (c: C) => {
      const g = scope(c);
      const x = appOf(c).commands.find((x) => x.id === c.req.param("command") && x.guild_id === g);
      if (!x) {
        throw new ApiError(404, 10063, "Unknown application command");
      }
      return x;
    };
    r.get(base, (c) => {
      const g = scope(c);
      return json(
        appOf(c)
          .commands.filter((x) => x.guild_id === g)
          .map((x) => wire.command(appOf(c), x)),
      );
    });
    r.post(base, (c) => {
      const g = scope(c);
      const app = appOf(c);
      const before = app.commands.length;
      const command = upsert(app, g, c.get("body"));
      world.apps.set(app.id, app);
      return json(wire.command(app, command), app.commands.length > before ? 201 : 200);
    });
    r.put(base, (c) => {
      const g = scope(c);
      const app = appOf(c);
      const old = app.commands;
      try {
        const made = list(c.get("body")).map((b) => upsert(app, g, b));
        if (new Set(made.map((x) => x.id)).size < made.length) {
          throw invalidForm(
            "name",
            "APPLICATION_COMMANDS_DUPLICATE_NAME",
            "Application command names must be unique",
          );
        }
        app.commands = [...app.commands.filter((x) => x.guild_id !== g), ...made];
        world.apps.set(app.id, app);
        return json(made.map((x) => wire.command(app, x)));
      } catch (e) {
        app.commands = old;
        throw e;
      }
    });
    r.get(`${base}/:command`, (c, next) =>
      c.req.param("command") === "permissions" ? next() : json(wire.command(appOf(c), find(c))),
    );
    r.patch(`${base}/:command`, (c) => {
      const old = find(c);
      const app = appOf(c);
      const command = upsert(
        app,
        old.guild_id,
        { ...old.body, ...object(c.get("body")), type: old.body.type },
        old.id,
      );
      world.apps.set(app.id, app);
      return json(wire.command(app, command));
    });
    r.delete(`${base}/:command`, (c) => {
      const { id } = find(c);
      const app = appOf(c);
      app.commands = app.commands.filter((x) => x.id !== id);
      world.apps.set(app.id, app);
      return none();
    });
  }

  // ---- Who can use a command ----
  const permits = (a: App, guild: ID, id: ID) => ({
    id,
    application_id: a.id,
    guild_id: guild,
    permissions: permissionsOf(a, guild, id) ?? [],
  });
  const appHere = (c: C): App => {
    guildOf(c);
    const a = world.apps.get(c.req.param("app")!);
    if (!a || (c.get("app") && c.get("app") !== a)) {
      throw new ApiError(
        403,
        20012,
        "You are not authorized to perform this action on this application",
      );
    }
    return a;
  };
  r.get("/applications/:app/guilds/:guild/commands/permissions", (c) => {
    const a = appHere(c);
    const g = c.req.param("guild");
    return json(
      [a.id, ...a.commands.map((x) => x.id)]
        .filter((id) => permissionsOf(a, g, id)?.length)
        .map((id) => permits(a, g, id)),
    );
  });
  const onePermission = "/applications/:app/guilds/:guild/commands/:command/permissions";
  r.get(onePermission, (c) => {
    const a = appHere(c);
    const g = c.req.param("guild");
    const id = c.req.param("command");
    if (!permissionsOf(a, g, id)?.length) {
      throw new ApiError(404, 10066, "Unknown application command permissions");
    }
    return json(permits(a, g, id));
  });
  r.put(onePermission, (c) => {
    if (c.get("app")) {
      throw new ApiError(403, 20001, "Bots cannot use this endpoint");
    }
    const a = appHere(c);
    const g = guildOf(c, P.MANAGE_GUILD | P.MANAGE_ROLES).id;
    const id = c.req.param("command");
    const rules = object(c.get("body")).permissions;
    if (id !== a.id && !a.commands.some((x) => x.id === id)) {
      throw new ApiError(404, 10063, "Unknown application command");
    }
    if (
      !Array.isArray(rules) ||
      rules.length > 100 ||
      !rules.every(
        (x) =>
          [1, 2, 3].includes(x?.type) &&
          /^\d+$/.test(String(x.id)) &&
          typeof x.permission === "boolean",
      )
    ) {
      throw invalidForm("permissions", "BASE_TYPE_REQUIRED", "This field is required");
    }
    const before = permissionsOf(a, g, id) ?? [];
    a.command_permissions = {
      ...a.command_permissions,
      [`${g}:${id}`]: rules.map((x) => ({
        id: String(x.id),
        type: x.type,
        permission: x.permission,
      })),
    };
    world.apps.set(a.id, a);
    world.emit({
      t: "APPLICATION_COMMAND_PERMISSIONS_UPDATE",
      guild_id: g,
      only_app: a.id,
      d: permits(a, g, id),
    });
    const after = permissionsOf(a, g, id) ?? [];
    world.writeAudit(g, me(c), 121, id, {
      options: { application_id: a.id },
      changes: [...new Set([...before, ...after].map((x) => x.id))].flatMap((key) => {
        const old = before.find((x) => x.id === key);
        const now = after.find((x) => x.id === key);
        return old?.permission === now?.permission
          ? []
          : [{ key, ...(old ? { old_value: old } : {}), ...(now ? { new_value: now } : {}) }];
      }),
    });
    return json(permits(a, g, id));
  });

  // ---- Answers to commands, buttons and forms ----
  r.post("/interactions/:id/:token/callback", (c) => {
    const answer = interactions.callback(
      c.req.param("id"),
      c.req.param("token"),
      object(c.get("body")),
      c.get("uploads"),
    );
    return yes(c, "with_response") ? json(answer) : none();
  });

  // ---- Servers ----
  r.get("/guilds/:guild", (c) => {
    const g = guildOf(c);
    return json({ ...wire.guild(world, g), ...(yes(c, "with_counts") ? counts(g.id) : {}) });
  });
  // An old address. Some libraries still use it.
  r.patch("/guilds/:guild/members/@me/nick", (c) =>
    json({
      nick: world.editMember(me(c), c.req.param("guild"), self(c), {
        nick: object(c.get("body")).nick ?? null,
      }).nick,
    }),
  );
  r.patch("/guilds/:guild", (c) =>
    json(wire.guild(world, world.editGuild(me(c), c.req.param("guild"), object(c.get("body"))))),
  );
  r.post("/guilds/:guild/mfa", (c) =>
    json({ level: world.setMfa(me(c), c.req.param("guild"), object(c.get("body")).level) }),
  );
  r.get("/guilds/:guild/audit-logs", (c) =>
    json(
      world.auditLog(me(c), c.req.param("guild"), {
        limit: limitOf(c, 100, 50),
        user_id: idOf(c, "user_id"),
        target_id: idOf(c, "target_id"),
        before: idOf(c, "before"),
        after: idOf(c, "after"),
        action_type:
          c.req.query("action_type") === undefined
            ? undefined
            : numberOf(c, "action_type", 0, 0, 1000),
      }),
    ),
  );
  r.get("/guilds/:guild/prune", (c) =>
    json({
      pruned: world.prune(
        me(c),
        c.req.param("guild"),
        numberOf(c, "days", 7, 1, 30),
        (c.req.query("include_roles") ?? "").split(",").filter(Boolean),
        false,
      ),
    }),
  );
  r.post("/guilds/:guild/prune", (c) => {
    const b = object(c.get("body"));
    const roles = [b.include_roles ?? []].flat().map(String);
    const pruned = world.prune(me(c), c.req.param("guild"), b.days ?? 7, roles, true);
    return json({ pruned: b.compute_prune_count === false ? null : pruned });
  });

  for (const path of ["/voice/regions", "/guilds/:guild/regions"]) {
    r.get(path, (c) => {
      if (c.req.param("guild")) {
        guildOf(c);
      }
      return json([
        { id: "local", name: "This computer", custom: false, deprecated: false, optimal: true },
      ]);
    });
  }

  // ---- Server channels ----
  r.get("/guilds/:guild/channels", (c) =>
    json(
      world
        .channelsOf(guildOf(c).id)
        .filter((x) => me(c) === SYSTEM || wire.canSee(world, x, me(c)!))
        .map((x) => wire.channel(world, x)),
    ),
  );
  r.post("/guilds/:guild/channels", (c) =>
    json(
      wire.channel(world, world.addChannel(me(c), c.req.param("guild"), object(c.get("body")))),
      201,
    ),
  );
  r.patch("/guilds/:guild/channels", (c) => {
    world.moveChannels(me(c), c.req.param("guild"), list(c.get("body")).map(object));
    return none();
  });

  // ---- Roles ----
  r.get("/guilds/:guild/roles", (c) => json(world.rolesOf(guildOf(c).id).map(wire.role)));
  r.post("/guilds/:guild/roles", (c) =>
    json(wire.role(world.addRole(me(c), c.req.param("guild"), object(c.get("body"))))),
  );
  r.patch("/guilds/:guild/roles", (c) =>
    json(
      world.moveRoles(me(c), c.req.param("guild"), list(c.get("body")).map(object)).map(wire.role),
    ),
  );
  r.get("/guilds/:guild/roles/member-counts", (c) => {
    const g = guildOf(c);
    const all = world.membersOf(g.id);
    return json(
      Object.fromEntries(
        world
          .rolesOf(g.id)
          .filter((x) => x.id !== g.id)
          .map((x) => [x.id, all.filter((m) => m.roles.includes(x.id)).length]),
      ),
    );
  });
  r.get("/guilds/:guild/roles/:role", (c) =>
    json(wire.role(world.role(guildOf(c).id, c.req.param("role")))),
  );
  r.patch("/guilds/:guild/roles/:role", (c) =>
    json(
      wire.role(
        world.editRole(me(c), c.req.param("guild"), c.req.param("role"), object(c.get("body"))),
      ),
    ),
  );
  r.delete("/guilds/:guild/roles/:role", (c) => {
    world.deleteRole(me(c), c.req.param("guild"), c.req.param("role"));
    return none();
  });

  // ---- Permission questions ----
  for (const base of ["/guilds/:guild", "/channels/:channel"]) {
    const full = (c: C) => c.req.query("implicit") !== "false";
    const place = (c: C) => {
      const channel = c.req.param("channel")
        ? world.channel(me(c), c.req.param("channel")!)
        : undefined;
      return { channel, guild: channel ? world.guild(me(c), channel.guild_id ?? "0") : guildOf(c) };
    };
    r.get(`${base}/permissions/member/:user`, (c) => {
      const { channel, guild } = place(c);
      const m = world.requireMember(guild.id, target(c));
      return json({
        permissions: world.permissions(m.user_id, guild.id, channel, full(c)).toString(),
      });
    });
    r.get(`${base}/permissions/role/:role`, (c) => {
      const { channel, guild } = place(c);
      const role = world.role(guild.id, c.req.param("role"));
      return json({ permissions: world.rolePermissions(role, channel, full(c)).toString() });
    });
  }

  // ---- Members ----
  r.get("/guilds/:guild/members", (c) => {
    const g = guildOf(c);
    const after = BigInt(idOf(c, "after") ?? 0);
    return json(
      world
        .membersOf(g.id)
        .filter((m) => BigInt(m.user_id) > after)
        .sort((a, b) => (BigInt(a.user_id) < BigInt(b.user_id) ? -1 : 1))
        .slice(0, limitOf(c, 1000, 1))
        .map((m) => wire.member(world, m)),
    );
  });
  r.get("/guilds/:guild/members/search", (c) => {
    const g = guildOf(c);
    const q = (c.req.query("query") ?? "").toLowerCase();
    if (!q) {
      throw required("query");
    }
    return json(
      world
        .membersOf(g.id)
        .filter((m) =>
          [m.nick, world.users.get(m.user_id)!.username].some((n) =>
            n?.toLowerCase().startsWith(q),
          ),
        )
        .slice(0, limitOf(c, 1000, 1))
        .map((m) => wire.member(world, m)),
    );
  });
  r.get("/guilds/:guild/members/:user", (c) =>
    json(wire.member(world, world.requireMember(guildOf(c).id, target(c)))),
  );
  r.put("/guilds/:guild/members/:user", (c) => {
    const g = guildOf(c, P.CREATE_INSTANT_INVITE);
    const id = target(c);
    const { access_token, nick, roles, mute, deaf } = object(c.get("body"));
    if (typeof access_token !== "string") {
      throw invalidForm("access_token", "BASE_TYPE_REQUIRED", "This field is required");
    }
    const login = findLogin(world, access_token);
    if (!login || login.user_id !== id || login.app_id !== me(c)) {
      throw new ApiError(403, 50025, "Invalid OAuth2 access token");
    }
    if (!login.scopes.includes("guilds.join")) {
      throw new ApiError(403, 50026, "Missing required OAuth2 scope");
    }
    if (world.member(g.id, id)) {
      return none();
    }
    // Look first, because the server hears about a join at once.
    if (nick != null) {
      str(nick, "nick", 1, 32);
    }
    for (const role of list(roles ?? [])) {
      world.giveable(me(c), g.id, String(role));
    }
    if (mute != null) {
      world.guild(me(c), g.id, P.MUTE_MEMBERS);
    }
    if (deaf != null) {
      world.guild(me(c), g.id, P.DEAFEN_MEMBERS);
    }
    return json(
      wire.member(
        world,
        world.atomic(() => {
          const m = world.join(g.id, id);
          if (mute != null || deaf != null) {
            world.members.set(`${g.id}:${id}`, { ...m, mute: mute === true, deaf: deaf === true });
          }
          const extra = Object.fromEntries(
            Object.entries({ nick, roles }).filter(([, v]) => v !== undefined),
          );
          return Object.keys(extra).length
            ? world.editMember(me(c), g.id, id, extra)
            : world.member(g.id, id)!;
        }),
      ),
      201,
    );
  });
  r.patch("/guilds/:guild/members/:user", (c) =>
    json(
      wire.member(
        world,
        world.editMember(me(c), c.req.param("guild"), target(c), object(c.get("body"))),
      ),
    ),
  );
  r.delete("/guilds/:guild/members/:user", (c) => {
    world.kick(me(c), c.req.param("guild"), target(c));
    return none();
  });
  r.put("/guilds/:guild/members/:user/roles/:role", (c) => {
    world.setMemberRole(me(c), c.req.param("guild"), target(c), c.req.param("role"), true);
    return none();
  });
  r.delete("/guilds/:guild/members/:user/roles/:role", (c) => {
    world.setMemberRole(me(c), c.req.param("guild"), target(c), c.req.param("role"), false);
    return none();
  });

  // ---- Bans ----
  const ban = (b: { user_id: ID; reason: string | null }) => ({
    reason: b.reason,
    user: wire.user(world.users.get(b.user_id)!),
  });
  const banSeconds = (b: any) => b.delete_message_seconds ?? (b.delete_message_days ?? 0) * 86400;
  r.get("/guilds/:guild/bans", (c) => {
    const g = guildOf(c, P.BAN_MEMBERS);
    const before = idOf(c, "before");
    const after = idOf(c, "after");
    return json(
      [...world.bans.values()]
        .filter(
          (b) =>
            b.guild_id === g.id &&
            (!before || BigInt(b.user_id) < BigInt(before)) &&
            (!after || BigInt(b.user_id) > BigInt(after)),
        )
        .slice(0, limitOf(c, 1000, 1000))
        .map(ban),
    );
  });
  r.get("/guilds/:guild/bans/:user", (c) => {
    const g = guildOf(c, P.BAN_MEMBERS);
    const b = world.bans.get(`${g.id}:${target(c)}`);
    if (!b) {
      throw new ApiError(404, 10026, "Unknown Ban");
    }
    return json(ban(b));
  });
  r.put("/guilds/:guild/bans/:user", (c) => {
    world.ban(me(c), c.req.param("guild"), target(c), banSeconds(object(c.get("body"))));
    return none();
  });
  r.delete("/guilds/:guild/bans/:user", (c) => {
    world.unban(me(c), c.req.param("guild"), target(c));
    return none();
  });
  r.post("/guilds/:guild/bulk-ban", (c) => {
    const b = object(c.get("body"));
    return json(world.bulkBan(me(c), c.req.param("guild"), b.user_ids, banSeconds(b)));
  });

  // ---- Voice ----
  r.get("/guilds/:guild/voice-states/:user", (c) =>
    json(world.voiceStateOf(me(c), c.req.param("guild"), target(c))),
  );
  r.put("/channels/:channel/voice-status", (c) => {
    world.setVoiceStatus(me(c), c.req.param("channel"), object(c.get("body")).status);
    return none();
  });

  // ---- Channels ----
  r.get("/channels/:channel", (c) =>
    json(wire.channel(world, world.channel(me(c), c.req.param("channel")), me(c))),
  );
  r.patch("/channels/:channel", (c) =>
    json(
      wire.channel(
        world,
        world.editChannel(me(c), c.req.param("channel"), object(c.get("body"))),
        me(c),
      ),
    ),
  );
  r.delete("/channels/:channel", (c) =>
    json(wire.channel(world, world.deleteChannel(me(c), c.req.param("channel")), me(c))),
  );
  r.post("/channels/:channel/typing", (c) => {
    world.typing(self(c), c.req.param("channel"));
    return none();
  });
  r.put("/channels/:channel/permissions/:target", (c) => {
    world.setOverwrite(me(c), c.req.param("channel"), c.req.param("target"), object(c.get("body")));
    return none();
  });
  r.delete("/channels/:channel/permissions/:target", (c) => {
    world.setOverwrite(me(c), c.req.param("channel"), c.req.param("target"), null);
    return none();
  });

  // ---- Messages ----
  const msgs = "/channels/:channel/messages";
  // REST hides text by the application's setting, because a request does not carry intents.
  const show = (c: C, m: Parameters<typeof wire.message>[1]) => {
    const full = wire.message(world, m, me(c));
    const app = c.get("app");
    return app
      ? wire.redact(
          full,
          app.id,
          !!(app.privileged_intents & (1 << 15)),
          !world.channels.get(m.channel_id)?.guild_id,
        )
      : full;
  };
  r.get(msgs, (c) =>
    json(
      world
        .history(me(c), c.req.param("channel"), {
          limit: limitOf(c, 100, 50),
          before: idOf(c, "before"),
          after: idOf(c, "after"),
          around: idOf(c, "around"),
        })
        .map((m) => show(c, m)),
    ),
  );
  /** Messages with a nonce that must be unique, for some minutes. */
  const nonces = new Map<string, { id: ID; at: number }>();
  r.post(msgs, (c) => {
    const body = object(c.get("body"));
    const channel = c.req.param("channel");
    const key =
      body.enforce_nonce === true && body.nonce != null
        ? `${self(c)}:${channel}:${body.nonce}`
        : "";
    for (const [k, v] of nonces) {
      if (Date.now() - v.at > 5 * 60_000) {
        nonces.delete(k);
      }
    }
    const same = key && world.messages.get(nonces.get(key)?.id ?? "");
    const m = same || world.createMessage(self(c), channel, body, c.get("uploads"));
    if (key) {
      nonces.set(key, { id: m.id, at: nonces.get(key)?.at ?? Date.now() });
    }
    return json({ ...show(c, m), ...(body.nonce != null ? { nonce: body.nonce } : {}) });
  });
  r.post(`${msgs}/bulk-delete`, (c) => {
    world.bulkDelete(me(c), c.req.param("channel"), object(c.get("body")).messages);
    return none();
  });

  // ---- Pins, on the new and the old address ----
  r.get(`${msgs}/pins`, (c) => {
    world.channel(me(c), c.req.param("channel"), P.READ_MESSAGE_HISTORY);
    const before = c.req.query("before");
    if (before && Number.isNaN(readTime(before))) {
      throw invalidForm(
        "before",
        "DATE_TIME_TYPE_PARSE",
        "Could not parse the time. Should be ISO8601.",
      );
    }
    const all = world
      .pins(c.req.param("channel"))
      .filter((m) => !before || m.pinned_at! < new Date(readTime(before)).toISOString());
    const n = limitOf(c, 50, 50);
    return json({
      items: all.slice(0, n).map((m) => ({ pinned_at: m.pinned_at, message: show(c, m) })),
      has_more: all.length > n,
    });
  });
  r.get("/channels/:channel/pins", (c) => {
    world.channel(me(c), c.req.param("channel"), P.READ_MESSAGE_HISTORY);
    return json(
      world
        .pins(c.req.param("channel"))
        .slice(0, 50)
        .map((m) => show(c, m)),
    );
  });
  for (const base of [`${msgs}/pins/:message`, "/channels/:channel/pins/:message"]) {
    r.put(base, (c) => {
      unknownIs400(() => world.pin(me(c), c.req.param("channel")!, c.req.param("message")!, true));
      return none();
    });
    r.delete(base, (c) => {
      world.pin(me(c), c.req.param("channel")!, c.req.param("message")!, false);
      return none();
    });
  }

  r.get(`${msgs}/:message`, (c) => {
    world.channel(me(c), c.req.param("channel"), P.READ_MESSAGE_HISTORY);
    return json(show(c, world.message(c.req.param("channel"), c.req.param("message"), me(c))));
  });
  r.patch(`${msgs}/:message`, (c) =>
    json(
      show(
        c,
        world.editMessage(
          self(c),
          c.req.param("channel"),
          c.req.param("message"),
          object(c.get("body")),
          c.get("uploads"),
        ),
      ),
    ),
  );
  r.delete(`${msgs}/:message`, (c) => {
    world.deleteMessage(me(c), c.req.param("channel"), c.req.param("message"));
    return none();
  });

  const kit: Kit = { world, interactions, me, self, appOf, ownApp, guildOf, target, show };
  for (const mount of [
    threads,
    expressions,
    polls,
    webhooks,
    invites,
    scheduled,
    automod,
    community,
    sounds,
    stages,
    shop,
    oauth,
    lobbies,
    groups,
    profiles,
  ]) {
    mount(r, kit);
  }

  // ---- Reactions ----
  const reactions = `${msgs}/:message/reactions`;
  r.delete(reactions, (c) => {
    world.clearReactions(me(c), c.req.param("channel"), c.req.param("message"));
    return none();
  });
  r.get(`${reactions}/:emoji`, (c) => {
    const after = BigInt(idOf(c, "after") ?? 0);
    if (c.req.query("type") === "1") {
      return json([]); // Super reactions. Bots cannot make them, and people here do not.
    }
    return json(
      world
        .reactors(me(c), c.req.param("channel"), c.req.param("message"), c.req.param("emoji"))
        .filter((u) => BigInt(u.id) > after)
        .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
        .slice(0, limitOf(c, 100, 25))
        .map(wire.user),
    );
  });
  r.delete(`${reactions}/:emoji`, (c) => {
    world.clearReactions(
      me(c),
      c.req.param("channel"),
      c.req.param("message"),
      c.req.param("emoji"),
    );
    return none();
  });
  r.put(`${reactions}/:emoji/:user`, (c) => {
    if (c.req.param("user") !== "@me") {
      throw new ApiError(405, 0, "405: Method Not Allowed");
    }
    world.react(
      self(c),
      c.req.param("channel"),
      c.req.param("message"),
      c.req.param("emoji"),
      true,
    );
    return none();
  });
  r.delete(`${reactions}/:emoji/:user`, (c) => {
    world.react(
      self(c),
      c.req.param("channel"),
      c.req.param("message"),
      c.req.param("emoji"),
      false,
      target(c),
    );
    return none();
  });

  for (const version of ["/v10", "/v9", "/v6", ""]) {
    api.route(`/api${version}`, r);
  }
  return api;
}
