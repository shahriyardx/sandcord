// Makes a copy of a real server. The ids stay the same, so a bot that has ids in its settings works in the copy.
import { isId } from "../ids.ts";
import { newFace, newIcon, newStatus } from "../looks.ts";
import {
  ApiError,
  type App,
  type Channel,
  type Guild,
  type GuildSettings,
  type ID,
  type Member,
  type Overwrite,
  type Role,
} from "../types.ts";
import { DEFAULT_SETTINGS } from "../wire.ts";
import { SYSTEM, type World } from "../world.ts";

type Any = Record<string, any>;
const bad = (what: string) => new ApiError(400, 50035, `sandcord: ${what}`);
const id = (v: unknown, what: string): ID => {
  if (!isId(v)) {
    throw bad(`${what} has no good id.`);
  }
  return v;
};
const list = (v: unknown, what: string): Any[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "object" || !x)) {
    throw bad(`${what} must be a list.`);
  }
  return v;
};
const text = (v: unknown, or = "") => (typeof v === "string" ? v : or);
const bits = (v: unknown) => (/^\d{1,20}$/.test(String(v)) ? String(v) : "0");
/** Our own form of a time. Discord writes 2026-01-01T10:00:00.123000+00:00. */
const time = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
/** Text, voice, category, announcement, stage, forum and media. */
const KINDS = [0, 2, 4, 5, 13, 15, 16];
const FIELDS = [
  "nsfw",
  "rate_limit_per_user",
  "bitrate",
  "user_limit",
  "flags",
  "rtc_region",
  "video_quality_mode",
  "default_auto_archive_duration",
  "default_thread_rate_limit_per_user",
  "default_sort_order",
  "default_forum_layout",
  "default_tag_setting",
] as const;

