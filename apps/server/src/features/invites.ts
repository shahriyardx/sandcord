// Invites and server templates.
import { randomBytes } from "node:crypto";
import { isId, newId } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, json, type Kit, list, none, object, type Router, yes } from "../rest.ts";
import {
  ApiError,
  type Channel,
  type Guild,
  type ID,
  type Invite,
  isManaged,
  type Role,
  type Template,
  type Upload,
} from "../types.ts";
import * as wire from "../wire.ts";
import {
  type Actor,
  int,
  invalidForm,
  missingAccess,
  missingPermissions,
  SYSTEM,
  str,
  unknown,
  type World,
} from "../world.ts";
import { invitesPaused } from "./community.ts";
import { scheduledEvent } from "./scheduled.ts";

type Fields = Record<string, any>;
const LETTERS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const code = (n: number) => [...randomBytes(n)].map((b) => LETTERS[b % LETTERS.length]).join("");
const ends = (i: Invite) =>
  i.max_age ? new Date(Date.parse(i.created_at) + i.max_age * 1000).toISOString() : null;

export function createInvite(w: World, actor: Actor, channelId: ID, b: Fields): Invite {
  const c = w.guildChannel(actor, channelId, P.CREATE_INSTANT_INVITE);
  const g = w.guilds.get(c.guild_id)!;
  if (c.type === 4 || c.thread) {
    throw new ApiError(400, 50024, "Cannot execute action on this channel type");
  }
  const max_age = b.max_age == null ? 86400 : int(b.max_age, "max_age", 0, 5184000);
  const max_uses = b.max_uses == null ? 0 : int(b.max_uses, "max_uses", 0, 100);
  const temporary = b.temporary === true;
  const inviter_id = actor ?? g.owner_id;
  const target_type = b.target_type ?? null;
  const role_ids: ID[] = [];
  if (Array.isArray(b.role_ids)) {
    for (const id of b.role_ids) {
      if (!(w.permissions(actor, g.id) & P.MANAGE_ROLES)) {
        throw missingPermissions();
      }
      role_ids.push(w.giveable(actor, g.id, String(id)).id);
    }
  }
  if (![null, 1, 2].includes(target_type)) {
    throw invalidForm("target_type", "BASE_TYPE_CHOICES", "Value must be one of (1, 2).");
  }
  if (target_type === 1 && !w.voice.has(`${g.id}:${b.target_user_id}`)) {
    throw invalidForm(
      "target_user_id",
      "GUILD_INVITE_INVALID_STREAMER",
      "The specified user is currently not streaming in this channel",
    );
  }
  if (target_type === 2 && !w.apps.has(String(b.target_application_id))) {
    throw invalidForm(
      "target_application_id",
      "GUILD_INVITE_INVALID_APPLICATION",
      "The specified application is not embedded",
    );
  }
  const old = [...w.invites.values()].find(
    (i) =>
      i.channel_id === channelId &&
      i.inviter_id === inviter_id &&
      i.max_age === max_age &&
      i.max_uses === max_uses &&
      i.temporary === temporary &&
      !i.target_type &&
      !i.target_ids &&
      !i.role_ids.length,
  );
  if (old && b.unique !== true && !target_type && !role_ids.length) {
    return old;
  }
  const i: Invite = {
    code: code(8),
    guild_id: g.id,
    channel_id: channelId,
    inviter_id,
    max_age,
    max_uses,
    temporary,
    uses: 0,
    created_at: new Date().toISOString(),
    role_ids,
    ...(target_type
      ? {
          target_type,
          ...(target_type === 1
            ? { target_user_id: String(b.target_user_id) }
            : { target_app_id: String(b.target_application_id) }),
        }
      : {}),
  };
  w.invites.set(i.code, i);
  w.emit({
    t: "INVITE_CREATE",
    guild_id: g.id,
    channel_id: channelId,
    d: {
      channel_id: channelId,
      code: i.code,
      created_at: i.created_at,
      guild_id: g.id,
      inviter: wire.user(w.users.get(inviter_id)!),
      max_age,
      max_uses,
      temporary,
      uses: 0,
      expires_at: ends(i),
      ...targets(w, i),
      ...(role_ids.length ? { role_ids } : {}),
    },
  });
  w.writeAudit(g.id, actor, 40, null, {
    changes: Object.entries({
      code: i.code,
      channel_id: channelId,
      inviter_id,
      uses: 0,
      max_uses,
      max_age,
      temporary,
      flags: 0,
    }).map(([key, new_value]) => ({ key, new_value })),
  });
  return i;
}
const targets = (w: World, i: Invite) => ({
  ...(i.target_type ? { target_type: i.target_type } : {}),
  ...(i.target_user_id ? { target_user: wire.user(w.users.get(i.target_user_id)!) } : {}),
  ...(i.target_app_id
    ? { target_application: wire.application(w, w.apps.get(i.target_app_id)!) }
    : {}),
});

