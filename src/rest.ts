import { Hono, type Context } from "hono";
import { botIdFromToken, isId, newId, parseJson } from "./ids.ts";
import type { Log } from "./log.ts";
import { P } from "./permissions.ts";
import { ApiError, type App, type ID } from "./types.ts";
import * as wire from "./wire.ts";
import { invalidForm, type World } from "./world.ts";

type Env = { Variables: { app: App; body: any } };
type C = Context<Env>;

/** discord.py needs exactly "application/json", with no charset. */
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const none = () => new Response(null, { status: 204 });
const errorBody = (e: ApiError) => ({ message: e.message, code: e.code, ...(e.errors ? { errors: e.errors } : {}) });

async function readBody(req: Request): Promise<any> {
  const type = req.headers.get("content-type") ?? "";
  if (type.startsWith("multipart/form-data")) {
    const form = await req.formData();
    if ([...form.values()].some((v) => typeof v !== "string"))
      throw new ApiError(400, 0, "fakecord: file uploads are not supported yet");
    const payload = form.get("payload_json");
    return payload ? parse(String(payload)) : Object.fromEntries(form);
  }
  const text = await req.text();
  return text ? parse(text) : {};
}
function parse(text: string): any {
  try { return parseJson(text); } catch { throw new ApiError(400, 50109, "The request body contains invalid JSON."); }
}
const object = (v: any) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw invalidForm("_root", "DICT_TYPE_CONVERT", "Only dictionaries may be used in a DictType");
  return v;
};
const list = (v: any): any[] => {
  if (!Array.isArray(v)) throw invalidForm("_root", "LIST_TYPE_CONVERT", "Only iterables may be used in a ListType");
  return v;
};
function limitOf(c: C, max: number, normal: number): number {
  const raw = c.req.query("limit");
  if (raw === undefined) return normal;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) throw invalidForm("limit", "NUMBER_TYPE_MAX", `int value should be between 1 and ${max}.`);
  return n;
}
/** The bot sends the audit log reason as URL-encoded text. */
const reason = (c: C) => {
  const r = c.req.header("x-audit-log-reason");
  if (!r) return null;
  try { return decodeURIComponent(r); } catch { return r; }
};

