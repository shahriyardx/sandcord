import { Hono } from "hono";
import type { Gateway } from "./gateway.ts";
import type { Log } from "./log.ts";
import { json } from "./rest.ts";
import { ApiError } from "./types.ts";
import * as wire from "./wire.ts";
import { SYSTEM, type World } from "./world.ts";

/** The API of our own web pages, at /fakecord. It can act as any fake user. */
export function createControl(world: World, gateway: Gateway, log: Log): Hono {
  const app = new Hono().basePath("/fakecord");
  app.onError((e) => {
    if (e instanceof ApiError) return json({ message: e.message, code: e.code, errors: e.errors }, e.status);
    if (e instanceof SyntaxError) return json({ message: "Invalid JSON", code: 50109 }, 400);
    console.error(e);
    return json({ message: "internal error", code: 0 }, 500);
  });

  app.get("/health", () => json({ fakecord: true }));
  app.get("/state", () => {
    const online = gateway.online();
    return json({
      users: [...world.users.values()],
      bots: [...world.apps.values()].map((a) => ({ id: a.id, online: online.includes(a.id), privileged_intents: a.privileged_intents })),
      guilds: [...world.guilds.values()].map((g) => ({
        ...wire.guild(world, g), channels: world.channelsOf(g.id).map(wire.channel), members: world.membersOf(g.id).map((m) => wire.member(world, m)),
      })),
    });
  });
  app.get("/messages/:channel", (c) => json(world.history(SYSTEM, c.req.param("channel")).map((m) => wire.message(world, m))));
  app.get("/log", () => json(log.entries));

  const post = (path: string, fn: (b: any) => unknown) => app.post(path, async (c) => {
    const body = await c.req.json();
    return json((await fn(typeof body === "object" && body !== null ? body : {})) ?? { ok: true });
  });
  const id = (b: any, key: string): string => {
    if (typeof b[key] !== "string") throw new ApiError(400, 50035, `${key} is required`);
    return b[key];
  };

  /** Give user_id for an existing user, or username (and maybe id) for a new one. */
  post("/join", (b) => {
    const guild = world.guild(SYSTEM, id(b, "guild_id"));
    const userId = b.user_id ?? world.createUser(String(b.username || `user${Math.floor(Math.random() * 10000)}`), b.id ? { id: String(b.id) } : {}).id;
    return wire.member(world, world.join(guild.id, userId));
  });
  post("/leave", (b) => world.leave(id(b, "guild_id"), id(b, "user_id")));
  post("/kick", (b) => world.kick(SYSTEM, id(b, "guild_id"), id(b, "user_id")));
  post("/ban", (b) => world.ban(SYSTEM, id(b, "guild_id"), id(b, "user_id"), b.reason ?? null));
  post("/role", (b) => wire.member(world, world.setMemberRole(SYSTEM, id(b, "guild_id"), id(b, "user_id"), id(b, "role_id"), b.on !== false)));
  post("/message", (b) => wire.message(world, world.createMessage(id(b, "user_id"), id(b, "channel_id"), b)));
  post("/reaction", (b) => world.react(id(b, "user_id"), id(b, "channel_id"), id(b, "message_id"), id(b, "emoji"), b.on !== false));
  post("/typing", (b) => world.typing(id(b, "user_id"), id(b, "channel_id")));
  post("/disconnect", (b) => ({ dropped: gateway.disconnect(id(b, "app_id"), b.resumable !== false) }));
  post("/reset", () => world.reset());
  return app;
}
