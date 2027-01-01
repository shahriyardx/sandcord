import { type ReactNode, useSyncExternalStore } from "react";
import { toast as note } from "sonner";
import type { Run } from "./command.tsx";

export interface User {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
  bot: boolean;
  dms_open?: boolean;
  connections?: { type: string; name: string }[];
  primary_guild?: { identity_guild_id: string; tag: string; badge: string } | null;
  accent_color?: number | null;
  banner?: string | null /** A picture for one server only. */;
  face?: string;
}
export interface Member {
  user: User /** How many boosts this person gives. */;
  boosts?: number;
  nick: string | null;
  roles: string[];
  joined_at: string;
  communication_disabled_until: string | null;
  status: string;
  activities: { name: string; type: number; state?: string }[];
  mute: boolean;
  deaf: boolean;
  pending: boolean;
  premium_since: string | null;
  avatar: string | null;
  banner: string | null;
}
export interface Role {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: string;
  position: number;
  managed: boolean;
  colors?: { primary_color: number; secondary_color: number | null; tertiary_color: number | null };
  icon?: string | null;
  unicode_emoji?: string | null;
  links?: { app_id: string; rules: { key: string; value: number }[] };
}
export interface Overwrite {
  id: string;
  type: 0 | 1;
  allow: string;
  deny: string;
}
export interface Emoji {
  id: string;
  name: string;
  animated: boolean;
}
export interface Sticker {
  id: string;
  name: string;
  format_type: number;
  description?: string | null;
  tags: string;
  guild_id?: string;
}
export interface Tag {
  id: string;
  name: string;
  moderated: boolean;
  emoji_id: string | null;
  emoji_name: string | null;
}
export interface Channel {
  id: string;
  type: number;
  guild_id?: string;
  name: string;
  topic?: string | null;
  position: number;
  parent_id: string | null;
  permissions: string;
  permission_overwrites: Overwrite[];
  nsfw?: boolean;
  rate_limit_per_user?: number;
  user_limit?: number;
  bitrate?: number;
  rtc_region?: string | null;
  video_quality_mode?: number /** The picture of a group chat. */;
  icon?: string | null;
  recipients?: User[];
  last_message_id?: string | null;
  status?: string | null;
  flags?: number;
  // Threads and forum posts
  owner_id?: string;
  thread_metadata?: {
    archived: boolean;
    locked: boolean;
    archive_timestamp: string;
    auto_archive_duration: number;
    invitable?: boolean;
  };
  member?: object;
  message_count?: number;
  member_count?: number;
  applied_tags?: string[];
  // Forums
  available_tags?: Tag[];
  default_sort_order?: number | null;
  default_auto_archive_duration?: number;
  default_thread_rate_limit_per_user?: number;
}
export interface Voice {
  user_id: string;
  channel_id: string;
  self_mute: boolean;
  self_deaf: boolean;
  mute: boolean;
  deaf: boolean;
  self_video: boolean;
  self_stream: boolean;
  suppress: boolean;
  request_to_speak: string | null;
}
export interface Sound {
  sound_id: string;
  name: string;
  volume: number;
  emoji_id: string | null;
  emoji_name: string | null;
  guild_id?: string;
}
export interface Guild {
  id: string;
  name: string;
  icon: string | null;
  owner_id: string;
  permissions: string;
  description: string | null;
  system_channel_id: string | null;
  system_channel_flags: number;
  verification_level: number;
  afk_channel_id: string | null;
  roles: Role[];
  channels: Channel[];
  threads: Channel[];
  members: Member[];
  voice_states: Voice[];
  emojis: Emoji[];
  stickers: Sticker[];
  features: string[];
  stage_instances: { channel_id: string; topic: string }[];
  soundboard_sounds: Sound[];
  rules_channel_id: string | null;
  public_updates_channel_id: string | null;
  explicit_content_filter: number;
  vanity_url_code: string | null;
  default_message_notifications: number;
  afk_timeout: number;
  preferred_locale: string;
  premium_progress_bar_enabled: boolean;
  premium_tier: number;
  premium_subscription_count: number;
  mfa_level: number;
  nsfw_level: number;
  /** The short tag of the server. */ tag?: string | null;
  banner: string | null;
  splash: string | null;
  safety_alerts_channel_id: string | null;
  incidents_data: {
    invites_disabled_until: string | null;
    dms_disabled_until: string | null;
  } | null;
}
export interface View {
  me: User;
  presence: { status: string; activities: any[] };
  guilds: Guild[];
  dms: Channel[];
}
export interface Message {
  id: string;
  channel_id: string;
  author: User;
  content: string;
  timestamp: string;
  edited_timestamp: string | null;
  type: number;
  pinned: boolean;
  flags: number;
  tts: boolean;
  mention_everyone: boolean;
  mentions: User[];
  mention_roles: string[];
  attachments: any[];
  embeds: any[];
  components: any[];
  reactions: {
    emoji: { id: string | null; name: string; animated?: boolean };
    count: number;
    me: boolean;
  }[];
  referenced_message?: Message | null;
  message_reference?: { type?: number; message_id?: string; channel_id: string; guild_id?: string };
  [more: string]: any;
}
export interface Server {
  users: User[];
  bots: {
    id: string;
    online: boolean;
    privileged_intents: number;
    commands: {
      id: string;
      guild_id: string | null;
      name: string;
      type: number;
      description: string;
    }[];
    public_key: string;
    interactions_endpoint_url: string | null;
    event_webhooks_url: string | null;
    event_webhooks_types: string[];
    redirect_uris: string[];
    description: string;
    tags: string[] /** "0" is a server, "1" is a person. */;
    ways: string[];
    user_installs: string[];
    public_client: boolean;
    install_params: { scopes: string[]; permissions: string } | null;
    role_connections_verification_url: string | null;
    role_metadata: { type: number; key: string; name: string; description: string }[];
  }[];
  rate_limits: boolean;
  guilds: Omit<
    Guild,
    "stage_instances" | "soundboard_sounds" | "voice_states" | "permissions" | "threads"
  >[];
}