export function invite(w: World, i: Invite, more: { counts?: boolean; meta?: boolean } = {}) {
  const g = w.guilds.get(i.guild_id)!;
  const c = w.channels.get(i.channel_id)!;
  const all = wire.guild(w, g);
  const people = w.membersOf(g.id);
  return {
    type: 0,
    code: i.code,
    guild_id: g.id,
    expires_at: ends(i),
    flags: 0,
    channel: { id: c.id, name: c.name, type: c.type },
    guild: {
      id: g.id,
      name: g.name,
      splash: all.splash,
      banner: all.banner,
      description: all.description,
      icon: all.icon,
      features: all.features,
      verification_level: all.verification_level,
      vanity_url_code: all.vanity_url_code,
      nsfw_level: all.nsfw_level,
      nsfw: false,
      premium_subscription_count: 0,
    },
    ...(w.users.has(i.inviter_id) ? { inviter: wire.user(w.users.get(i.inviter_id)!) } : {}),
    ...targets(w, i),
    ...(i.role_ids.length
      ? {
          roles: i.role_ids.flatMap((id) => {
            const x = w.roles.get(id);
            return x
              ? [
                  {
                    id,
                    name: x.name,
                    position: x.position,
                    color: x.color,
                    colors: { primary_color: x.color, secondary_color: null, tertiary_color: null },
                    icon: null,
                    unicode_emoji: null,
                  },
                ]
              : [];
          }),
        }
      : {}),
    ...(more.counts
      ? {
          approximate_member_count: people.length,
          approximate_presence_count: people.filter(
            (m) => w.presence(m.user_id).status !== "offline",
          ).length,
        }
      : {}),
    ...(more.meta
      ? {
          uses: i.uses,
          max_uses: i.max_uses,
          max_age: i.max_age,
          temporary: i.temporary,
          created_at: i.created_at,
        }
      : {}),
  };
}