export function createRest(world: World, log: Log): Hono<Env> {
  const api = new Hono<Env>();

  api.onError((err) => {
    if (err instanceof ApiError) return json(errorBody(err), err.status);
    console.error(err);
    return json({ message: "fakecord: internal error, see the server output", code: 0 }, 500);
  });
  api.notFound((c) => json({ message: `fakecord: ${c.req.method} ${c.req.path.replace(/^\/api(\/v\d+)?/, "")} is not supported yet`, code: 0 }, 404));

  api.use("*", async (c, next) => {
    const path = c.req.path.replace(/^\/api(\/v\d+)?/, "");
    let failed: ApiError | null = null;
    if (path !== "/gateway") {
      const id = botIdFromToken((c.req.header("authorization") ?? "").replace(/^Bot /, ""));
      if (!id) failed = new ApiError(401, 0, "401: Unauthorized");
      else try {
        c.set("app", world.ensureApp(id));
        c.set("body", c.req.method === "GET" || c.req.method === "HEAD" ? {} : await readBody(c.req.raw));
      } catch (e) { if (e instanceof ApiError) failed = e; else throw e; }
    }
    if (failed) c.res = json(errorBody(failed), failed.status);
    else await next();

    // Real 429 errors come in a later plan. Libraries still expect these headers.
    c.header("x-ratelimit-limit", "50");
    c.header("x-ratelimit-remaining", "49");
    c.header("x-ratelimit-reset", (Date.now() / 1000 + 1).toFixed(3));
    c.header("x-ratelimit-reset-after", "1.000");
    c.header("x-ratelimit-bucket", new Bun.CryptoHasher("md5").update(`${c.req.method} ${path.replace(/\/\d{17,20}/g, "/:id")}`).digest("hex"));
    const response = c.res.headers.get("content-type") === "application/json" ? await c.res.clone().json() : undefined;
    log.add({ kind: "rest", app_id: c.get("app")?.id ?? null, method: c.req.method, path, status: c.res.status, request: c.get("body"), response });
  });

  // Bots must come back to the address that they used for this request.
  const gatewayUrl = (c: C) => { const u = new URL(c.req.url); return `${u.protocol.replace("http", "ws")}//${u.host}/gateway`; };
  const me = (c: C) => c.get("app").id;
  const target = (c: C, name = "user"): ID => (c.req.param(name) === "@me" ? me(c) : c.req.param(name)!);
  const r = new Hono<Env>();

  // ---- Bot ----
  r.get("/gateway", (c) => json({ url: gatewayUrl(c) }));
  r.get("/gateway/bot", (c) => json({
    url: gatewayUrl(c), shards: 1, session_start_limit: { total: 1000, remaining: 1000, reset_after: 0, max_concurrency: 1 },
  }));
  for (const p of ["/oauth2/applications/@me", "/applications/@me"]) r.get(p, (c) => json(wire.application(world, c.get("app"))));
  r.get("/users/@me", (c) => json(wire.selfUser(world.users.get(me(c))!)));
  r.get("/users/@me/guilds", (c) => json(world.guildsOf(me(c)).map((g) => ({
    id: g.id, name: g.name, icon: null, banner: null, owner: g.owner_id === me(c), features: [],
    permissions: world.permissions(me(c), g.id).toString(),
  }))));
  r.delete("/users/@me/guilds/:guild", (c) => { world.leave(c.req.param("guild"), me(c)); return none(); });
  r.get("/users/:user", (c) => {
    const u = world.users.get(c.req.param("user"));
    if (!u) throw new ApiError(404, 10013, "Unknown User");
    return json(wire.user(u));
  });

  // ---- Slash command registration. Running commands comes with version 2. ----
  for (const base of ["/applications/:app/commands", "/applications/:app/guilds/:guild/commands"]) {
    const scope = (c: C) => {
      if (c.req.param("app") !== me(c)) throw new ApiError(403, 20012, "You are not authorized to perform this action on this application");
      const guild = c.req.param("guild") ?? null;
      if (guild) world.guild(me(c), guild);
      return guild;
    };
    const upsert = (app: App, guild: ID | null, body: any) => {
      const name = object(body).name;
      if (typeof name !== "string" || !name || name.length > 32) throw invalidForm("name", "BASE_TYPE_BAD_LENGTH", "Must be between 1 and 32 in length.");
      const same = app.commands.find((x) => x.guild_id === guild && x.body.name === name && (x.body.type ?? 1) === (body.type ?? 1));
      const command = { id: same?.id ?? newId(), guild_id: guild, body };
      app.commands = [...app.commands.filter((x) => x !== same), command];
      return command;
    };
    r.get(base, (c) => { const g = scope(c); return json(c.get("app").commands.filter((x) => x.guild_id === g).map((x) => wire.command(c.get("app"), x))); });
    r.post(base, (c) => {
      const g = scope(c), app = c.get("app"), before = app.commands.length;
      const command = upsert(app, g, c.get("body"));
      world.apps.set(app.id, app);
      return json(wire.command(app, command), app.commands.length > before ? 201 : 200);
    });
    r.put(base, (c) => {
      const g = scope(c), app = c.get("app"), old = app.commands;
      try {
        const made = list(c.get("body")).map((b) => upsert(app, g, b));
        app.commands = [...app.commands.filter((x) => x.guild_id !== g), ...made];
        world.apps.set(app.id, app);
        return json(made.map((x) => wire.command(app, x)));
      } catch (e) { app.commands = old; throw e; }
    });
    r.delete(`${base}/:command`, (c) => {
      const g = scope(c), app = c.get("app"), id = c.req.param("command");
      if (!app.commands.some((x) => x.id === id && x.guild_id === g)) throw new ApiError(404, 10063, "Unknown application command");
      app.commands = app.commands.filter((x) => x.id !== id);
      world.apps.set(app.id, app);
      return none();
    });
  }

  // ---- Servers and members ----
  r.get("/guilds/:guild", (c) => json(wire.guild(world, world.guild(me(c), c.req.param("guild")))));
  r.get("/guilds/:guild/channels", (c) => json(world.channelsOf(world.guild(me(c), c.req.param("guild")).id).map(wire.channel)));
  r.get("/guilds/:guild/roles", (c) => json(world.rolesOf(world.guild(me(c), c.req.param("guild")).id).map(wire.role)));
  r.get("/guilds/:guild/members", (c) => {
    const g = world.guild(me(c), c.req.param("guild")), after = c.req.query("after") ?? "0";
    if (!isId(after) && after !== "0") throw invalidForm("after", "NUMBER_TYPE_COERCE", "Value is not snowflake.");
    return json(world.membersOf(g.id).filter((m) => BigInt(m.user_id) > BigInt(after))
      .sort((a, b) => (BigInt(a.user_id) < BigInt(b.user_id) ? -1 : 1)).slice(0, limitOf(c, 1000, 1)).map((m) => wire.member(world, m)));
  });
  r.get("/guilds/:guild/members/search", (c) => {
    const g = world.guild(me(c), c.req.param("guild")), q = (c.req.query("query") ?? "").toLowerCase();
    return json(world.membersOf(g.id).filter((m) => [m.nick, world.users.get(m.user_id)!.username].some((n) => n?.toLowerCase().startsWith(q)))
      .slice(0, limitOf(c, 1000, 1)).map((m) => wire.member(world, m)));
  });
  r.get("/guilds/:guild/members/:user", (c) => {
    const g = world.guild(me(c), c.req.param("guild"));
    return json(wire.member(world, world.requireMember(g.id, target(c))));
  });
  r.patch("/guilds/:guild/members/:user", (c) =>
    json(wire.member(world, world.editMember(me(c), c.req.param("guild"), target(c), object(c.get("body"))))));
  r.delete("/guilds/:guild/members/:user", (c) => { world.kick(me(c), c.req.param("guild"), target(c)); return none(); });
  r.put("/guilds/:guild/members/:user/roles/:role", (c) => {
    world.setMemberRole(me(c), c.req.param("guild"), target(c), c.req.param("role"), true); return none();
  });
  r.delete("/guilds/:guild/members/:user/roles/:role", (c) => {
    world.setMemberRole(me(c), c.req.param("guild"), target(c), c.req.param("role"), false); return none();
  });
  const ban = (b: { user_id: ID; reason: string | null }) => ({ reason: b.reason, user: wire.user(world.users.get(b.user_id)!) });
  r.get("/guilds/:guild/bans", (c) => {
    const g = world.guild(me(c), c.req.param("guild"), P.BAN_MEMBERS);
    return json([...world.bans.values()].filter((b) => b.guild_id === g.id).map(ban));
  });
  r.get("/guilds/:guild/bans/:user", (c) => {
    const g = world.guild(me(c), c.req.param("guild"), P.BAN_MEMBERS), b = world.bans.get(`${g.id}:${target(c)}`);
    if (!b) throw new ApiError(404, 10026, "Unknown Ban");
    return json(ban(b));
  });
  r.put("/guilds/:guild/bans/:user", (c) => { world.ban(me(c), c.req.param("guild"), target(c), reason(c)); return none(); });
  r.delete("/guilds/:guild/bans/:user", (c) => { world.unban(me(c), c.req.param("guild"), target(c)); return none(); });

  // ---- Channels and messages ----
  const msgs = "/channels/:channel/messages";
  r.get("/channels/:channel", (c) => json(wire.channel(world.channel(me(c), c.req.param("channel")))));
  r.post("/channels/:channel/typing", (c) => { world.typing(me(c), c.req.param("channel")); return none(); });
  // REST hides text by the application's setting, because a request does not carry intents.
  const show = (c: C, m: Parameters<typeof wire.message>[1]) =>
    wire.redact(wire.message(world, m, me(c)), me(c), !!(c.get("app").privileged_intents & (1 << 15)));
  r.get(msgs, (c) => {
    const before = c.req.query("before"), after = c.req.query("after");
    for (const [k, v] of [["before", before], ["after", after]] as const)
      if (v !== undefined && !/^\d{1,20}$/.test(v)) throw invalidForm(k, "NUMBER_TYPE_COERCE", "Value is not snowflake.");
    return json(world.history(me(c), c.req.param("channel"), { limit: limitOf(c, 100, 50), before, after }).map((m) => show(c, m)));
  });
  r.post(msgs, (c) => {
    const body = object(c.get("body"));
    return json({ ...show(c, world.createMessage(me(c), c.req.param("channel"), body)), ...(body.nonce ? { nonce: body.nonce } : {}) });
  });
  r.get(`${msgs}/:message`, (c) => {
    world.channel(me(c), c.req.param("channel"), P.READ_MESSAGE_HISTORY);
    return json(show(c, world.message(c.req.param("channel"), c.req.param("message"))));
  });
  r.patch(`${msgs}/:message`, (c) => json(show(c, world.editMessage(me(c), c.req.param("channel"), c.req.param("message"), object(c.get("body"))))));
  r.delete(`${msgs}/:message`, (c) => { world.deleteMessage(me(c), c.req.param("channel"), c.req.param("message")); return none(); });
  const reaction = `${msgs}/:message/reactions/:emoji/:user`;
  r.put(reaction, (c) => {
    if (c.req.param("user") !== "@me") throw new ApiError(405, 0, "405: Method Not Allowed");
    world.react(me(c), c.req.param("channel"), c.req.param("message"), c.req.param("emoji"), true); return none();
  });
  r.delete(reaction, (c) => {
    world.react(me(c), c.req.param("channel"), c.req.param("message"), c.req.param("emoji"), false, target(c)); return none();
  });

  api.route("/api/v10", r);
  api.route("/api", r);
  return api;
}