export interface Command {
  id: string;
  application_id: string;
  name: string;
  type: number;
  description: string;
  options?: any[];
  bot: User;
  default_member_permissions: string | null;
  guild_id?: string;
}
export interface State {
  server: Server | null;
  view: View | null;
  me: string | null;
  guildId: string;
  channelId: string | null;
  messages: Message[];
  hasMore: boolean;
  commands: Command[];
  typing: Record<string, number>;
  unread: Record<string, number>;
  reply: Message | null;
  editing: string | null;
  power: boolean;
  connected: boolean;
  showMembers: boolean;
  /** The people that make sound now. */ speaking: Record<
    string,
    true
  > /** What we send to the voice channel. */;
  talking: "microphone" | "tone" | null;
  /** Muted channels, categories and servers, as "person:id". The value is when it ends, or 0. Only this page knows them: a bot does not see it on real Discord either. */ muted: Record<
    string,
    number
  >;
  hideMuted: boolean;
  /** What a person wants to hear about in a server, as "person:server". */ notify: Record<
    string,
    Notice
  >;
  /** When slow mode lets a person write again, as "person:channel". */ slow: Record<
    string,
    number
  >;
  /** Slash commands that wait for the bot, or that failed. */ runs: Run[];
  /** The voice channel that is open in the middle. */ room: string | null;
  menu: {
    x: number;
    y: number;
    items: MenuItem[];
  } | null /** `question` is a small window above `modal`. */;
  modal: React.ReactNode;
  question: React.ReactNode;
}
export type MenuItem =
  | "-"
  | {
      label: string;
      danger?: boolean;
      checked?: boolean;
      color?: number;
      onClick?: () => unknown;
      children?: MenuItem[];
      hint?: string /** A second line, in small letters. */;
      about?: string /** Gray, and it does nothing. */;
      off?: boolean;
      icon?: ReactNode /** Some emoji in one line, above the rest. */;
      quick?: { label: string; onClick: () => unknown }[];
    };

