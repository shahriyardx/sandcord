import { Hono } from "hono";
import { readServer, servers, tokenFrom } from "./discord.ts";
import { type Faults, outageSeconds } from "./faults.ts";
import { cloneGuild } from "./features/clone.ts";
import { answerOnboarding, askToJoin } from "./features/community.ts";
import { findInvite, guildFromTemplate, setVanity, useInvite } from "./features/invites.ts";
import { lobby, setActivity } from "./features/lobbies.ts";
import {
  authorize,
  checkRedirect,
  installFor,
  SCOPES,
  setConnections,
  setRoleLinks,
} from "./features/oauth.ts";
import { vote } from "./features/polls.ts";
import { setInterest } from "./features/scheduled.ts";
import {
  buy,
  changeSubscription,
  createSku,
  deleteSku,
  entitlement,
  skuJson,
  subscription,
} from "./features/shop.ts";
import { guildSound, soundsOf, voiceEffect } from "./features/sounds.ts";
import { stage } from "./features/stage.ts";
import type { Gateway } from "./gateway.ts";
import { makeToken, parseJson } from "./ids.ts";
import type { Interactions } from "./interactions.ts";
import type { Log } from "./log.ts";
import { newFace, newLook, newStatus } from "./looks.ts";
import { P } from "./permissions.ts";
import { errorBody, installWays, json, type Limits } from "./rest.ts";
import { Stop } from "./stop.ts";
import { ApiError, type Message } from "./types.ts";
import * as wire from "./wire.ts";
import { SYSTEM, str, type World } from "./world.ts";