/** `b` has the answers of Discord: the server, its channels and its members. Pictures, messages, threads and own emojis do not come along. */
export function cloneGuild(w: World, b: Any): Guild {
  // Read all of it before the first change, so that a mistake cannot remove the old copy.
  const g: Any = b.guild ?? {};
  const guild_id = id(g.id, "The server");
  const owner_id = id(g.owner_id, "The owner");
  const name = text(g.name, "Server");
  const roles = list(g.roles, "roles").map(
    (r): Role => ({
      id: id(r.id, "A role"),
      guild_id,
      name: text(r.name),
      color: Number(r.colors?.primary_color ?? r.color) || 0,
      secondary_color: r.colors?.secondary_color ?? null,
      tertiary_color: r.colors?.tertiary_color ?? null,
      hoist: !!r.hoist,
      mentionable: !!r.mentionable,
      permissions: bits(r.permissions),
      position: Number(r.position) || 0,
      bot_id: isId(r.tags?.bot_id) ? r.tags.bot_id : null,
      ...(r.tags?.premium_subscriber === null ? { booster: true } : {}),
      ...(r.unicode_emoji ? { unicode_emoji: text(r.unicode_emoji) } : {}),
    }),
  );
  const known = new Set(roles.map((r) => r.id));
  const emoji = (e: Any | null | undefined) =>
    e?.emoji_name && !e.emoji_id ? { emoji_id: null, emoji_name: text(e.emoji_name) } : null;
  const channels = list(b.channels, "channels")
    .filter((c) => KINDS.includes(c.type))
    .map(
      (c): Channel => ({
        ...(Object.fromEntries(
          FIELDS.filter((k) => c[k] != null).map((k) => [k, c[k]]),
        ) as Partial<Channel>),
        id: id(c.id, "A channel"),
        guild_id,
        type: c.type,
        name: text(c.name),
        topic: c.topic ?? null,
        position: Number(c.position) || 0,
        parent_id: c.parent_id ?? null,
        last_message_id: null,
        overwrites: list(c.permission_overwrites ?? [], "permission_overwrites").map(
          (o): Overwrite => ({
            id: id(o.id, "A permission"),
            type: Number(o.type) === 1 ? 1 : 0,
            allow: bits(o.allow),
            deny: bits(o.deny),
          }),
        ),
        ...(c.available_tags
          ? {
              available_tags: list(c.available_tags, "available_tags").map((t) => ({
                id: id(t.id, "A tag"),
                name: text(t.name),
                moderated: !!t.moderated,
                ...(emoji(t) ?? { emoji_id: null, emoji_name: null }),
              })),
              default_reaction_emoji: emoji(c.default_reaction_emoji),
            }
          : {}),
      }),
    );
  const place = (v: unknown) => channels.find((c) => c.id === v)?.id ?? null;
  for (const c of channels) {
    c.parent_id = place(c.parent_id);
  }
  const people = list(b.members, "members").map((m) => ({
    user: {
      id: id(m.user?.id, "A member"),
      username: text(m.user.username, "someone"),
      global_name: m.user.global_name ?? null,
      bot: !!m.user.bot,
    },
    member: {
      guild_id,
      user_id: m.user.id,
      nick: m.nick ?? null,
      roles: Array.isArray(m.roles) ? m.roles.filter((r: ID) => known.has(r)) : [],
      joined_at: time(m.joined_at) ?? new Date().toISOString(),
      timeout_until: time(m.communication_disabled_until),
      premium_since: time(m.premium_since),
      ...(m.premium_since ? { boosts: 1 } : {}),
      ...(m.mute ? { mute: true } : {}),
      ...(m.deaf ? { deaf: true } : {}),
      ...(m.pending ? { pending: true } : {}),
      ...(m.flags & 2 ? { onboarded: true } : {}),
    } as Member,
  }));
  if (!known.has(guild_id)) {
    throw bad("The role @everyone is not in the list.");
  }
  if (!people.some((p) => p.user.id === owner_id)) {
    throw bad("The owner is not in the list of members.");
  }
  // Discord does not say who gives two boosts, only how many there are. The first one gets the rest, so that the level is right.
  const booster = people.find((p) => p.member.boosts);
  const more =
    (Number(g.premium_subscription_count) || 0) - people.filter((p) => p.member.boosts).length;
  if (booster && more > 0) {
    booster.member.boosts = 1 + more;
  }

  const old = w.guilds.has(guild_id);
  if (old && b.replace !== true) {
    throw bad("This server is already here.");
  }
  const settings = Object.fromEntries(
    Object.keys(DEFAULT_SETTINGS)
      .filter((k) => g[k] != null)
      .map((k) => [k, k.endsWith("channel_id") ? place(g[k]) : g[k]]),
  ) as Partial<GuildSettings>;
  const features = Array.isArray(g.features)
    ? g.features.filter((f: unknown) =>
        ["COMMUNITY", "DISCOVERABLE", "INVITES_DISABLED"].includes(f as string),
      )
    : [];
  const made: Guild = {
    id: guild_id,
    name,
    owner_id,
    system_channel_id: place(g.system_channel_id),
    icon: newIcon(),
    settings,
    community: { features },
  };
  w.atomic(() => {
    if (old) {
      w.deleteGuild(SYSTEM, guild_id);
    }
    w.guilds.set(guild_id, made);
    for (const r of roles) {
      w.roles.set(r.id, r);
    }
    for (const c of channels) {
      w.channels.set(c.id, c);
    }
    for (const { user, member } of people) {
      const now = w.users.get(user.id);
      w.users.set(
        user.id,
        now
          ? { ...now, username: user.username, global_name: user.global_name }
          : { ...user, avatar: newFace(), ...(user.bot ? {} : { status: newStatus() }) },
      );
      if (user.bot && !w.apps.has(user.id)) {
        w.apps.set(user.id, {
          id: user.id,
          privileged_intents: (1 << 1) | (1 << 8) | (1 << 15),
          commands: [],
        } satisfies App);
      }
      w.members.set(`${guild_id}:${user.id}`, member);
    }
  });
  for (const { user } of people) {
    if (user.bot) {
      w.emit({ t: "GUILD_CREATE", guild_id, only_app: user.id, d: { id: guild_id } });
    }
  }
  return made;
}