const saved = (key: string) => {
  try {
    return localStorage.getItem(`sandcord.${key}`);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(`sandcord.${key}`, value);
  } catch {
    /* private window */
  }
};
/** The address holds what is open, as on Discord: /channels/server/channel. */
const [, atGuild, atChannel] =
  /^\/channels\/(@me|\d+)(?:\/(\d+))?/.exec(globalThis.location?.pathname ?? "") ?? [];
let state: State = {
  server: null,
  view: null,
  me: saved("me"),
  guildId: atGuild ? atGuild.replace("@me", "home") : (saved("guild") ?? ""),
  channelId: atChannel ?? saved("channel"),
  messages: [],
  hasMore: false,
  commands: [],
  typing: {},
  unread: {},
  slow: {},
  runs: [],
  notify: JSON.parse(saved("notify") ?? "{}"),
  reply: null,
  editing: null,
  power: false,
  connected: false,
  showMembers: !(globalThis.innerWidth <= 1000),
  speaking: {},
  talking: null,
  muted: Object.fromEntries(
    (saved("muted") ?? "")
      .split(" ")
      .filter(Boolean)
      .map((k) => {
        const [id, end] = k.split("=");
        return [id!, Number(end) || 0];
      }),
  ),
  hideMuted: saved("hideMuted") === "true",
  room: null,
  menu: null,
  modal: null,
  question: null,
};
const listeners = new Set<() => void>();
export const get = () => state;
export function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const [key, field] of [
    ["me", "me"],
    ["guild", "guildId"],
    ["channel", "channelId"],
  ] as const) {
    if (field in patch) {
      keep(key, String(state[field] ?? ""));
    }
  }
  if ("muted" in patch) {
    keep(
      "muted",
      Object.entries(state.muted)
        .map((x) => x.join("="))
        .join(" "),
    );
  }
  if ("notify" in patch) {
    keep("notify", JSON.stringify(state.notify));
  }
  if ("hideMuted" in patch) {
    keep("hideMuted", String(state.hideMuted));
  }
  for (const fn of listeners) {
    fn();
  }
}
export const useStore = () =>
  useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, get);

/** A short note at the bottom of the page. */
export function toast(text: string, bad = false): void {
  if (bad) {
    note.error(text, { duration: 6000 });
  } else {
    note.success(text, { duration: 3000 });
  }
}

// ---- Useful lookups ----
export const guildOf = (s: State): Guild | undefined =>
  s.view?.guilds.find((g) => g.id === s.guildId);
export const channelOf = (s: State): Channel | undefined => {
  const g = guildOf(s);
  const find = (list?: Channel[]) => list?.find((c) => c.id === s.channelId);
  return s.guildId === "home" ? find(s.view?.dms) : (find(g?.channels) ?? find(g?.threads));
};
/** The name of a private chat: the other person, or the name of the group. */
export const chatName = (c: Channel): string =>
  c.name || (c.recipients ?? []).map((u) => nameOf(u)).join(", ") || "Empty group";
export const nameOf = (u: User, g?: Guild) =>
  g?.members.find((m) => m.user.id === u.id)?.nick || u.global_name || u.username;
export const topRole = (
  m: Member | undefined,
  g: Guild,
  test: (r: Role) => boolean,
): Role | undefined =>
  g.roles
    .filter((r) => m?.roles.includes(r.id) && test(r))
    .sort((a, b) => b.position - a.position)[0];
export const colorOf = (userId: string, g?: Guild): string | undefined => {
  const color =
    g &&
    topRole(
      g.members.find((m) => m.user.id === userId),
      g,
      (r) => r.color !== 0,
    )?.color;
  return color ? hex(color) : undefined;
};
export const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
export const can = (permissions: string | undefined, bit: bigint) =>
  state.power || (BigInt(permissions ?? 0) & bit) === bit;