/** The API of our own web pages, at /sandcord. It can act as any test user. */
export function createControl(
  world: World,
  gateway: Gateway,
  log: Log,
  limits: Limits,
  interactions: Interactions,
  faults: Faults,
  shared = false,
): Hono {
  const app = new Hono().basePath("/sandcord");
  app.onError((e) => {
    if (e instanceof ApiError) {
      return json(errorBody(e), e.status);
    }
    if (e instanceof Stop) {
      return json({ message: e.message, code: 0 }, 400);
    }
    if (e instanceof SyntaxError) {
      return json({ message: "Invalid JSON", code: 50109 }, 400);
    }
    console.error(e);
    return json({ message: "internal error", code: 0 }, 500);
  });

  app.get("/state", () => {
    const online = gateway.online();
    return json({
      users: [...world.users.values()].map((u) => ({ ...u, primary_guild: u.tag ?? null })),
      bots: [...world.apps.values()].map((a) => ({
        id: a.id,
        online: online.includes(a.id),
        privileged_intents: a.privileged_intents,
        commands: a.commands.map((x) => ({
          id: x.id,
          guild_id: x.guild_id,
          name: x.body.name,
          type: x.body.type ?? 1,
          description: x.body.description ?? "",
        })),
        public_key: world.appKey(a).public_key,
        interactions_endpoint_url: a.interactions_endpoint_url ?? null,
        event_webhooks_url: a.event_webhooks_url ?? null,
        event_webhooks_types: a.event_webhooks_types ?? [],
        redirect_uris: a.redirect_uris ?? [],
        role_metadata: a.role_metadata ?? [],
        description: a.description ?? "",
        tags: a.about?.tags ?? [],
        install_params: a.about?.install_params ?? null,
        ways: Object.keys(a.about?.integration_types_config ?? { "0": {} }),
        user_installs: a.user_installs ?? [],
        public_client: !!a.public_client,
        role_connections_verification_url: a.role_connections_verification_url ?? null,
      })),
      rate_limits: limits.on,
      guilds: [...world.guilds.values()].map((g) => ({
        ...wire.guild(world, g),
        channels: world.channelsOf(g.id).map((c) => wire.channel(world, c)),
        members: world.membersOf(g.id).map((m) => wire.member(world, m)),
      })),
    });
  });
  /** Everything that one person sees in the Discord window. */
  app.get("/view/:user", (c) => {
    const me = world.requireUser(c.req.param("user"));
    return json({
      me: wire.selfUser(me),
      presence: world.presence(me.id),
      guilds: world.guildsOf(me.id).map((g) => ({
        ...wire.guild(world, g),
        tag: g.community?.tag?.text ?? null,
        permissions: world.permissions(me.id, g.id).toString(),
        roles: world
          .rolesOf(g.id)
          .map((r) => ({ ...wire.role(r), ...(r.links ? { links: r.links } : {}) })),
        channels: world
          .channelsOf(g.id)
          .map((x) => ({
            ...wire.channel(world, x),
            permissions: world.permissions(me.id, g.id, x).toString(),
          }))
          .filter((x) => BigInt(x.permissions) & P.VIEW_CHANNEL),
        threads: world
          .threadsOf(g.id)
          .filter((t) => world.permissions(me.id, g.id, t) & P.VIEW_CHANNEL)
          .map((t) => ({
            ...wire.channel(world, t, me.id),
            permissions: world.permissions(me.id, g.id, t).toString(),
          })),
        members: world.membersOf(g.id).map((m) => ({
          ...wire.member(world, m),
          boosts: m.boosts ?? 0,
          status: world.presence(m.user_id).status,
          activities: world.presence(m.user_id).activities,
        })),
        voice_states: [...world.voice.values()].filter((v) => v.guild_id === g.id),
        stage_instances: [...world.stages.values()].filter((x) => x.guild_id === g.id).map(stage),
        soundboard_sounds: soundsOf(world, g.id).map((x) => guildSound(world, x)),
      })),
      dms: world.dmsOf(me.id).map((x) => wire.channel(world, x, me.id)),
    });
  });
  app.get("/messages/:channel", (c) =>
    json(world.history(SYSTEM, c.req.param("channel")).map((m) => wire.message(world, m))),
  );
  /** What bots wrote or changed since a moment in milliseconds, as one person sees it. "system" sees all. The Python test helper waits with it. */
  app.get("/news/:user", (c) => {
    const who = c.req.param("user");
    const me = who === "system" ? SYSTEM : world.requireUser(who).id;
    const after = Number(c.req.query("after")) || 0;
    const sees = (m: Message) => {
      try {
        world.channel(me, m.channel_id);
        return me === SYSTEM || !m.ephemeral_to || m.ephemeral_to === me;
      } catch {
        return false;
      }
    };
    return json(
      [...world.messages.values()]
        .filter(
          (m) =>
            (m.webhook_author || world.users.get(m.author_id)?.bot) &&
            m.type !== 7 &&
            (Number((BigInt(m.id) >> 22n) + 1420070400000n) >= after ||
              Date.parse(m.edited_timestamp ?? "") >= after) &&
            sees(m),
        )
        .map((m) => wire.message(world, m, me)),
    );
  });
  app.get("/commands/:channel", (c) =>
    json(interactions.available(c.req.query("user") ?? "", c.req.param("channel"))),
  );
  app.get("/form/:user", (c) => json(interactions.form(c.req.param("user"))));
  app.get("/log", () => json(log.entries));

  const post = (path: string, fn: (b: any) => unknown) =>
    app.post(path, async (c) => {
      const body = parseJson(await c.req.text());
      return json(
        (await fn(typeof body === "object" && body !== null ? body : {})) ?? { ok: true },
      );
    });
  const id = (b: any, key: string): string => {
    if (typeof b[key] !== "string") {
      throw new ApiError(400, 50035, `${key} is required`);
    }
    return b[key];
  };

  /** Give user_id for an existing user, or username (and maybe id) for a new one. With `invite` in place of guild_id, the use of the invite counts. */
  post("/join", (b) => {
    if (b.invite) {
      findInvite(world, String(b.invite));
    } else {
      world.guild(SYSTEM, id(b, "guild_id"));
    }
    const { username, ...look } = b.username
      ? { username: String(b.username), avatar: newFace() }
      : { ...newLook(world.names()), status: newStatus() };
    const userId =
      b.user_id ??
      world.createUser(username, { ...look, ...(b.id ? { id: String(b.id) } : {}) }).id;
    return wire.member(
      world,
      b.invite ? useInvite(world, String(b.invite), userId) : world.join(b.guild_id, userId),
    );
  });
  post("/boost", (b) =>
    wire.member(world, world.boost(id(b, "guild_id"), id(b, "user_id"), b.count ?? 1)),
  );
  post("/leave", (b) => world.leave(id(b, "guild_id"), id(b, "user_id")));
  post("/kick", (b) => world.kick(SYSTEM, id(b, "guild_id"), id(b, "user_id")));
  post("/ban", (b) => world.ban(SYSTEM, id(b, "guild_id"), id(b, "user_id")));
  post("/role", (b) =>
    wire.member(
      world,
      world.setMemberRole(
        SYSTEM,
        id(b, "guild_id"),
        id(b, "user_id"),
        id(b, "role_id"),
        b.on !== false,
      ),
    ),
  );
  post("/message", (b) =>
    wire.message(world, world.createMessage(id(b, "user_id"), id(b, "channel_id"), b)),
  );
  /** Uses a slash command, a button, a menu or a form. The answer comes when the bot has answered. */
  post("/interaction", (b) => interactions.run(b));
  /** Removes a private message, as "Dismiss message" does. */
  post("/dismiss", (b) => {
    const m = world.message(id(b, "channel_id"), id(b, "message_id"), id(b, "user_id"));
    if (!m.ephemeral_to) {
      throw new ApiError(400, 0, "sandcord: this message is not private");
    }
    world.removeMessage(m);
  });
  post("/reaction", (b) =>
    world.react(
      id(b, "user_id"),
      id(b, "channel_id"),
      id(b, "message_id"),
      id(b, "emoji"),
      b.on !== false,
    ),
  );
  /** answer_ids is the full new vote. An empty list takes the vote back. */
  post("/poll/vote", (b) =>
    vote(world, id(b, "user_id"), id(b, "channel_id"), id(b, "message_id"), b.answer_ids),
  );
  /** Moves the clock, so that you do not wait for a thread to archive or a poll to end. */
  post("/tick", (b) => world.tick(Date.now() + (Number(b.minutes) || 0) * 60_000));
  post("/typing", (b) => world.typing(id(b, "user_id"), id(b, "channel_id")));
  /** Shows an emoji in the voice channel that the person is in. */
  post("/voice/effect", (b) =>
    voiceEffect(
      world,
      id(b, "user_id"),
      world.voice.get(`${b.guild_id}:${b.user_id}`)?.channel_id ?? "",
      { emoji: id(b, "emoji") },
    ),
  );
  post("/voice", (b) => world.setVoice(id(b, "user_id"), id(b, "guild_id"), b));
  post("/presence", (b) => world.setPresence(id(b, "user_id"), b));
  post("/user", (b) =>
    wire.user(
      b.user_id
        ? world.editUser(id(b, "user_id"), b)
        : world.createUser(b.username, {
            avatar: newFace(),
            ...(b.global_name ? { global_name: String(b.global_name) } : {}),
          }),
    ),
  );
  post("/face", (b) => wire.user(world.randomFace(id(b, "user_id"))));
  post("/look", (b) => wire.user(world.randomLook(id(b, "user_id"))));
  post("/guild", (b) =>
    wire.guild(
      world,
      b.template
        ? guildFromTemplate(world, String(b.template), b.name, id(b, "owner_id"))
        : world.createGuild(b.name, id(b, "owner_id")),
    ),
  );
  /** With a password, other people can be here too. They must not read real servers with the owner's DISCORD_TOKEN. */
  const cloneToken = (typed: unknown) => (shared ? tokenFrom(typed, "") : tokenFrom(typed));
  /** The real servers of a bot. The window asks for a token only when none is set. We use it one time, and never keep it. */
  post("/clone/servers", async (b) => {
    const token = cloneToken(b.token);
    return token
      ? {
          servers: (await servers(token)).map((g) => ({
            id: g.id,
            name: g.name,
            here: world.guilds.has(g.id),
          })),
        }
      : { needs_token: true };
  });
  /** Copies a real server. The command "sandcord clone" sends what Discord says about it. The window sends server_id, and then we read it here. */
  post("/clone", async (b) => {
    if (b.server_id === undefined) {
      const g = cloneGuild(world, b);
      return { id: g.id, name: g.name };
    }
    const token = cloneToken(b.token);
    const server = id(b, "server_id");
    if (!token) {
      throw new Stop("Give the token of your bot.");
    }
    if (world.guilds.has(server) && b.replace !== true) {
      throw new Stop("A copy of this server is already here.");
    }
    const copy = await readServer(token, server);
    const g = cloneGuild(world, { ...copy, replace: b.replace });
    // The person at the window is not in the copy, so they go on as its owner. A bot cannot sit at the window.
    const people = copy.members.filter((m) => !m.user.bot).map((m) => m.user.id);
    return {
      id: g.id,
      name: g.name,
      person: people.includes(g.owner_id) ? g.owner_id : (people[0] ?? null),
      roles: copy.guild.roles.length - 1,
      channels: copy.channels.length,
      members: copy.members.length,
      sees_all: copy.sees_all,
    };
  });
  post("/event/interest", (b) =>
    setInterest(world, id(b, "user_id"), id(b, "event_id"), b.on !== false, b.exception_id),
  );
  /** A new member answers the questions of the server. */
  post("/onboarding", (b) =>
    answerOnboarding(
      world,
      id(b, "guild_id"),
      id(b, "user_id"),
      Array.isArray(b.option_ids) ? b.option_ids : [],
    ),
  );
  post("/join-request", (b) =>
    askToJoin(
      world,
      id(b, "guild_id"),
      b.user_id ?? world.createUser(String(b.username), { avatar: newFace() }).id,
      b.answers ?? {},
    ),
  );
  post("/vanity", (b) => setVanity(world, id(b, "guild_id"), b.code));
  post("/guild/delete", (b) => world.deleteGuild(b.user_id ?? SYSTEM, id(b, "guild_id")));
  post("/populate", (b) => {
    world.populate(id(b, "guild_id"), b.count);
    // Bots read the new member list when they connect again.
    for (const a of world.apps.keys()) {
      if (world.member(b.guild_id, a)) {
        gateway.disconnect(a, false);
      }
    }
  });
  /** Makes a bot and gives its token. We do not keep the token: any token with the right id works. */
  post("/app", (b) => {
    const a = world.createApp(b.name);
    return { id: a.id, token: makeToken(a.id) };
  });
  post("/app/token", (b) => {
    if (!world.apps.has(id(b, "app_id"))) {
      throw new ApiError(404, 10002, "Unknown Application");
    }
    return { token: makeToken(b.app_id) };
  });
  post("/app/intents", (b) => {
    const a = world.apps.get(id(b, "app_id"));
    if (!a) {
      throw new ApiError(404, 10002, "Unknown Application");
    }
    world.apps.set(a.id, {
      ...a,
      privileged_intents: Number(b.privileged_intents) & ((1 << 1) | (1 << 8) | (1 << 15)),
    });
  });
  /** With an address, the bot gets its commands as web requests, as real Discord sends them. */
  post("/app/endpoint", async (b) => {
    const a = world.apps.get(id(b, "app_id"));
    if (!a) {
      throw new ApiError(404, 10002, "Unknown Application");
    }
    a.interactions_endpoint_url = await interactions.checkUrl(a, b.url || null);
    world.apps.set(a.id, a);
  });
  /** Where the app hears about events, and which ones. */
  post("/app/events", async (b) => {
    const a = world.apps.get(id(b, "app_id"));
    if (!a) {
      throw new ApiError(404, 10002, "Unknown Application");
    }
    if ((b.url ?? null) !== (a.event_webhooks_url ?? null)) {
      a.event_webhooks_url = await interactions.checkEventsUrl(a, b.url ?? null);
    }
    a.event_webhooks_types = Array.isArray(b.types) ? b.types.map(String) : [];
    a.event_webhooks_status = a.event_webhooks_url ? 2 : 1;
    world.apps.set(a.id, a);
  });
  post("/tag", (b) => world.setTag(id(b, "guild_id"), b.text || null));
  post("/wear-tag", (b) => wire.user(world.wearTag(id(b, "user_id"), b.guild_id ?? null)));
  /** Settings of the login: where the app may send people back to, and the page for linked roles. */
  post("/app/settings", (b) => {
    const a = world.apps.get(id(b, "app_id"));
    if (!a) {
      throw new ApiError(404, 10002, "Unknown Application");
    }
    if (Array.isArray(b.redirect_uris)) {
      a.redirect_uris = [
        ...new Set((b.redirect_uris as unknown[]).slice(0, 10).map(checkRedirect)),
      ];
    }
    if (b.role_connections_verification_url !== undefined) {
      a.role_connections_verification_url = b.role_connections_verification_url
        ? checkRedirect(b.role_connections_verification_url)
        : null;
    }
    if (b.description !== undefined) {
      a.description = str(b.description, "description", 0, 400);
    }
    if (Array.isArray(b.tags)) {
      a.about = {
        ...a.about,
        tags: [
          ...new Set(
            (b.tags as unknown[]).map((t) => str(t, "tags", 0, 20).trim()).filter(Boolean),
          ),
        ].slice(0, 5),
      };
    }
    if (b.install_params !== undefined) {
      const p = b.install_params as { scopes?: unknown; permissions?: unknown } | null;
      const scopes = Array.isArray(p?.scopes) ? p.scopes.map(String) : [];
      const odd = scopes.find((s) => !SCOPES.includes(s));
      if (odd !== undefined || (p && !/^\d{1,20}$/.test(String(p.permissions ?? "0")))) {
        throw new ApiError(
          400,
          50035,
          odd !== undefined ? `Unknown scope "${odd}".` : "Permissions must be a number.",
        );
      }
      a.about = {
        ...a.about,
        install_params: p && { scopes, permissions: String(p.permissions ?? "0") },
      };
    }
    if (b.public_client !== undefined) {
      a.public_client = b.public_client === true;
    }
    if (b.integration_types_config !== undefined) {
      a.about = { ...a.about, integration_types_config: installWays(b.integration_types_config) };
    }
    world.apps.set(a.id, a);
  });
  /** The person presses "Authorize", or "Cancel" with `deny`. With `check`, it only tells what the app wants. */
  post("/oauth2/authorize", (b) => authorize(world, b));
  post("/app/uninstall", (b) => installFor(world, id(b, "app_id"), id(b, "user_id"), false));
  post("/connections", (b) => setConnections(world, id(b, "user_id"), b.connections));
  post("/role/links", (b) => setRoleLinks(world, b));
  app.get("/shop/:app", (c) => {
    const mine = <T extends { app_id: string }>(t: Map<string, T>) =>
      [...t.values()].filter((x) => x.app_id === c.req.param("app"));
    return json({
      skus: mine(world.skus).map((s) => ({ ...skuJson(s), guild: s.guild })),
      entitlements: mine(world.entitlements).map(entitlement),
      subscriptions: mine(world.subscriptions).map(subscription),
    });
  });
  /** A person joins or leaves an activity in a channel. */
  post("/activity", (b) =>
    setActivity(world, id(b, "instance_id"), id(b, "user_id"), b.on !== false),
  );
  app.get("/activities", () => json([...world.activities.values()]));
  app.get("/lobbies", () =>
    json([...world.lobbies.values()].map((l) => ({ ...lobby(world, l), messages: l.messages }))),
  );
  post("/sku", (b) => skuJson(createSku(world, b)));
  post("/sku/delete", (b) => deleteSku(world, id(b, "sku_id")));
  post("/buy", (b) => buy(world, b));
  post("/subscription", (b) =>
    subscription(changeSubscription(world, id(b, "subscription_id"), b.action)),
  );
  post("/rate-limits", (b) => {
    limits.on = b.on === true;
  });
  post("/disconnect", (b) => ({
    dropped: gateway.disconnect(id(b, "app_id"), b.resumable !== false),
  }));
  /** What goes wrong now, on purpose. */
  app.get("/faults", () =>
    json({ faults: faults.list().map((f) => faults.show(f)), outages: gateway.outages() }),
  );
  post("/fault", (b) => faults.show(faults.add(b)));
  post("/fault/clear", (b) => {
    faults.clear(b.id == null ? undefined : String(b.id));
    if (b.id == null) {
      gateway.endOutages();
    }
  });
  post("/outage", (b) =>
    gateway.outage(
      world.guild(SYSTEM, id(b, "guild_id")).id,
      b.on !== false,
      outageSeconds(b.seconds),
    ),
  );
  post("/reset", () => {
    faults.clear();
    gateway.endOutages();
    world.reset();
  });
  return app;
}
