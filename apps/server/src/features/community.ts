// Smaller parts of a server: welcome screen, onboarding, widget, preview, safety actions, integrations, search and requests to join.
import { defaultAvatar } from "../files.ts";
import { newId, readTime } from "../ids.ts";
import { P } from "../permissions.ts";
import {
  type C,
  idOf,
  json,
  type Kit,
  limitOf,
  none,
  numberOf,
  object,
  type Router,
  yes,
} from "../rest.ts";
import {
  ApiError,
  type Guild,
  type ID,
  type JoinRequest,
  type Member,
  type Message,
} from "../types.ts";
import * as wire from "../wire.ts";
import {
  type Actor,
  invalidForm,
  missingPermissions,
  SYSTEM,
  str,
  unknown,
  type World,
} from "../world.ts";
import { createInvite } from "./invites.ts";

type Fields = Record<string, any>;
const extras = (g: Guild) => g.community ?? {};
/** Saves a part of the community settings and tells the bots. */
function save(w: World, g: Guild, part: Partial<NonNullable<Guild["community"]>>): void {
  const next = { ...g, community: { ...extras(g), ...part } };
  w.guilds.set(g.id, next);
  w.emit({ t: "GUILD_UPDATE", guild_id: g.id, d: wire.guild(w, next) });
}
const list = (v: unknown, field: string, most: number): any[] => {
  if (v == null) {
    return [];
  }
  if (!Array.isArray(v) || v.length > most) {
    throw invalidForm(field, "BASE_TYPE_MAX_LENGTH", `Must be ${most} or fewer in length.`);
  }
  return v;
};
const channelIn = (w: World, g: Guild, id: unknown, field: string): ID => {
  if (w.channels.get(String(id))?.guild_id !== g.id) {
    throw invalidForm(field, "CHANNEL_INVALID", "This channel is not in the server.");
  }
  return String(id);
};
const until = (v: unknown, field: string): string | null => {
  if (v == null) {
    return null;
  }
  const t = readTime(v);
  if (Number.isNaN(t) || t > Date.now() + 24 * 3600_000 + 60_000) {
    throw invalidForm(
      field,
      "DATE_TIME_TYPE_PARSE",
      "Could not parse, or more than 24 hours ahead.",
    );
  }
  return new Date(t).toISOString();
};
export const incidents = (g: Guild) => ({
  invites_disabled_until: extras(g).incidents?.invites_disabled_until ?? null,
  dms_disabled_until: extras(g).incidents?.dms_disabled_until ?? null,
});
/** True if nobody can join with an invite now. */
export const invitesPaused = (g: Guild) =>
  !!extras(g).features?.includes("INVITES_DISABLED") ||
  Date.parse(incidents(g).invites_disabled_until ?? "") > Date.now();

// ---- Onboarding ----
function onboardingFrom(w: World, g: Guild, b: Fields, actor: Actor = SYSTEM) {
  const old = extras(g).onboarding ?? {
    enabled: false,
    mode: 0,
    default_channel_ids: [],
    prompts: [],
  };
  const known = new Set(
    old.prompts.flatMap((p: any) => [p.id, ...p.options.map((o: any) => o.id)]),
  );
  const idFor = (id: unknown) => (id && known.has(String(id)) ? String(id) : newId());
  return {
    enabled: b.enabled ?? old.enabled,
    mode: b.mode ?? old.mode,
    default_channel_ids:
      b.default_channel_ids === undefined
        ? old.default_channel_ids
        : list(b.default_channel_ids, "default_channel_ids", 500).map((id) =>
            channelIn(w, g, id, "default_channel_ids"),
          ),
    prompts:
      b.prompts === undefined
        ? old.prompts
        : list(b.prompts, "prompts", 15).map((p, i) => ({
            id: idFor(p.id),
            title: str(p.title, `prompts.${i}.title`, 1, 100),
            single_select: p.single_select === true,
            required: p.required === true,
            in_onboarding: p.in_onboarding === true,
            type: p.type ?? 0,
            options: list(p.options, `prompts.${i}.options`, 50).map((o, j) => ({
              id: idFor(o.id),
              title: str(o.title, `prompts.${i}.options.${j}.title`, 1, 50),
              description: o.description ?? "",
              emoji: {
                id: o.emoji_id ?? o.emoji?.id ?? null,
                name: o.emoji_name ?? o.emoji?.name ?? null,
                animated: o.emoji_animated ?? o.emoji?.animated ?? false,
              },
              role_ids: list(o.role_ids, "role_ids", 50).map(
                (id) => w.giveable(actor, g.id, String(id)).id,
              ),
              channel_ids: list(o.channel_ids, "channel_ids", 50).map((id) =>
                channelIn(w, g, id, "channel_ids"),
              ),
            })),
          })),
  };
}
/** A new member answers the questions of the server and gets the roles of the answers. */
export function answerOnboarding(w: World, guildId: ID, userId: ID, optionIds: ID[]): void {
  const g = w.guild(SYSTEM, guildId);
  const o = extras(g).onboarding;
  if (!o?.enabled) {
    throw new ApiError(400, 350000, "Onboarding is not on in this server.");
  }
  const m = w.requireMember(guildId, userId);
  const roles = o.prompts
    .flatMap((p: any) => p.options)
    .filter((x: any) => optionIds.includes(x.id))
    .flatMap((x: any) => x.role_ids)
    .filter((id: ID) => w.roles.has(id));
  const next = { ...m, roles: [...new Set([...m.roles, ...roles])] as ID[], onboarded: true };
  w.members.set(`${guildId}:${userId}`, next);
  w.emitMember(next);
}