/** Finds an invite, or the short address of a server. */
export function findInvite(w: World, text: string): Invite {
  const i = w.invites.get(text);
  if (i) {
    return i;
  }
  const g = [...w.guilds.values()].find((g) => g.vanity?.code === text);
  if (!g) {
    throw unknown("Invite", 10006);
  }
  return {
    code: text,
    guild_id: g.id,
    channel_id: w.channelsOf(g.id).find((c) => c.type === 0)?.id ?? w.channelsOf(g.id)[0]!.id,
    inviter_id: "",
    max_age: 0,
    max_uses: 0,
    temporary: false,
    uses: g.vanity!.uses,
    created_at: new Date(0).toISOString(),
    role_ids: [],
  };
}
/** An invite for chosen people does not exist for all others. */
function openTo(w: World, i: Invite, who: Actor): boolean {
  return (
    !i.target_ids ||
    who === SYSTEM ||
    i.target_ids.includes(who) ||
    i.inviter_id === who ||
    !!(w.permissions(who, i.guild_id) & P.MANAGE_GUILD)
  );
}
/** Reads a CSV file: "user_id", then one id on each line. */
function readTargets(file: Upload | undefined): ID[] {
  if (!file) {
    throw invalidForm("target_users_file", "BASE_TYPE_REQUIRED", "This field is required");
  }
  const lines = new TextDecoder()
    .decode(file.bytes)
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((x) => x.trim().replace(/^"(.*)"$/, "$1"));
  const wrong: string[] = [];
  if (lines[0]?.toLowerCase() !== "user_id") {
    wrong.push('Line 1: the header must be "user_id"');
  }
  const ids = lines.slice(1).flatMap((x, n) => {
    if (x && !isId(x as unknown)) {
      wrong.push(`Line ${n + 2}: invalid user ID "${x.slice(0, 30)}"`);
    }
    return x ? [x] : [];
  });
  if (wrong.length) {
    throw new ApiError(400, 50035, "Invalid Form Body", undefined, {
      target_users_file: wrong.slice(0, 50),
    });
  }
  return [...new Set(ids)];
}
const idList = (v: unknown, field: string): ID[] => {
  const all = list(v).map(String);
  const odd = all.find((x) => !isId(x as unknown));
  if (!all.length || all.length > 1000) {
    throw invalidForm(field, "BASE_TYPE_BAD_LENGTH", "Must be between 1 and 1000 in length.");
  }
  if (odd) {
    throw invalidForm(field, "NUMBER_TYPE_COERCE", `Value "${odd.slice(0, 30)}" is not snowflake.`);
  }
  return [...new Set(all)];
};
/** A person joins with an invite. The use counts, and the last use ends the invite. */
export function useInvite(w: World, text: string, userId: ID) {
  const i = findInvite(w, text);
  if (i.target_ids && !i.target_ids.includes(userId)) {
    throw unknown("Invite", 10006);
  }
  if (invitesPaused(w.guilds.get(i.guild_id)!)) {
    throw new ApiError(403, 0, "Invites are currently paused for this server");
  }
  const m = w.atomic(() => {
    const m = w.join(i.guild_id, userId);
    for (const id of i.role_ids) {
      if (w.roles.has(id)) {
        w.setMemberRole(SYSTEM, i.guild_id, userId, id, true);
      }
    }
    const g = w.guilds.get(i.guild_id)!;
    if (g.vanity?.code === text) {
      w.guilds.set(g.id, { ...g, vanity: { code: text, uses: g.vanity.uses + 1 } });
    } else {
      w.invites.set(i.code, { ...i, uses: i.uses + 1 });
    }
    return m;
  });
  if (i.max_uses && i.uses + 1 >= i.max_uses) {
    dropInvite(w, i);
  }
  return w.member(m.guild_id, m.user_id)!;
}
function dropInvite(w: World, i: Invite) {
  w.invites.delete(i.code);
  w.emit({
    t: "INVITE_DELETE",
    guild_id: i.guild_id,
    channel_id: i.channel_id,
    d: { code: i.code, guild_id: i.guild_id, channel_id: i.channel_id },
  });
}
export function endInvites(w: World, now: number): void {
  for (const i of [...w.invites.values()]) {
    if (i.max_age && Date.parse(ends(i)!) <= now) {
      dropInvite(w, i);
    }
  }
}
export function setVanity(w: World, guildId: ID, text: unknown): void {
  const g = w.guild(SYSTEM, guildId);
  const name = text ? String(text) : null;
  if (name && !/^[a-z0-9-]{2,25}$/i.test(name)) {
    throw invalidForm("code", "STRING_TYPE_REGEX", "Use 2 to 25 letters, numbers or dashes.");
  }
  if (
    name &&
    (w.invites.has(name) ||
      [...w.guilds.values()].some((x) => x.id !== guildId && x.vanity?.code === name))
  ) {
    throw new ApiError(400, 50020, "Invite code is either invalid or taken");
  }
  w.guilds.set(g.id, { ...g, vanity: name ? { code: name, uses: 0 } : undefined });
  w.emit({ t: "GUILD_UPDATE", guild_id: g.id, d: wire.guild(w, w.guilds.get(g.id)!) });
}