const quiet = (s: State, id: string | null | undefined) => {
  const end = id ? s.muted[`${s.me}:${id}`] : undefined;
  return end !== undefined && (!end || end > Date.now());
};
/** Muted by itself, or with its category or server. */
export const isMuted = (
  s: State,
  c: Pick<Channel, "id" | "parent_id"> & { guild_id?: string | null },
): boolean => quiet(s, c.id) || quiet(s, c.parent_id) || quiet(s, c.guild_id);
/** `minutes` is how long: 0 is "until I turn it back on". Null turns the mute off. */
export function mute(id: string, minutes: number | null): void {
  const { [`${state.me}:${id}`]: _, ...rest } = state.muted;
  const { [id]: __, ...unread } = state.unread;
  set({
    muted:
      minutes === null
        ? rest
        : { ...rest, [`${state.me}:${id}`]: minutes && Date.now() + minutes * 60_000 },
    ...(minutes === null ? {} : { unread }),
  });
}
/** The "Mute" line of a menu, with Discord's times. */
export function muteItem(id: string, what: string): MenuItem {
  if (quiet(state, id)) {
    return { label: `Unmute ${what}`, onClick: () => mute(id, null) };
  }
  return {
    label: `Mute ${what}`,
    children: (
      [
        ["For 15 Minutes", 15],
        ["For 1 Hour", 60],
        ["For 3 Hours", 180],
        ["For 8 Hours", 480],
        ["For 24 Hours", 1440],
        ["Until I Turn It Back On", 0],
      ] as const
    ).map(([label, n]) => ({ label, onClick: () => mute(id, n) })),
  };
}
export interface Notice {
  level: string;
  everyone: boolean;
  roles: boolean;
}
export const NOTIFY: [string, string][] = [
  ["all", "All Messages"],
  ["mentions", "Only @mentions"],
  ["none", "Nothing"],
];
export const notifyOf = (
  s: State,
  g: Pick<Guild, "id" | "default_message_notifications">,
): Notice =>
  s.notify[`${s.me}:${g.id}`] ?? {
    level: g.default_message_notifications ? "mentions" : "all",
    everyone: false,
    roles: false,
  };
/** "Mark As Read" for some channels. It is gray when there is nothing new. */
export const readItem = (ids: string[]): MenuItem => ({
  label: "Mark As Read",
  off: !ids.some((id) => id in state.unread),
  onClick: () =>
    set({
      unread: Object.fromEntries(Object.entries(state.unread).filter(([id]) => !ids.includes(id))),
    }),
});
const byId = new WeakMap<User[], Map<string, User>>();
/** A message holds a copy of its people from the time it was loaded. This gives the message with their names and pictures of now. */
export function fresh(m: Message, users: User[] | undefined): Message {
  if (!users) {
    return m;
  }
  let all = byId.get(users);
  if (!all) {
    byId.set(users, (all = new Map(users.map((u) => [u.id, u]))));
  }
  const now = <T extends User>(u: T): T => {
    const x = all.get(u.id);
    return x
      ? {
          ...u,
          username: x.username,
          global_name: x.global_name,
          avatar: x.avatar,
          primary_guild: x.primary_guild,
        }
      : u;
  };
  return {
    ...m,
    author: m.webhook_id ? m.author : now(m.author),
    mentions: m.mentions.map(now),
    ...(m.referenced_message ? { referenced_message: fresh(m.referenced_message, users) } : {}),
    ...(m.interaction_metadata
      ? {
          interaction_metadata: {
            ...m.interaction_metadata,
            user: now(m.interaction_metadata.user),
          },
        }
      : {}),
  };
}
export const isThread = (c: Channel) => c.type >= 10 && c.type <= 12;
export const isForum = (c: Channel) => c.type === 15 || c.type === 16;
export const isText = (c: Channel) =>
  c.type === 0 || c.type === 5 || c.type === 1 || c.type === 3 || isThread(c);