// ---- Requests to join ----
const request = (w: World, q: JoinRequest) => ({
  id: q.id,
  created_at: q.created_at,
  reviewed_at: q.reviewed_at,
  application_status: q.status,
  rejection_reason: q.reason,
  guild_id: q.guild_id,
  user_id: q.user_id,
  user: w.users.has(q.user_id) ? wire.user(w.users.get(q.user_id)!) : null,
  form_responses: Object.entries(q.answers).map(([label, response]) => ({
    field_type: "TEXT_INPUT",
    label,
    required: true,
    response,
  })),
  ...(q.actor_id ? { actioned_by_user: wire.user(w.users.get(q.actor_id)!) } : {}),
});
export function askToJoin(w: World, guildId: ID, userId: ID, answers: Record<string, string>) {
  w.guild(SYSTEM, guildId);
  if (w.member(guildId, userId)) {
    throw invalidForm("user_id", "ALREADY_MEMBER", "This user is already in the server.");
  }
  const q: JoinRequest = {
    id: newId(),
    guild_id: guildId,
    user_id: userId,
    created_at: new Date().toISOString(),
    reviewed_at: null,
    status: "SUBMITTED",
    reason: null,
    answers,
    actor_id: null,
  };
  w.requests.set(q.id, q);
  return request(w, q);
}

// ---- Bots as integrations ----
const integration = (w: World, id: ID) => {
  const { id: app, name, icon, description } = wire.application(w, w.apps.get(id)!);
  return {
    id,
    type: "discord",
    name,
    enabled: true,
    account: { id, name },
    application: {
      id: app,
      name,
      icon,
      description,
      summary: "",
      type: null,
      flags: 0,
      flags_new: "0",
      bot: wire.user(w.users.get(id)!),
    },
    scopes: ["bot", "applications.commands"],
  };
};
export function integrationChanged(
  w: World,
  guild_id: ID,
  app: ID,
  what: "CREATE" | "UPDATE" | "DELETE",
): void {
  if (!w.apps.has(app)) {
    return;
  }
  w.emit({
    t: `INTEGRATION_${what}`,
    guild_id,
    d:
      what === "DELETE"
        ? { id: app, guild_id, application_id: app }
        : { ...integration(w, app), guild_id },
  });
  w.emit({ t: "GUILD_INTEGRATIONS_UPDATE", guild_id, d: { guild_id } });
}