// ---- Templates ----
/** The server with small numbers in place of ids, as Discord does it. */
function snapshot(w: World, g: Guild) {
  const s = w.settings(g);
  const roles = w
    .rolesOf(g.id)
    .filter((r) => !isManaged(r))
    .sort((a, b) => (a.id === g.id ? -1 : b.id === g.id ? 1 : a.position - b.position));
  const roleNo = new Map(roles.map((r, i) => [r.id, i]));
  const channels = w
    .channelsOf(g.id)
    .sort((a, b) => Number(b.type === 4) - Number(a.type === 4) || a.position - b.position);
  const no = new Map(channels.map((c, i) => [c.id, i + 1]));
  const ref = (id: ID | null) => (id && no.has(id) ? String(no.get(id)) : null);
  return {
    name: g.name,
    description: s.description,
    region: "deprecated",
    verification_level: s.verification_level,
    default_message_notifications: s.default_message_notifications,
    explicit_content_filter: s.explicit_content_filter,
    preferred_locale: s.preferred_locale,
    afk_channel_id: ref(s.afk_channel_id),
    afk_timeout: s.afk_timeout,
    system_channel_id: ref(g.system_channel_id),
    system_channel_flags: s.system_channel_flags,
    icon_hash: g.icon ?? null,
    roles: roles.map((r, id) => ({
      id,
      name: r.name,
      permissions: r.permissions,
      color: r.color,
      colors: { primary_color: r.color, secondary_color: null, tertiary_color: null },
      hoist: r.hoist,
      mentionable: r.mentionable,
      icon: null,
      unicode_emoji: null,
    })),
    channels: channels.map((c) => ({
      id: no.get(c.id)!,
      type: c.type,
      name: c.name,
      position: c.position,
      topic: c.topic,
      bitrate: c.bitrate ?? 64000,
      user_limit: c.user_limit ?? 0,
      nsfw: !!c.nsfw,
      rate_limit_per_user: c.rate_limit_per_user ?? 0,
      parent_id: ref(c.parent_id),
      default_auto_archive_duration: c.default_auto_archive_duration ?? null,
      permission_overwrites: c.overwrites
        .filter((o) => o.type === 0 && roleNo.has(o.id))
        .map((o) => ({ ...o, id: String(roleNo.get(o.id)) })),
      available_tags: c.available_tags?.map((t) => ({ ...t })) ?? null,
      template: "",
      default_reaction_emoji: c.default_reaction_emoji ?? null,
      default_thread_rate_limit_per_user: c.default_thread_rate_limit_per_user ?? null,
      default_sort_order: c.default_sort_order ?? null,
      default_forum_layout: c.default_forum_layout ?? null,
      default_tag_setting: c.default_tag_setting ?? null,
      theme_color: null,
    })),
  };
}
const template = (w: World, t: Template) => {
  const g = w.guilds.get(t.guild_id);
  return {
    code: t.code,
    name: t.name,
    description: t.description,
    usage_count: t.usage_count,
    creator_id: t.creator_id,
    creator: w.users.has(t.creator_id) ? wire.user(w.users.get(t.creator_id)!) : null,
    created_at: t.created_at,
    updated_at: t.updated_at,
    source_guild_id: t.guild_id,
    serialized_source_guild: t.data,
    is_dirty: g && JSON.stringify(snapshot(w, g)) !== JSON.stringify(t.data) ? true : null,
  };
};
const findTemplate = (w: World, id: string): Template => {
  const t = w.templates.get(id);
  if (!t) {
    throw unknown("server template", 10057);
  }
  return t;
};

/** Makes a new server from a template. */
export function guildFromTemplate(w: World, id: string, name: string, ownerId: ID): Guild {
  const t = findTemplate(w, id);
  const d = t.data as ReturnType<typeof snapshot>;
  return w.atomic(() => {
    const g = w.createGuild(name, ownerId);
    const roles = new Map<string, ID>();
    const channels = new Map<string, ID>();
    for (const c of w.channelsOf(g.id)) {
      w.channels.delete(c.id);
    }
    for (const r of d.roles) {
      const old = w.roles.get(g.id)!;
      const own: Role =
        r.id === 0
          ? { ...old, permissions: r.permissions }
          : {
              id: newId(),
              guild_id: g.id,
              name: r.name,
              color: r.color,
              hoist: r.hoist,
              mentionable: r.mentionable,
              permissions: r.permissions,
              position: r.id,
              bot_id: null,
            };
      w.roles.set(own.id, own);
      roles.set(String(r.id), own.id);
    }
    for (const c of d.channels) {
      channels.set(String(c.id), newId());
    }
    const ref = (x: string | null) => (x && channels.get(x)) || null;
    for (const c of d.channels) {
      const made: Channel = {
        ...(Object.fromEntries(
          Object.entries(c).filter(([k, v]) => v !== null && k.startsWith("default_")),
        ) as Partial<Channel>),
        id: channels.get(String(c.id))!,
        guild_id: g.id,
        type: c.type,
        name: c.name,
        topic: c.topic,
        position: c.position,
        parent_id: ref(c.parent_id),
        last_message_id: null,
        overwrites: c.permission_overwrites.map((o) => ({ ...o, id: roles.get(o.id)! })),
        nsfw: c.nsfw,
        rate_limit_per_user: c.rate_limit_per_user,
        ...(c.type === 2 || c.type === 13 ? { bitrate: c.bitrate, user_limit: c.user_limit } : {}),
        ...(c.available_tags
          ? { available_tags: c.available_tags.map((x) => ({ ...x, id: newId() })) }
          : {}),
      };
      w.channels.set(made.id, made);
    }
    const done: Guild = {
      ...w.guilds.get(g.id)!,
      system_channel_id: ref(d.system_channel_id),
      settings: {
        description: d.description,
        verification_level: d.verification_level,
        default_message_notifications: d.default_message_notifications,
        explicit_content_filter: d.explicit_content_filter,
        preferred_locale: d.preferred_locale,
        afk_channel_id: ref(d.afk_channel_id),
        afk_timeout: d.afk_timeout,
        system_channel_flags: d.system_channel_flags,
      },
    };
    w.guilds.set(g.id, done);
    w.templates.set(t.code, { ...t, usage_count: t.usage_count + 1 });
    return done;
  });
}