// ---- Message search ----
const HAS: Record<string, (m: any) => boolean> = {
  link: (m) => /https?:\/\//.test(m.content),
  embed: (m) => m.embeds.length > 0,
  file: (m) => m.attachments.length > 0,
  sticker: (m) => !!m.sticker_items?.length,
  poll: (m) => !!m.poll,
  snapshot: (m) => !!m.message_snapshots,
  image: (m) => m.attachments.some((a: any) => a.content_type?.startsWith("image/")),
  video: (m) => m.attachments.some((a: any) => a.content_type?.startsWith("video/")),
  sound: (m) => m.attachments.some((a: any) => a.content_type?.startsWith("audio/")),
};
function search(w: World, c: C, g: Guild, viewer: ID | null) {
  const many = (k: string) => (c.req.queries(k) ?? []).flatMap((x) => x.split(",")).filter(Boolean);
  const q = c.req.query();
  const terms = (q.content ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const min = idOf(c, "min_id");
  const max = idOf(c, "max_id");
  // "-bot" means "not from a bot".
  const fits = (wants: string[], is: (x: string) => boolean) => {
    const no = wants.filter((x) => x[0] === "-");
    const yes = wants.filter((x) => x[0] !== "-");
    return no.every((x) => !is(x.slice(1))) && (!yes.length || yes.some(is));
  };
  const kind = (m: Message) =>
    m.webhook_author ? "webhook" : w.users.get(m.author_id)?.bot ? "bot" : "user";
  const any = (k: string, values: (string | undefined | null)[]) => {
    const x = many(k);
    return !x.length || values.some((v) => v && x.includes(v));
  };
  const seen = new Map<ID, boolean>();
  const sees = (id: ID) => {
    if (!seen.has(id)) {
      const ch = w.channels.get(id);
      const perms = ch?.guild_id === g.id ? w.permissions(viewer, g.id, ch) : 0n;
      seen.set(
        id,
        !!(perms & P.VIEW_CHANNEL && perms & P.READ_MESSAGE_HISTORY) &&
          (!ch!.nsfw || yes(c, "include_nsfw")),
      );
    }
    return seen.get(id)!;
  };
  const found = [...w.messages.values()].filter((m) => {
    if (
      !sees(m.channel_id) ||
      m.ephemeral_to ||
      (min && BigInt(m.id) <= BigInt(min)) ||
      (max && BigInt(m.id) >= BigInt(max))
    ) {
      return false;
    }
    const text = m.content.toLowerCase();
    const reply_to = m.type === 6 ? null : m.reply_to;
    const reply = reply_to && w.messages.get(reply_to); // A note about a pin only points to its message.
    if (
      !terms.every((t) => text.includes(t)) ||
      !any("author_id", [m.author_id]) ||
      !fits(many("author_type"), (x) => x === kind(m)) ||
      !any("mentions", m.mention_ids) ||
      !any("mentions_role_id", m.mention_role_ids) ||
      !any("channel_id", [m.channel_id])
    ) {
      return false;
    }
    if (
      !any("replied_to_user_id", [reply ? reply.author_id : null]) ||
      !any("replied_to_message_id", [reply_to]) ||
      (q.mention_everyone !== undefined && m.mention_everyone !== yes(c, "mention_everyone")) ||
      (q.pinned !== undefined && !!m.pinned_at !== yes(c, "pinned"))
    ) {
      return false;
    }
    if (
      ![
        "has",
        "link_hostname",
        "embed_provider",
        "embed_type",
        "attachment_extension",
        "attachment_filename",
      ].some((k) => q[k] !== undefined)
    ) {
      return true;
    }
    const full = wire.message(w, m);
    return (
      fits(many("has"), (x) => HAS[x]?.(full) ?? false) &&
      any(
        "link_hostname",
        [...m.content.matchAll(/https?:\/\/([^/\s:]+)/g)].map((x) => x[1]),
      ) &&
      any(
        "embed_provider",
        full.embeds.map((e: any) => e.provider?.name),
      ) &&
      any(
        "embed_type",
        full.embeds.map((e: any) => e.type),
      ) &&
      any(
        "attachment_extension",
        full.attachments.map((a: any) => a.filename.split(".").pop()),
      ) &&
      any(
        "attachment_filename",
        full.attachments.map((a: any) => a.filename),
      )
    );
  });
  if (q.sort_order !== "asc") {
    found.reverse();
  }
  const at = numberOf(c, "offset", 0, 0, 9975);
  const page = found.slice(at, at + limitOf(c, 25, 25));
  const threads = [...new Set(page.map((m) => m.channel_id))]
    .map((id) => w.channels.get(id)!)
    .filter((x) => x.thread);
  return {
    doing_deep_historical_index: false,
    total_results: found.length,
    messages: page.map((m) => [{ ...wire.message(w, m, viewer), hit: true }]),
    ...(threads.length ? wire.threadList(w, threads, viewer) : {}),
  };
}

export function community(r: Router, { world: w, me, guildOf }: Kit): void {
  const welcome = (g: Guild) => {
    const s = extras(g).welcome_screen;
    return {
      description: s?.description ?? null,
      welcome_channels: (s?.welcome_channels ?? []).filter((x: any) =>
        w.channels.has(x.channel_id),
      ),
    };
  };
  r.get("/guilds/:guild/welcome-screen", (c) => {
    const g = guildOf(c);
    if (
      !extras(g).welcome_screen?.enabled &&
      !(extras(g).welcome_screen && w.permissions(me(c), g.id) & P.MANAGE_GUILD)
    ) {
      throw unknown("Guild Welcome Screen", 10069);
    }
    return json(welcome(g));
  });
  r.patch("/guilds/:guild/welcome-screen", (c) => {
    const g = guildOf(c, P.MANAGE_GUILD);
    const b = object(c.get("body"));
    const old = extras(g).welcome_screen ?? {
      enabled: false,
      description: null,
      welcome_channels: [],
    };
    save(w, g, {
      welcome_screen: {
        enabled: b.enabled ?? old.enabled,
        description:
          b.description === undefined
            ? old.description
            : b.description === null
              ? null
              : str(b.description, "description", 0, 140),
        welcome_channels:
          b.welcome_channels === undefined
            ? old.welcome_channels
            : list(b.welcome_channels, "welcome_channels", 5).map((x, i) => ({
                channel_id: channelIn(w, g, x.channel_id, "welcome_channels"),
                description: str(x.description, `welcome_channels.${i}.description`, 1, 50),
                emoji_id: x.emoji_id ?? null,
                emoji_name: x.emoji_name ?? null,
              })),
      },
    });
    return json(welcome(w.guilds.get(g.id)!));
  });

  const onboarding = (g: Guild) => ({ guild_id: g.id, ...onboardingFrom(w, g, {}) });
  r.get("/guilds/:guild/onboarding", (c) => json(onboarding(guildOf(c))));
  // ponytail: Discord wants 7 default channels before onboarding can be on. We do not, so that small test servers work.
  r.put("/guilds/:guild/onboarding", (c) => {
    const g = guildOf(c, P.MANAGE_GUILD | P.MANAGE_ROLES);
    if (object(c.get("body")).enabled && !extras(g).features?.includes("COMMUNITY")) {
      throw new ApiError(400, 350001, "Cannot update onboarding while below requirements");
    }
    const next = onboardingFrom(w, g, object(c.get("body")), me(c));
    const before: any[] = extras(g).onboarding?.prompts ?? [];
    save(w, g, { onboarding: next });
    for (const p of next.prompts) {
      const old = before.find((x) => x.id === p.id);
      if (JSON.stringify(old) !== JSON.stringify(p)) {
        w.writeAudit(g.id, me(c), old ? 164 : 163, p.id, {
          changes: [{ key: "title", ...(old ? { old_value: old.title } : {}), new_value: p.title }],
        });
      }
    }
    for (const p of before) {
      if (!next.prompts.some((x: any) => x.id === p.id)) {
        w.writeAudit(g.id, me(c), 165, p.id, { changes: [{ key: "title", old_value: p.title }] });
      }
    }
    w.writeAudit(g.id, me(c), extras(g).onboarding ? 167 : 166, null);
    return json(onboarding(w.guilds.get(g.id)!));
  });

  // ---- Widget: a small public card about the server, for websites ----
  const widget = (g: Guild) => ({
    enabled: extras(g).widget?.enabled ?? false,
    channel_id: extras(g).widget?.channel_id ?? null,
  });
  r.get("/guilds/:guild/widget", (c) => json(widget(guildOf(c, P.MANAGE_GUILD))));
  r.patch("/guilds/:guild/widget", (c) => {
    const g = guildOf(c, P.MANAGE_GUILD);
    const b = object(c.get("body"));
    const old = widget(g);
    save(w, g, {
      widget: {
        enabled: b.enabled ?? old.enabled,
        channel_id:
          b.channel_id === undefined
            ? old.channel_id
            : b.channel_id === null
              ? null
              : channelIn(w, g, b.channel_id, "channel_id"),
      },
    });
    return json(widget(w.guilds.get(g.id)!));
  });
  r.get("/guilds/:guild/widget.json", (c) => {
    const g = w.guild(SYSTEM, c.req.param("guild"));
    const s = widget(g);
    const everyone = (id: ID) =>
      w.rolePermissions(w.roles.get(g.id)!, w.channels.get(id)) & P.VIEW_CHANNEL;
    if (!s.enabled) {
      throw new ApiError(403, 50004, "Widget Disabled");
    }
    const online = w.membersOf(g.id).filter((m) => w.presence(m.user_id).status !== "offline");
    return json({
      id: g.id,
      name: g.name,
      instant_invite:
        s.channel_id && w.channels.has(s.channel_id)
          ? `${w.baseUrl}/invite/${createInvite(w, SYSTEM, s.channel_id, { max_age: 0 }).code}`
          : null,
      presence_count: online.length,
      channels: w
        .channelsOf(g.id)
        .filter((x) => x.type === 2 && everyone(x.id))
        .map((x) => ({ id: x.id, name: x.name, position: x.position })),
      members: online.slice(0, 100).map((m, i) => {
        const u = w.users.get(m.user_id)!;
        const v = w.voice.get(`${g.id}:${m.user_id}`);
        const game = w.presence(m.user_id).activities[0] as any;
        return {
          id: String(i),
          username: m.nick ?? u.global_name ?? u.username,
          discriminator: "0000",
          avatar: null,
          status: w.presence(m.user_id).status,
          avatar_url: u.avatar
            ? `${w.baseUrl}/cdn/avatars/${u.id}/${u.avatar}.png`
            : `${w.baseUrl}/cdn/embed/avatars/${Number(BigInt(u.id) >> 22n) % 6}.png`,
          ...(game?.name ? { activity: { name: String(game.name) } } : {}),
          ...(v?.channel_id
            ? {
                channel_id: v.channel_id,
                deaf: v.deaf,
                mute: v.mute,
                self_deaf: v.self_deaf,
                self_mute: v.self_mute,
                suppress: false,
              }
            : {}),
        };
      }),
    });
  });
  // ponytail: a plain picture. Discord draws the server name into it.
  r.get("/guilds/:guild/widget.png", (c) => {
    if (!widget(w.guild(SYSTEM, c.req.param("guild"))).enabled) {
      throw new ApiError(403, 50004, "Widget Disabled");
    }
    return defaultAvatar(0);
  });

  r.get("/guilds/:guild/preview", (c) => {
    const g = guildOf(c);
    const {
      id,
      name,
      icon,
      description,
      home_header,
      splash,
      discovery_splash,
      features,
      emojis,
      stickers,
    } = wire.guild(w, g);
    const all = w.membersOf(g.id);
    return json({
      id,
      name,
      icon,
      description,
      home_header,
      splash,
      discovery_splash,
      features,
      emojis,
      stickers,
      approximate_member_count: all.length,
      approximate_presence_count: all.filter((m) => w.presence(m.user_id).status !== "offline")
        .length,
    });
  });
  r.put("/guilds/:guild/incident-actions", (c) => {
    const g = guildOf(c, P.MANAGE_GUILD);
    const b = object(c.get("body"));
    const old = incidents(g);
    save(w, g, {
      incidents: {
        invites_disabled_until:
          b.invites_disabled_until === undefined
            ? old.invites_disabled_until
            : until(b.invites_disabled_until, "invites_disabled_until"),
        dms_disabled_until:
          b.dms_disabled_until === undefined
            ? old.dms_disabled_until
            : until(b.dms_disabled_until, "dms_disabled_until"),
      },
    });
    const now = incidents(w.guilds.get(g.id)!);
    const on = (x: typeof now) =>
      [x.invites_disabled_until, x.dms_disabled_until]
        .filter((v) => v && Date.parse(v) > Date.now())
        .sort()
        .at(-1) ?? null;
    const s = w.settings(g);
    const room = w.channels.get(s.safety_alerts_channel_id ?? s.public_updates_channel_id ?? "");
    // Type 36 says that a pause began, and until when. Type 37 says that it ended.
    if (room && on(now) !== on(old)) {
      w.post(room, me(c) ?? g.owner_id, { type: on(now) ? 36 : 37, content: on(now) ?? "" });
    }
    return json(now);
  });
  // Bots can only read this one. Our own page writes it.
  r.get("/guilds/:guild/new-member-welcome", (c) => {
    const g = guildOf(c);
    const h = extras(g).home;
    return h
      ? json({ guild_id: g.id, enabled: true, new_member_actions: [], resource_channels: [], ...h })
      : none();
  });

  r.get("/guilds/:guild/integrations", (c) => {
    const { id } = guildOf(c, P.MANAGE_GUILD);
    return json([...w.apps.keys()].filter((a) => w.member(id, a)).map((a) => integration(w, a)));
  });
  r.delete("/guilds/:guild/integrations/:integration", (c) => {
    const g = guildOf(c, P.MANAGE_GUILD);
    const id = c.req.param("integration");
    if (!w.apps.has(id) || !w.member(g.id, id)) {
      throw unknown("Integration", 10005);
    }
    w.leave(g.id, id);
    w.writeAudit(g.id, me(c), 82, id);
    return none();
  });
  r.get("/guilds/:guild/messages/search", (c) => json(search(w, c, guildOf(c), me(c))));

  r.get("/guilds/:guild/requests", (c) => {
    const g = guildOf(c, P.KICK_MEMBERS);
    const status = c.req.query("status");
    const before = idOf(c, "before");
    const after = idOf(c, "after");
    const all = [...w.requests.values()]
      .filter(
        (q) =>
          q.guild_id === g.id &&
          (!status || q.status === status) &&
          (!before || BigInt(q.id) < BigInt(before)) &&
          (!after || BigInt(q.id) > BigInt(after)),
      )
      .reverse();
    return json({
      total: all.length,
      guild_join_requests: all.slice(0, limitOf(c, 100, 100)).map((q) => request(w, q)),
    });
  });
  // Discord's app uses the next calls for the server rules. They are not in the public API.
  const rules = (g: Guild) => ({
    version: g.id,
    enabled: false,
    description: null,
    form_fields: [],
    ...extras(g).rules,
  });
  r.get("/guilds/:guild/member-verification", (c) => json(rules(guildOf(c))));
  r.patch("/guilds/:guild/member-verification", (c) => {
    const g = guildOf(c, P.MANAGE_GUILD);
    const b = object(c.get("body"));
    const old = rules(g);
    const next = {
      enabled: b.enabled ?? old.enabled,
      description:
        b.description === undefined
          ? old.description
          : b.description && str(b.description, "description", 0, 300),
      form_fields:
        b.form_fields === undefined
          ? old.form_fields
          : list(b.form_fields, "form_fields", 5).map((f, i) => ({
              field_type: "TERMS",
              label: str(f.label, `form_fields.${i}.label`, 1, 300),
              required: true,
              values: list(f.values, `form_fields.${i}.values`, 16).map((x) =>
                str(x, `form_fields.${i}.values`, 1, 300),
              ),
            })),
    };
    save(w, g, { rules: next });
    if (!next.enabled) {
      for (const m of w.membersOf(g.id)) {
        if (m.pending) {
          agree(m);
        }
      }
    }
    return json(rules(w.guilds.get(g.id)!));
  });
  const agree = (m: Member) => {
    w.members.set(`${m.guild_id}:${m.user_id}`, { ...m, pending: false });
    w.emitMember(w.member(m.guild_id, m.user_id)!);
  };
  r.put("/guilds/:guild/requests/@me", (c) => {
    const m = w.requireMember(guildOf(c).id, me(c) ?? "");
    if (!m.pending) {
      throw new ApiError(410, 150009, "This user is already a member.");
    }
    agree(m);
    return json({ guild_id: m.guild_id, user_id: m.user_id, application_status: "APPROVED" }, 201);
  });
  r.patch("/guilds/:guild/requests/:request", (c) => {
    const g = guildOf(c, P.KICK_MEMBERS);
    const q = w.requests.get(c.req.param("request"));
    const b = object(c.get("body"));
    if (q?.guild_id !== g.id) {
      throw unknown("Guild Join Request", 10011);
    }
    if (b.action !== "APPROVED" && b.action !== "REJECTED") {
      throw invalidForm(
        "action",
        "BASE_TYPE_CHOICES",
        "Value must be one of ('APPROVED', 'REJECTED').",
      );
    }
    if (q.status !== "SUBMITTED") {
      throw missingPermissions();
    }
    const done = {
      ...q,
      status: b.action,
      reason:
        b.action === "REJECTED" && b.rejection_reason
          ? str(b.rejection_reason, "rejection_reason", 0, 160)
          : null,
      reviewed_at: new Date().toISOString(),
      actor_id: me(c),
    } as JoinRequest;
    if (done.status === "APPROVED") {
      w.join(g.id, q.user_id);
    }
    w.requests.set(q.id, done);
    return json(request(w, done));
  });
}