export function invites(r: Router, { world: w, me, guildOf }: Kit): void {
  r.get("/guilds/:guild/invites", (c) => {
    const { id } = guildOf(c, P.MANAGE_GUILD);
    return json(
      [...w.invites.values()]
        .filter((i) => i.guild_id === id)
        .map((i) => invite(w, i, { meta: true })),
    );
  });
  r.get("/channels/:channel/invites", (c) => {
    const { id } = w.guildChannel(me(c), c.req.param("channel"), P.MANAGE_CHANNELS);
    return json(
      [...w.invites.values()]
        .filter((i) => i.channel_id === id)
        .map((i) => invite(w, i, { meta: true })),
    );
  });
  r.post("/channels/:channel/invites", (c) => {
    const file = c.get("uploads").find((x) => x.field === "target_users_file");
    const named = object(c.get("body")).target_user_ids;
    if (file && named != null) {
      throw invalidForm(
        "target_user_ids",
        "INVITE_TARGET_USERS_EXCLUSIVE",
        "Send target_user_ids or target_users_file, not both.",
      );
    }
    const target_ids = file
      ? readTargets(file)
      : named != null
        ? idList(named, "target_user_ids")
        : undefined;
    const i = createInvite(w, me(c), c.req.param("channel"), {
      ...object(c.get("body")),
      ...(target_ids ? { unique: true } : {}),
    });
    if (target_ids) {
      w.invites.set(i.code, { ...i, target_ids, targets_at: new Date().toISOString() });
    }
    return json(invite(w, i, { meta: true }));
  });
  r.get("/invites/:code", (c) => {
    const i = findInvite(w, c.req.param("code"));
    if (!openTo(w, i, me(c))) {
      throw unknown("Invite", 10006);
    }
    const e = w.events.get(c.req.query("guild_scheduled_event_id") ?? "");
    return json({
      ...invite(w, i, { counts: yes(c, "with_counts") }),
      ...(e?.guild_id === i.guild_id ? { guild_scheduled_event: scheduledEvent(w, e) } : {}),
    });
  });
  const chosen = "/invites/:code/target-users";
  const mine = (c: C, perms: bigint) => {
    const i = w.invites.get(c.req.param("code")!);
    if (!i) {
      throw unknown("Invite", 10006);
    }
    if (i.inviter_id !== me(c) && !(w.permissions(me(c), i.guild_id) & perms)) {
      throw missingPermissions();
    }
    return i;
  };
  const choose = (c: C, change: (old: ID[]) => ID[]) => {
    const i = mine(c, P.MANAGE_GUILD);
    w.invites.set(i.code, {
      ...i,
      target_ids: [...new Set(change(i.target_ids ?? []))],
      targets_at: new Date().toISOString(),
    });
    return none();
  };
  const ids = (c: C) => idList(object(c.get("body")).user_ids, "user_ids");
  r.get(chosen, (c) => {
    if (!mine(c, P.MANAGE_GUILD | P.VIEW_AUDIT_LOG).target_ids) {
      throw unknown("Invite Target Users", 10129);
    }
    return new Response(
      ["user_id", ...(mine(c, P.MANAGE_GUILD | P.VIEW_AUDIT_LOG).target_ids ?? []), ""].join("\n"),
      { headers: { "content-type": "text/csv" } },
    );
  });
  r.put(chosen, (c) => {
    mine(c, P.MANAGE_GUILD);
    const all = readTargets(c.get("uploads").find((x) => x.field === "target_users_file"));
    return choose(c, () => all);
  });
  r.get(`${chosen}/job-status`, (c) => {
    const { target_ids, targets_at = null } = mine(c, P.MANAGE_GUILD | P.VIEW_AUDIT_LOG);
    const n = target_ids?.length ?? 0;
    if (!target_ids) {
      throw unknown("Invite Target Users Job", 10124);
    }
    return json({
      status: 2,
      total_users: n,
      processed_users: n,
      created_at: targets_at,
      completed_at: targets_at,
      error_message: null,
    });
  });
  r.post(`${chosen}/bulk-add`, (c) => {
    const add = ids(c);
    return choose(c, (old) => [...old, ...add]);
  });
  r.post(`${chosen}/bulk-delete`, (c) => {
    const gone = ids(c);
    return choose(c, (old) => old.filter((x) => !gone.includes(x)));
  });
  r.put(`${chosen}/:user`, (c) => {
    const u = c.req.param("user");
    if (!isId(u)) {
      throw invalidForm("user_id", "NUMBER_TYPE_COERCE", "Value is not snowflake.");
    }
    return choose(c, (old) => [...old, u]);
  });
  r.delete(`${chosen}/:user`, (c) =>
    choose(c, (old) => old.filter((x) => x !== c.req.param("user"))),
  );
  r.delete("/invites/:code", (c) => {
    const i = w.invites.get(c.req.param("code"));
    if (!i) {
      throw unknown("Invite", 10006);
    }
    if (!(w.permissions(me(c), i.guild_id) & P.MANAGE_GUILD)) {
      w.channel(me(c), i.channel_id, P.MANAGE_CHANNELS);
    }
    const shown = invite(w, i);
    dropInvite(w, i);
    w.writeAudit(i.guild_id, me(c), 42, null, {
      changes: Object.entries({
        code: i.code,
        channel_id: i.channel_id,
        inviter_id: i.inviter_id,
        uses: i.uses,
        max_uses: i.max_uses,
        max_age: i.max_age,
        temporary: i.temporary,
      }).map(([key, old_value]) => ({ key, old_value })),
    });
    return json(shown);
  });
  // Our own page shows an empty field.
  r.get("/guilds/:guild/vanity-url", (c) => {
    const { vanity } = guildOf(c, P.MANAGE_GUILD);
    if (!vanity && !c.env.as) {
      throw missingAccess();
    }
    return json(vanity ?? { code: null, uses: 0 });
  });

  r.get("/guilds/templates/:code", (c) => json(template(w, findTemplate(w, c.req.param("code")))));
  const base = "/guilds/:guild/templates";
  const own = (guild: ID, id: string) => {
    const t = findTemplate(w, id);
    if (t.guild_id !== guild) {
      throw unknown("server template", 10057);
    }
    return t;
  };
  const words = (b: Fields) => ({
    ...(b.name !== undefined ? { name: str(b.name, "name", 1, 100) } : {}),
    ...(b.description !== undefined
      ? { description: b.description ? str(b.description, "description", 0, 120) : null }
      : {}),
  });
  const save = (t: Template) => {
    w.templates.set(t.code, t);
    return json(template(w, t));
  };
  r.get(base, (c) => {
    const { id } = guildOf(c, P.MANAGE_GUILD);
    return json(
      [...w.templates.values()].filter((t) => t.guild_id === id).map((t) => template(w, t)),
    );
  });
  r.post(base, (c) => {
    const g = guildOf(c, P.MANAGE_GUILD);
    const now = new Date().toISOString();
    const b = object(c.get("body"));
    if ([...w.templates.values()].some((t) => t.guild_id === g.id)) {
      throw new ApiError(400, 30031, "Guild already has a template");
    }
    return save({
      code: code(12),
      guild_id: g.id,
      name: "",
      description: null,
      ...words({ ...b, name: b.name ?? "" }),
      usage_count: 0,
      creator_id: me(c) ?? g.owner_id,
      created_at: now,
      updated_at: now,
      data: snapshot(w, g),
    });
  });
  r.put(`${base}/:code`, (c) => {
    const g = guildOf(c, P.MANAGE_GUILD);
    return save({
      ...own(g.id, c.req.param("code")),
      data: snapshot(w, g),
      updated_at: new Date().toISOString(),
    });
  });
  r.patch(`${base}/:code`, (c) =>
    save({
      ...own(guildOf(c, P.MANAGE_GUILD).id, c.req.param("code")),
      ...words(object(c.get("body"))),
      updated_at: new Date().toISOString(),
    }),
  );
  r.delete(`${base}/:code`, (c) => {
    const t = own(guildOf(c, P.MANAGE_GUILD).id, c.req.param("code"));
    w.templates.delete(t.code);
    return json(template(w, t));
  });
}
