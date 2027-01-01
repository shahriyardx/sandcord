import type { Database } from "bun:sqlite";
import { generateKeyPairSync } from "node:crypto";
import { getMimeType } from "hono/utils/mime";
import { checkComponents, V2 } from "./components.ts";
import {
  badLength,
  checkEmbeds,
  flag,
  int,
  invalidForm,
  oneOf,
  required,
  str,
  tooLong,
} from "./embeds.ts";
import { moderate, moderateName } from "./features/automod.ts";
import { integrationChanged } from "./features/community.ts";
import { findEmoji } from "./features/expressions.ts";
import { editGroup, leaveGroup } from "./features/groups.ts";
import { endInvites } from "./features/invites.ts";
import { endLobbies } from "./features/lobbies.ts";
import { syncLinks } from "./features/oauth.ts";
import { endPolls, newPoll } from "./features/polls.ts";
import { endEventsOf, runEvents, scheduledEvent } from "./features/scheduled.ts";
import { runSubscriptions } from "./features/shop.ts";
import { endStage, endStages } from "./features/stage.ts";
import {
  archiveOld,
  deleteThread,
  editThread,
  isHidden,
  noteThreadPost,
  removeMember,
  THREADS,
  threadsOfChannel,
} from "./features/threads.ts";
import { syncCopies, webhook } from "./features/webhooks.ts";
import { Files, imageSize } from "./files.ts";
import { isId, newId, readTime } from "./ids.ts";
import { newFace, newIcon, newLook, newStatus } from "./looks.ts";
import {
  ALL,
  computePermissions,
  DEFAULT_EVERYONE,
  DM_PERMISSIONS,
  isAbove,
  P,
} from "./permissions.ts";
import { Table, undoable } from "./store.ts";
import {
  type Activity,
  ApiError,
  type App,
  type Attachment,
  type AuditEntry,
  type AutomodRule,
  type Ban,
  type Channel,
  type Emoji,
  type Entitlement,
  type Guild,
  type GuildSettings,
  type ID,
  type Invite,
  isManaged,
  type JoinRequest,
  type LinkData,
  type Lobby,
  type Login,
  type Member,
  type Message,
  type Overwrite,
  type Presence,
  type Role,
  type ScheduledEvent,
  type Sku,
  type SoundboardSound,
  type Stage,
  type Sticker,
  type Subscription,
  type Template,
  type ThreadMember,
  type Upload,
  type User,
  type VoiceState,
  type Webhook,
  type WorldEvent,
} from "./types.ts";
import * as wire from "./wire.ts";

export { badLength, flag, int, invalidForm, oneOf, required, str, tooLong } from "./embeds.ts";

/** Who does an action. SYSTEM skips the permission checks; the admin page uses it. */
export const SYSTEM = null;
export type Actor = ID | null;

export interface NewMessage {
  content?: unknown;
  embeds?: unknown;
  components?: unknown;
  flags?: unknown;
  tts?: unknown;
  nonce?: unknown;
  attachments?: unknown;
  poll?: any;
  sticker_ids?: unknown;
  message_reference?: {
    type?: unknown;
    channel_id?: unknown;
    message_id?: unknown;
    fail_if_not_exists?: unknown;
  } | null;
  allowed_mentions?: {
    parse?: string[];
    users?: string[];
    roles?: string[];
    replied_user?: boolean;
  } | null;
}
type Fields = Record<string, any>;

export const unknown = (what: string, code: number) => new ApiError(404, code, `Unknown ${what}`);
export const missingAccess = () => new ApiError(403, 50001, "Missing Access");
export const missingPermissions = () => new ApiError(403, 50013, "Missing Permissions");
const TWO_WEEKS = 14 * 86400_000;
const TEXT_TYPES = [0, 5];
const FORUMS = [15, 16];
const CHANNEL_TYPES = [0, 2, 4, 5, 13, 15, 16];
/** Features that a server can turn on and off by itself. */
const SPOILER = 1 << 21;
/** Audit entries of these types that come soon after each other become one, with a higher count. */
const MERGED = [16, 26, 27, 33, 72, 73];
const MERGE_MS = 5 * 60_000;
const MAY_SWITCH = [
  "COMMUNITY",
  "DISCOVERABLE",
  "INVITES_DISABLED",
  "RAID_ALERTS_DISABLED",
  "PRUNE_REQUIRES_ADMIN",
];
/** The bits of `flags` that a new message can ask for. */
export const MAY_SET = 4 | 4096 | 8192 | V2;

export const bits = (v: unknown, path: string): bigint => {
  if ((typeof v !== "string" && typeof v !== "number") || !/^\d{1,20}$/.test(String(v))) {
    throw invalidForm(path, "NUMBER_TYPE_COERCE", `Value "${v}" is not int.`);
  }
  return BigInt(v);
};
/** Lists what is different between two records, for the audit log. */
export const diff = (before: object, after: object, keys: string[]) =>
  keys.flatMap((key) => {
    const a = (before as Fields)[key];
    const b = (after as Fields)[key];
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
      ? []
      : [{ key, ...(a != null ? { old_value: a } : {}), ...(b != null ? { new_value: b } : {}) }];
  });

/** The Discord sandbox: all data and all rules. It knows nothing about HTTP or WebSockets. */
export class World {
  users: Table<User>;
  apps: Table<App>;
  guilds: Table<Guild>;
  roles: Table<Role>;
  channels: Table<Channel>;
  members: Table<Member>;
  bans: Table<Ban>;
  messages: Table<Message>;
  audit: Table<AuditEntry>;
  files: Files;
  threadMembers: Table<ThreadMember>;
  emojis: Table<Emoji>;
  stickers: Table<Sticker>;
  webhooks: Table<Webhook>;
  invites: Table<Invite>;
  templates: Table<Template>;
  events: Table<ScheduledEvent>;
  rules: Table<AutomodRule>;
  requests: Table<JoinRequest>;
  sounds: Table<SoundboardSound>;
  skus: Table<Sku>;
  entitlements: Table<Entitlement>;
  subscriptions: Table<Subscription>;
  logins: Table<Login>;
  links: Table<LinkData>;
  lobbies: Table<Lobby>;
  activities = new Map<string, Activity>();
  /** Voice and presence are live state. They start empty after a restart, as on Discord. */
  voice = new Map<string, VoiceState>();
  /** Since when an open event has nobody in its channel. */
  quietEvents = new Map<ID, number>();
  /** Open stages, by channel. */
  stages = new Map<ID, Stage>();
  /** When the first person joined, in seconds, by channel. */
  voiceStart = new Map<ID, number>();
  presences = new Map<ID, Presence>();
  /** The address in links to files. The server sets it. */
  baseUrl = "";
  /** The password as a part of an address, or nothing. The server sets it. */
  secretPath = "";
  /** The audit log reason of the action that runs now. */
  reason: string | null = null;
  /** Makes the last part of a file link, so that nobody can guess a link. The server sets it. */
  sign: (path: string) => string = () => "";
  #listeners = new Set<(e: WorldEvent) => void>();
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
    this.users = new Table(db, "user");
    this.apps = new Table(db, "app");
    this.guilds = new Table(db, "guild");
    this.roles = new Table(db, "role");
    this.channels = new Table(db, "channel");
    this.members = new Table(db, "member");
    this.bans = new Table(db, "ban");
    this.messages = new Table(db, "message");
    this.audit = new Table(db, "audit");
    this.files = new Files(db);
    this.threadMembers = new Table(db, "thread_member");
    this.emojis = new Table(db, "emoji");
    this.stickers = new Table(db, "sticker");
    this.webhooks = new Table(db, "webhook");
    this.invites = new Table(db, "invite");
    this.templates = new Table(db, "template");
    this.events = new Table(db, "scheduled_event");
    this.rules = new Table(db, "automod_rule");
    this.requests = new Table(db, "join_request");
    this.sounds = new Table(db, "sound");
    this.skus = new Table(db, "sku");
    this.entitlements = new Table(db, "entitlement");
    this.subscriptions = new Table(db, "subscription");
    this.logins = new Table(db, "login");
    this.links = new Table(db, "role_link");
    this.lobbies = new Table(db, "lobby");
    if (this.users.size === 0) {
      this.seed();
    }
  }

  onEvent(fn: (e: WorldEvent) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }
  /** Saves everything that `fn` changes in one step, so that a crash cannot leave half of it. */
  atomic<T>(fn: () => T): T {
    return undoable(this.#db.transaction(fn));
  }
  /** Tells the web address of an app. The part that sends web requests sets it. */
  tellApp: (appId: ID, type: string, data: unknown) => void = () => {};
  emit(e: WorldEvent): void {
    for (const fn of this.#listeners) {
      fn(e);
    }
  }

  // ---- Reading ----
  member(guildId: ID, userId: ID) {
    return this.members.get(`${guildId}:${userId}`);
  }
  membersOf(guildId: ID) {
    return [...this.members.values()].filter((m) => m.guild_id === guildId);
  }
  rolesOf(guildId: ID) {
    return [...this.roles.values()].filter((r) => r.guild_id === guildId);
  }
  channelsOf(guildId: ID) {
    return [...this.channels.values()].filter((c) => c.guild_id === guildId && !c.thread);
  }
  threadsOf(guildId: ID) {
    return [...this.channels.values()].filter((c) => c.guild_id === guildId && c.thread);
  }
  guildsOf(userId: ID) {
    return [...this.guilds.values()].filter((g) => this.member(g.id, userId));
  }
  dmsOf(userId: ID) {
    return [...this.channels.values()].filter((c) => c.recipient_ids?.includes(userId));
  }
  settings(g: Guild): GuildSettings {
    return { ...wire.DEFAULT_SETTINGS, ...g.settings };
  }

  /** `implicit`: a person who cannot see the channel can do nothing in it. */
  permissions(actor: Actor, guildId: ID | null, channel?: Channel, implicit = true): bigint {
    if (actor === SYSTEM) {
      return ALL;
    }
    if (guildId === null) {
      return channel?.recipient_ids?.includes(actor) ? DM_PERMISSIONS : 0n;
    }
    const m = this.member(guildId, actor);
    if (!m) {
      return 0n;
    }
    const all = (c?: Channel) =>
      computePermissions(this.guilds.get(guildId)!, this.rolesOf(guildId), m, c, implicit);
    if (!channel?.thread) {
      return all(channel);
    }
    // A thread has the permissions of its channel, but one switch of its own for writing.
    const perms = all(this.channels.get(channel.parent_id!));
    if (isHidden(this, channel, actor, perms)) {
      return 0n;
    }
    return perms & P.SEND_MESSAGES_IN_THREADS ? perms | P.SEND_MESSAGES : perms & ~P.SEND_MESSAGES;
  }

  /** What a member with only this role can do. */
  rolePermissions(r: Role, channel?: Channel, implicit = true): bigint {
    const nobody: Member = {
      guild_id: r.guild_id,
      user_id: "0",
      nick: null,
      roles: [r.id],
      joined_at: "",
      timeout_until: null,
    };
    return computePermissions(
      this.guilds.get(r.guild_id)!,
      this.rolesOf(r.guild_id),
      nobody,
      channel,
      implicit,
    );
  }

  /** Finds a server that the actor is in, and checks a permission. */
  guild(actor: Actor, id: ID, perm = 0n): Guild {
    const g = this.guilds.get(id);
    if (!g) {
      throw unknown("Guild", 10004);
    }
    if (actor !== SYSTEM && !this.member(id, actor)) {
      throw missingAccess();
    }
    if ((this.permissions(actor, id) & perm) !== perm) {
      throw missingPermissions();
    }
    return g;
  }
  channel(actor: Actor, id: ID, perm = 0n): Channel {
    const c = this.channels.get(id);
    if (!c) {
      throw unknown("Channel", 10003);
    }
    const perms = this.permissions(actor, c.guild_id, c);
    if (!(perms & P.VIEW_CHANNEL)) {
      throw missingAccess();
    }
    if ((perms & perm) !== perm) {
      throw c.guild_id
        ? missingPermissions()
        : new ApiError(403, 50003, "Cannot execute action on a DM channel");
    }
    return c;
  }
  guildChannel(actor: Actor, id: ID, perm = 0n) {
    const c = this.channel(actor, id, perm);
    if (!c.guild_id) {
      throw new ApiError(400, 50024, "Cannot execute action on this channel type");
    }
    return c as Channel & { guild_id: ID };
  }
  requireUser(id: ID): User {
    const u = this.users.get(id);
    if (!u) {
      throw unknown("User", 10013);
    }
    return u;
  }
  requireMember(guildId: ID, userId: ID): Member {
    const m = this.member(guildId, userId);
    if (!m) {
      throw this.users.has(userId) ? unknown("Member", 10007) : unknown("User", 10013);
    }
    return m;
  }
  role(guildId: ID, id: ID): Role {
    const r = this.roles.get(id);
    if (!r || r.guild_id !== guildId) {
      throw unknown("Role", 10011);
    }
    return r;
  }
  /** Private messages are found only for the person who can see them. */
  message(channelId: ID, id: ID, viewer: Actor = SYSTEM): Message {
    const m = this.messages.get(id);
    if (m?.channel_id !== channelId || (m.ephemeral_to && m.ephemeral_to !== viewer)) {
      throw unknown("Message", 10008);
    }
    return m;
  }

  // ---- Role order rules ----
  topRole(m: Member): Role {
    return this.rolesOf(m.guild_id)
      .filter((r) => r.id === m.guild_id || m.roles.includes(r.id))
      .reduce((a, b) => (isAbove(b, a) ? b : a));
  }
  requireAboveRole(actor: Actor, role: Role) {
    if (actor === SYSTEM || this.guilds.get(role.guild_id)!.owner_id === actor) {
      return;
    }
    if (!isAbove(this.topRole(this.member(role.guild_id, actor)!), role)) {
      throw missingPermissions();
    }
  }
  /** Finds a role that the actor can give to other people. */
  giveable(actor: Actor, guildId: ID, id: ID): Role {
    const r = this.role(guildId, id);
    if (isManaged(r) || r.id === guildId) {
      throw missingPermissions();
    }
    this.requireAboveRole(actor, r);
    return r;
  }
  requireAboveMember(actor: Actor, target: Member) {
    if (actor === SYSTEM) {
      return;
    }
    if (this.guilds.get(target.guild_id)!.owner_id === target.user_id) {
      throw missingPermissions();
    }
    this.requireAboveRole(actor, this.topRole(target));
  }

  writeAudit(
    guildId: ID,
    actor: Actor,
    action_type: number,
    target_id: ID | null,
    more: Pick<AuditEntry, "changes" | "options"> = {},
  ) {
    if (more.changes && !more.changes.length) {
      return;
    }
    const by = actor ?? this.guilds.get(guildId)!.owner_id;
    const last =
      MERGED.includes(action_type) &&
      [...this.audit.values()].findLast(
        (a) =>
          a.guild_id === guildId &&
          a.action_type === action_type &&
          a.user_id === by &&
          a.target_id === target_id &&
          a.options?.channel_id === more.options?.channel_id,
      );
    // Discord sends no event for the later ones.
    if (last && Number(BigInt(last.id) >> 22n) + 1420070400000 > Date.now() - MERGE_MS) {
      this.audit.set(last.id, {
        ...last,
        options: {
          ...last.options,
          count: String(Number(last.options?.count ?? 1) + Number(more.options?.count ?? 1)),
        },
      });
      return;
    }
    const e: AuditEntry = {
      id: newId(),
      guild_id: guildId,
      action_type,
      user_id: actor ?? this.guilds.get(guildId)!.owner_id,
      target_id,
      ...more,
      ...(this.reason ? { reason: this.reason.slice(0, 512) } : {}),
    };
    this.audit.set(e.id, e);
    this.emit({
      t: "GUILD_AUDIT_LOG_ENTRY_CREATE",
      guild_id: guildId,
      d: { ...wire.auditEntry(e), guild_id: guildId },
    });
  }

  // ---- Users and bots ----
  createUser(username: string, opts: Partial<User> = {}): User {
    const u: User = {
      id: newId(),
      username: str(username, "username", 1, 32),
      global_name: null,
      avatar: null,
      bot: false,
      ...opts,
    };
    if (!isId(u.id)) {
      throw invalidForm("id", "NUMBER_TYPE_COERCE", "An id has 17 to 20 digits.");
    }
    if (this.users.has(u.id)) {
      throw invalidForm("id", "ID_TAKEN", "This id is already in use.");
    }
    this.users.set(u.id, u);
    return u;
  }

  editUser(id: ID, patch: Fields): User {
    const u = { ...this.requireUser(id) };
    if (patch.username !== undefined) {
      u.username = str(patch.username, "username", 1, 32);
    }
    if (patch.global_name !== undefined) {
      u.global_name = patch.global_name ? str(patch.global_name, "global_name", 1, 32) : null;
    }
    if (patch.dms_open !== undefined) {
      u.dms_open = patch.dms_open !== false;
    }
    if (patch.avatar !== undefined) {
      u.avatar = this.files.putImage("avatars", id, patch.avatar);
    }
    if (patch.banner !== undefined) {
      u.banner = this.files.putImage("banners", id, patch.banner);
    }
    if (patch.accent_color !== undefined) {
      u.accent_color =
        patch.accent_color === null ? null : int(patch.accent_color, "accent_color", 0, 0xffffff);
    }
    this.users.set(id, u);
    if (u.bot) {
      this.emit({ t: "USER_UPDATE", guild_id: null, only_app: id, d: wire.selfUser(u) });
    }
    for (const g of this.guildsOf(id)) {
      this.emitMember(this.member(g.id, id)!);
      integrationChanged(this, g.id, id, "UPDATE");
      moderateName(this, g.id, id);
    }
    return u;
  }

  /** Finds the bot, or makes it and adds it to the first server. */
  ensureApp(id: ID): App {
    const old = this.apps.get(id);
    if (old) {
      return old;
    }
    if (this.users.has(id)) {
      throw new ApiError(401, 0, "401: Unauthorized");
    }
    return this.createApp(`bot-${id.slice(-4)}`, id);
  }
  createApp(name: string, id = newId()): App {
    return this.atomic(() => {
      this.createUser(name, { id, bot: true, avatar: newFace() });
      const app: App = { id, privileged_intents: (1 << 1) | (1 << 8) | (1 << 15), commands: [] };
      this.apps.set(id, app);
      const first = this.guilds.values().next().value;
      if (first) {
        this.join(first.id, id);
      }
      return app;
    });
  }

  /** Gives the app with its key pair, and makes the pair the first time. */
  appKey(a: App): App {
    if (a.key) {
      return a;
    }
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    Object.assign(a, {
      key: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
      public_key: publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"),
    });
    this.apps.set(a.id, a);
    return a;
  }

  presence(id: ID): Presence {
    return (
      this.presences.get(id) ?? {
        status: this.users.get(id)?.bot ? "offline" : (this.users.get(id)?.status ?? "online"),
        activities: [],
      }
    );
  }
  setPresence(
    id: ID,
    p: { status?: unknown; activities?: unknown; device?: unknown; minutes?: unknown },
  ): void {
    const u = this.requireUser(id);
    const old = this.presence(id);
    const status = p.status === "invisible" ? "offline" : (p.status ?? old.status);
    if (!["online", "idle", "dnd", "offline"].includes(status as string)) {
      throw invalidForm("status", "BASE_TYPE_CHOICES", "Must be online, idle, dnd or offline.");
    }
    const minutes = Number(p.minutes);
    const until =
      p.status === undefined
        ? old.until
        : status !== "online" && minutes > 0
          ? Date.now() + minutes * 60_000
          : undefined;
    this.presences.set(id, {
      ...(until ? { until } : {}),
      status: status as Presence["status"],
      activities: Array.isArray(p.activities)
        ? p.activities.map((a: Fields) => ({ ...a, created_at: a?.created_at ?? Date.now() }))
        : old.activities,
      ...(typeof p.device === "string" && ["desktop", "mobile", "web"].includes(p.device)
        ? { device: p.device }
        : old.device
          ? { device: old.device }
          : {}),
    });
    if (p.status !== undefined && !until && !u.bot) {
      this.users.set(id, { ...u, status: status as Presence["status"] });
    }
    for (const g of this.guildsOf(id)) {
      this.emit({ t: "PRESENCE_UPDATE", guild_id: g.id, d: wire.presence(this, g.id, id) });
    }
  }

  // ---- Servers ----
  createGuild(name: string, ownerId: ID, id = newId()): Guild {
    return this.atomic(() => this.#createGuild(name, ownerId, id));
  }
  #createGuild(name: string, ownerId: ID, id: ID): Guild {
    str(name, "name", 1, 100);
    if (!isId(id)) {
      throw invalidForm("id", "NUMBER_TYPE_COERCE", "An id has 17 to 20 digits.");
    }
    if (this.guilds.has(id)) {
      throw invalidForm("id", "ID_TAKEN", "This id is already in use.");
    }
    this.requireUser(ownerId);
    const g: Guild = { id, name, owner_id: ownerId, system_channel_id: null, icon: newIcon() };
    this.guilds.set(id, g);
    this.roles.set(id, {
      id,
      guild_id: id,
      name: "@everyone",
      color: 0,
      hoist: false,
      mentionable: false,
      permissions: DEFAULT_EVERYONE.toString(),
      position: 0,
      bot_id: null,
    });
    this.join(id, ownerId);
    const text = this.createChannel(id, "Text Channels", { type: 4 });
    const voice = this.createChannel(id, "Voice Channels", { type: 4 });
    const general = this.createChannel(id, "general", { parent_id: text.id });
    this.createChannel(id, "General", { type: 2, parent_id: voice.id });
    const done = { ...g, system_channel_id: general.id };
    this.guilds.set(id, done);
    return done;
  }

  editGuild(actor: Actor, id: ID, patch: Fields): Guild {
    const old = this.guild(actor, id, P.MANAGE_GUILD);
    const g: Guild = { ...old, settings: { ...this.settings(old) } };
    const set = g.settings as Fields;
    if (patch.name !== undefined) {
      g.name = str(patch.name, "name", 2, 100);
    }
    if (patch.icon !== undefined) {
      g.icon = this.files.putImage("icons", id, patch.icon);
    }
    for (const [key, folder, feature] of [
      ["banner", "banners", "BANNER"],
      ["splash", "splashes", "INVITE_SPLASH"],
      ["discovery_splash", "discovery-splashes", null],
    ] as const) {
      if (patch[key] !== undefined) {
        if (feature && patch[key]) {
          this.needPerk(old, feature);
        }
        g[key] = this.files.putImage(folder, id, patch[key]);
      }
    }
    if (patch.owner_id !== undefined) {
      if (actor !== SYSTEM && actor !== old.owner_id) {
        throw missingPermissions();
      }
      g.owner_id = this.requireMember(id, String(patch.owner_id)).user_id;
      if (this.users.get(g.owner_id)!.bot) {
        throw new ApiError(400, 50132, "Ownership cannot be transferred to a bot user");
      }
    }
    const channelOf = (key: string) => {
      const v = patch[key];
      if (v !== null && this.channels.get(String(v))?.guild_id !== id) {
        throw invalidForm(key, "CHANNEL_INVALID", "This channel is not in the server.");
      }
      return v === null ? null : String(v);
    };
    if (patch.system_channel_id !== undefined) {
      g.system_channel_id = channelOf("system_channel_id");
    }
    for (const k of [
      "afk_channel_id",
      "rules_channel_id",
      "public_updates_channel_id",
      "safety_alerts_channel_id",
    ]) {
      if (patch[k] !== undefined) {
        set[k] = channelOf(k);
      }
    }
    for (const [k, max] of [
      ["verification_level", 4],
      ["default_message_notifications", 1],
      ["explicit_content_filter", 2],
      ["afk_timeout", 3600],
      ["nsfw_level", 3],
      ["system_channel_flags", 1023],
    ] as const) {
      if (patch[k] !== undefined) {
        set[k] =
          k === "verification_level"
            ? oneOf(patch[k] ?? 0, k, [0, 1, 2, 3, 4])
            : int(patch[k] ?? 0, k, 0, max);
      }
    }
    if (patch.description !== undefined) {
      set.description =
        patch.description === null ? null : str(patch.description, "description", 0, 300);
    }
    if (patch.preferred_locale !== undefined) {
      set.preferred_locale = String(patch.preferred_locale ?? "en-US");
    }
    if (patch.premium_progress_bar_enabled !== undefined) {
      set.premium_progress_bar_enabled = patch.premium_progress_bar_enabled === true;
    }
    if (patch.features !== undefined) {
      const on = Array.isArray(patch.features)
        ? (patch.features.filter((x: unknown) => MAY_SWITCH.includes(String(x))) as string[])
        : [];
      const now = { ...this.settings(old), ...set };
      if (on.includes("COMMUNITY") && !(now.rules_channel_id && now.public_updates_channel_id)) {
        throw invalidForm(
          "rules_channel_id",
          "BASE_TYPE_REQUIRED",
          "A Community server needs a rules channel and an updates channel.",
        );
      }
      // Only the owner can say who may prune.
      if (actor !== SYSTEM && actor !== old.owner_id) {
        const had = !!old.community?.features?.includes("PRUNE_REQUIRES_ADMIN");
        const at = on.indexOf("PRUNE_REQUIRES_ADMIN");
        if (had && at < 0) {
          on.push("PRUNE_REQUIRES_ADMIN");
        } else if (!had && at >= 0) {
          on.splice(at, 1);
        }
      }
      g.community = { ...g.community, features: on };
    }
    this.guilds.set(id, g);
    this.emit({ t: "GUILD_UPDATE", guild_id: id, d: wire.guild(this, g) });
    this.writeAudit(id, actor, 1, id, {
      changes: [
        ...diff(old, g, ["name", "icon", "owner_id", "system_channel_id"]),
        ...diff(this.settings(old), set, Object.keys(set)),
      ],
    });
    return g;
  }

  /** Only the owner can say if moderators need two-factor login. */
  setMfa(actor: Actor, id: ID, level: unknown): number {
    const old = this.guild(actor, id);
    const mfa_level = int(level, "level", 0, 1);
    if (actor !== SYSTEM && actor !== old.owner_id) {
      throw missingPermissions();
    }
    const g: Guild = { ...old, settings: { ...this.settings(old), mfa_level } };
    this.guilds.set(id, g);
    this.emit({ t: "GUILD_UPDATE", guild_id: id, d: wire.guild(this, g) });
    this.writeAudit(id, actor, 1, id, {
      changes: diff(this.settings(old), g.settings!, ["mfa_level"]),
    });
    return mfa_level;
  }

  // ---- Boosts ----
  /** Some looks need boosts first. */
  needPerk(g: Guild, feature: string): void {
    if (!wire.features(this, g).includes(feature)) {
      throw new ApiError(403, 50101, "This server needs more boosts to perform this action");
    }
  }
  /** The short tag that members can wear after their name. Null takes it away from all of them. */
  setTag(guildId: ID, text: string | null): void {
    const g = this.guild(SYSTEM, guildId);
    const tag = text
      ? { text: str(text, "tag", 2, 4), badge: g.community?.tag?.badge ?? newIcon() }
      : null;
    this.guilds.set(guildId, { ...g, community: { ...g.community, tag } });
    this.emit({
      t: "GUILD_UPDATE",
      guild_id: guildId,
      d: wire.guild(this, this.guilds.get(guildId)!),
    });
    for (const u of [...this.users.values()]) {
      if (u.tag?.identity_guild_id === guildId) {
        this.wearTag(u.id, tag && guildId);
      }
    }
  }
  wearTag(userId: ID, guildId: ID | null): User {
    const u = this.requireUser(userId);
    const tag = guildId ? this.guild(SYSTEM, guildId).community?.tag : null;
    if (guildId && (!tag || !this.member(guildId, userId))) {
      throw invalidForm(
        "guild_id",
        "NO_TAG",
        "This server has no tag, or the person is not in it.",
      );
    }
    this.users.set(userId, {
      ...u,
      tag: tag
        ? { identity_guild_id: guildId!, identity_enabled: true, tag: tag.text, badge: tag.badge }
        : null,
    });
    return this.editUser(userId, {});
  }
  boosts(id: ID): number {
    return this.membersOf(id).reduce((n, m) => n + (m.boosts ?? 0), 0);
  }
  /** Sets how many boosts a person gives to a server. 0 takes them away. */
  boost(guildId: ID, userId: ID, count: number): Member {
    return this.atomic(() => {
      const g = this.guild(SYSTEM, guildId);
      const old = this.requireMember(guildId, userId);
      const more = int(count, "count", 0, 30) - (old.boosts ?? 0);
      const before = wire.boostTier(this.boosts(guildId));
      if (this.users.get(userId)!.bot) {
        throw invalidForm("user_id", "BOT_CANNOT_BOOST", "A bot cannot boost a server.");
      }
      const role =
        this.rolesOf(guildId).find((r) => r.booster) ??
        (count
          ? this.createRole(guildId, "Server Booster", { color: 0xf47fff, booster: true })
          : undefined);
      const roles = old.roles.filter((r) => r !== role?.id);
      const m: Member = {
        ...old,
        roles: count && role ? [...roles, role.id] : roles,
        boosts: count,
        premium_since: count ? (old.premium_since ?? new Date().toISOString()) : null,
      };
      this.members.set(`${guildId}:${userId}`, m);
      this.emitMember(m);
      const tier = wire.boostTier(this.boosts(guildId));
      const c = g.system_channel_id && this.channels.get(g.system_channel_id);
      this.emit({ t: "GUILD_UPDATE", guild_id: guildId, d: wire.guild(this, g) });
      // Types 9 to 11 say that the server reached a new level.
      if (more > 0 && c && !(this.settings(g).system_channel_flags & 2)) {
        this.post(c, userId, {
          type: tier > before ? 8 + tier : 8,
          content: more > 1 ? String(more) : "",
        });
      }
      return m;
    });
  }

  deleteGuild(actor: Actor, id: ID): void {
    this.atomic(() => this.#deleteGuild(actor, id));
  }
  #deleteGuild(actor: Actor, id: ID): void {
    const g = this.guild(actor, id);
    if (actor !== SYSTEM && g.owner_id !== actor) {
      throw missingAccess();
    }
    for (const a of this.apps.values()) {
      if (this.member(id, a.id)) {
        this.emit({ t: "GUILD_DELETE", guild_id: id, only_app: a.id, d: { id } });
      }
    }
    const channels = new Set([...this.channelsOf(id), ...this.threadsOf(id)].map((c) => c.id));
    for (const [k, m] of [...this.threadMembers]) {
      if (channels.has(m.thread_id)) {
        this.threadMembers.delete(k);
      }
    }
    for (const m of [...this.messages.values()]) {
      if (channels.has(m.channel_id)) {
        this.forget(m);
      }
    }
    for (const c of channels) {
      this.channels.delete(c);
    }
    for (const table of [
      this.roles,
      this.members,
      this.bans,
      this.audit,
      this.emojis,
      this.stickers,
      this.webhooks,
      this.invites,
      this.templates,
      this.events,
      this.rules,
      this.requests,
      this.sounds,
    ] as Table<{ guild_id: ID }>[]) {
      for (const [k, v] of [...table]) {
        if (v.guild_id === id) {
          table.delete(k);
        }
      }
    }
    for (const [k, v] of [...this.voice]) {
      if (v.guild_id === id) {
        this.voice.delete(k);
      }
    }
    for (const [k, v] of [...this.stages]) {
      if (v.guild_id === id) {
        this.stages.delete(k);
      }
    }
    for (const c of channels) {
      this.voiceStart.delete(c);
    }
    for (const [k, a] of [...this.activities]) {
      if (channels.has(a.location.channel_id)) {
        this.activities.delete(k);
      }
    }
    this.guilds.delete(id);
    this.emit({ t: "GUILD_DELETE", guild_id: id, d: { id } });
  }

  // ---- Roles ----
  createRole(guildId: ID, name: string, opts: Partial<Role> = {}): Role {
    // A new role goes to position 1, just above @everyone, as on Discord.
    for (const old of this.rolesOf(guildId)) {
      if (old.position > 0) {
        this.#moveRole(old, old.position + 1);
      }
    }
    const r: Role = {
      id: newId(),
      guild_id: guildId,
      name,
      color: 0,
      hoist: false,
      mentionable: false,
      permissions: "0",
      position: 1,
      bot_id: null,
      ...opts,
    };
    this.roles.set(r.id, r);
    this.emit({
      t: "GUILD_ROLE_CREATE",
      guild_id: guildId,
      d: { guild_id: guildId, role: wire.role(r) },
    });
    return r;
  }

  #moveRole(r: Role, position: number) {
    const moved = { ...r, position };
    this.roles.set(r.id, moved);
    this.emit({
      t: "GUILD_ROLE_UPDATE",
      guild_id: r.guild_id,
      d: { guild_id: r.guild_id, role: wire.role(moved) },
    });
  }

  #roleFields(actor: Actor, guildId: ID, patch: Fields, id: ID): Partial<Role> {
    const g = this.guilds.get(guildId)!;
    const out: Partial<Role> = {};
    const color = patch.colors?.primary_color ?? patch.color;
    if (patch.name !== undefined) {
      out.name = patch.name ? str(patch.name, "name", 1, 100) : "new role";
    }
    if (color != null) {
      out.color = int(color, "color", 0, 0xffffff);
    }
    if (patch.colors) {
      for (const key of ["secondary_color", "tertiary_color"] as const) {
        if (patch.colors[key] !== undefined) {
          if (patch.colors[key] !== null) {
            this.needPerk(g, "ENHANCED_ROLE_COLORS");
          }
          out[key] =
            patch.colors[key] === null
              ? null
              : int(patch.colors[key], `colors.${key}`, 0, 0xffffff);
        }
      }
    }
    // A role has a picture or an emoji, not both.
    if (patch.icon !== undefined) {
      if (patch.icon) {
        this.needPerk(g, "ROLE_ICONS");
      }
      out.icon = this.files.putImage("role-icons", id, patch.icon);
      if (out.icon) {
        out.unicode_emoji = null;
      }
    }
    if (patch.unicode_emoji !== undefined) {
      if (patch.unicode_emoji) {
        this.needPerk(g, "ROLE_ICONS");
      }
      out.unicode_emoji = patch.unicode_emoji
        ? str(patch.unicode_emoji, "unicode_emoji", 1, 32)
        : null;
      if (out.unicode_emoji) {
        out.icon = null;
      }
    }
    if (patch.hoist != null) {
      out.hoist = patch.hoist === true;
    }
    if (patch.mentionable != null) {
      out.mentionable = patch.mentionable === true;
    }
    if (patch.permissions != null) {
      const want = bits(patch.permissions, "permissions") & ALL;
      if (want & ~this.permissions(actor, guildId)) {
        throw missingPermissions();
      }
      out.permissions = want.toString();
    }
    return out;
  }

  addRole(actor: Actor, guildId: ID, body: Fields): Role {
    this.guild(actor, guildId, P.MANAGE_ROLES);
    if (this.rolesOf(guildId).length >= 251) {
      throw new ApiError(400, 30005, "Maximum number of guild roles reached (250)");
    }
    const id = newId();
    const fields = this.#roleFields(
      actor,
      guildId,
      { permissions: (DEFAULT_EVERYONE & this.permissions(actor, guildId)).toString(), ...body },
      id,
    );
    const r = this.createRole(guildId, fields.name ?? "new role", { ...fields, id });
    this.writeAudit(guildId, actor, 30, r.id, {
      changes: diff({}, r, ["name", "color", "hoist", "mentionable", "permissions"]),
    });
    return r;
  }

  editRole(actor: Actor, guildId: ID, id: ID, patch: Fields): Role {
    this.guild(actor, guildId, P.MANAGE_ROLES);
    const old = this.role(guildId, id);
    this.requireAboveRole(actor, old);
    const r = {
      ...old,
      ...this.#roleFields(
        actor,
        guildId,
        id === guildId ? { permissions: patch.permissions } : patch,
        id,
      ),
    };
    this.roles.set(id, r);
    this.emit({
      t: "GUILD_ROLE_UPDATE",
      guild_id: guildId,
      d: { guild_id: guildId, role: wire.role(r) },
    });
    this.writeAudit(guildId, actor, 31, id, {
      changes: diff(old, r, ["name", "color", "hoist", "mentionable", "permissions"]),
    });
    return r;
  }

  moveRoles(actor: Actor, guildId: ID, list: Fields[]): Role[] {
    this.guild(actor, guildId, P.MANAGE_ROLES);
    // Check all moves first, so that an error changes nothing.
    const moves = list.map((x, i) => {
      const r = this.role(guildId, String(x?.id));
      const position = int(
        x?.position ?? r.position,
        `${i}.position`,
        r.id === guildId ? 0 : 1,
        1000,
      );
      this.requireAboveRole(actor, r);
      this.requireAboveRole(actor, { ...r, position });
      return { r, position };
    });
    const wanted = new Map(moves.map((m) => [m.r.id, m.position]));
    const order = this.rolesOf(guildId)
      .filter((r) => r.id !== guildId)
      .sort(
        (a, b) =>
          (wanted.get(a.id) ?? a.position) - (wanted.get(b.id) ?? b.position) ||
          a.position - b.position,
      );
    // A moved role takes the place that it asked for. The others move up or down by one.
    for (const { r, position } of [...moves].sort((a, b) => a.position - b.position)) {
      if (r.id === guildId) {
        continue;
      }
      order.splice(
        order.findIndex((x) => x.id === r.id),
        1,
      );
      order.splice(Math.min(position - 1, order.length), 0, r);
    }
    let moved = 0;
    order.forEach((r, i) => {
      if (r.position !== i + 1) {
        moved++;
        this.#moveRole(this.roles.get(r.id)!, i + 1);
      }
    });
    if (moved) {
      this.writeAudit(guildId, actor, 33, null, { options: { count: String(moves.length) } });
    }
    return this.rolesOf(guildId);
  }

  deleteRole(actor: Actor, guildId: ID, id: ID): void {
    this.guild(actor, guildId, P.MANAGE_ROLES);
    const r = this.role(guildId, id);
    if (id === guildId || isManaged(r)) {
      throw new ApiError(400, 50028, "Invalid Role");
    }
    this.requireAboveRole(actor, r);
    this.#dropRole(r);
    this.writeAudit(guildId, actor, 32, id, {
      changes: diff(r, {}, ["name", "color", "hoist", "mentionable", "permissions"]),
    });
  }

  #dropRole(r: Role) {
    this.roles.delete(r.id);
    for (const m of this.membersOf(r.guild_id)) {
      if (m.roles.includes(r.id)) {
        this.members.set(`${m.guild_id}:${m.user_id}`, {
          ...m,
          roles: m.roles.filter((x) => x !== r.id),
        });
      }
    }
    for (const c of this.channelsOf(r.guild_id)) {
      if (c.overwrites.some((o) => o.id === r.id)) {
        this.channels.set(c.id, { ...c, overwrites: c.overwrites.filter((o) => o.id !== r.id) });
      }
    }
    this.emit({
      t: "GUILD_ROLE_DELETE",
      guild_id: r.guild_id,
      d: { guild_id: r.guild_id, role_id: r.id },
    });
  }

  // ---- Channels ----
  createChannel(guildId: ID, name: string, opts: Partial<Channel> = {}): Channel {
    const c: Channel = {
      id: newId(),
      guild_id: guildId,
      type: 0,
      name,
      topic: null,
      position: this.channelsOf(guildId).length,
      parent_id: null,
      overwrites: [],
      last_message_id: null,
      ...opts,
    };
    this.channels.set(c.id, c);
    this.emit({
      t: "CHANNEL_CREATE",
      guild_id: guildId,
      channel_id: c.id,
      d: wire.channel(this, c),
    });
    return c;
  }

  channelFields(
    actor: Actor,
    guildId: ID,
    type: number,
    patch: Fields,
    channel?: Channel,
  ): Partial<Channel> {
    const out: Partial<Channel> = {};
    if (patch.name !== undefined) {
      if (patch.name === "") {
        throw invalidForm("name", "BASE_TYPE_BAD_LENGTH", "Must be between 1 and 100 in length.", {
          code: "CHANNEL_NAME_INVALID",
          message: 'Channel name cannot be ""',
        });
      }
      out.name = str(patch.name, "name", 1, 100);
      if ([...TEXT_TYPES, ...FORUMS].includes(type)) {
        out.name = out.name.trim().toLowerCase().replace(/\s+/g, "-");
      }
    }
    if (patch.topic !== undefined) {
      out.topic = patch.topic
        ? str(patch.topic, "topic", 0, FORUMS.includes(type) || !channel ? 4096 : 1024)
        : null;
    }
    if (patch.nsfw != null) {
      out.nsfw = flag(patch.nsfw, "nsfw");
    }
    if (patch.position != null) {
      out.position = int(patch.position, "position", 0, 10000);
    }
    if (patch.rate_limit_per_user != null) {
      out.rate_limit_per_user = int(patch.rate_limit_per_user, "rate_limit_per_user", 0, 21600);
    }
    if (patch.bitrate != null) {
      out.bitrate = int(
        patch.bitrate,
        "bitrate",
        8000,
        type === 13
          ? 64000
          : [96000, 128000, 256000, 384000][wire.boostTier(this.boosts(guildId))]!,
        "int32",
      );
    }
    if (patch.user_limit != null) {
      out.user_limit = int(patch.user_limit, "user_limit", 0, 99);
    }
    if (patch.flags != null) {
      out.flags =
        int(patch.flags, "flags", 0, 2 ** 31) &
        (16 | 32768 | (type === 4 || type === 13 ? 0 : SPOILER));
    }
    if ((out.flags ?? channel?.flags ?? 0) & SPOILER && (out.nsfw ?? channel?.nsfw)) {
      throw invalidForm(
        "flags",
        "CHANNEL_SPOILER_AND_NSFW",
        "A channel cannot be a spoiler channel and age-restricted at the same time.",
      );
    }
    if (patch.rtc_region !== undefined) {
      out.rtc_region = patch.rtc_region ? str(patch.rtc_region, "rtc_region", 1, 50) : null;
    }
    if (patch.video_quality_mode != null) {
      out.video_quality_mode = int(patch.video_quality_mode, "video_quality_mode", 1, 2);
    }
    if (patch.default_auto_archive_duration != null) {
      out.default_auto_archive_duration = oneOf(
        patch.default_auto_archive_duration,
        "default_auto_archive_duration",
        THREADS.durations,
      );
    }
    if (patch.default_thread_rate_limit_per_user != null) {
      out.default_thread_rate_limit_per_user = int(
        patch.default_thread_rate_limit_per_user,
        "default_thread_rate_limit_per_user",
        0,
        21600,
      );
    }
    if (FORUMS.includes(type)) {
      if (patch.default_sort_order !== undefined) {
        out.default_sort_order =
          patch.default_sort_order === null
            ? null
            : int(patch.default_sort_order, "default_sort_order", 0, 1);
      }
      if (patch.default_forum_layout != null) {
        out.default_forum_layout = int(patch.default_forum_layout, "default_forum_layout", 0, 2);
      }
      if (patch.default_tag_setting !== undefined) {
        out.default_tag_setting =
          patch.default_tag_setting === "match_all" || patch.default_tag_setting === "match_some"
            ? patch.default_tag_setting
            : null;
      }
      if (patch.default_reaction_emoji !== undefined) {
        out.default_reaction_emoji = patch.default_reaction_emoji
          ? {
              emoji_id: patch.default_reaction_emoji.emoji_id ?? null,
              emoji_name: patch.default_reaction_emoji.emoji_name ?? null,
            }
          : null;
      }
      if (patch.available_tags != null) {
        if (!Array.isArray(patch.available_tags) || patch.available_tags.length > 20) {
          throw invalidForm(
            "available_tags",
            "BASE_TYPE_MAX_LENGTH",
            "Must be 20 or fewer in length.",
          );
        }
        if (
          new Set(patch.available_tags.map((t: Fields) => t?.name)).size <
          patch.available_tags.length
        ) {
          throw new ApiError(400, 40061, "Tag names must be unique");
        }
        out.available_tags = patch.available_tags.map((t: Fields, i: number) => ({
          id: channel?.available_tags?.some((x) => x.id === String(t?.id)) ? String(t.id) : newId(),
          name: str(t?.name ?? "", `available_tags.${i}.name`, 0, 20),
          moderated: t.moderated === true,
          emoji_id: t.emoji_id ? String(t.emoji_id) : null,
          emoji_name: t.emoji_name || null,
        }));
      }
    }
    if (patch.parent_id !== undefined) {
      const parent = patch.parent_id === null ? null : this.channels.get(String(patch.parent_id));
      if (parent && parent.guild_id === guildId && parent.type !== 4) {
        throw invalidForm("parent_id", "CHANNEL_PARENT_INVALID_TYPE", "Not a category");
      }
      if (parent !== null && (parent?.guild_id !== guildId || parent.type !== 4 || type === 4)) {
        throw invalidForm("parent_id", "CHANNEL_PARENT_INVALID", "Category does not exist");
      }
      out.parent_id = parent?.id ?? null;
      if (parent && patch.lock_permissions === true) {
        out.overwrites = parent.overwrites;
      }
    }
    if (patch.permission_overwrites != null) {
      if (!Array.isArray(patch.permission_overwrites)) {
        throw invalidForm(
          "permission_overwrites",
          "LIST_TYPE_CONVERT",
          "Only iterables may be used in a ListType",
        );
      }
      out.overwrites = patch.permission_overwrites.map((o: Fields, i: number) => {
        if (o?.type != null && o.type !== "role" && o.type !== "member") {
          oneOf(Number(o.type), `permission_overwrites.${i}.type`, [0, 1]);
        }
        return this.#overwrite(actor, guildId, String(o?.id), o ?? {}, channel);
      });
    }
    return out;
  }

  #overwrite(actor: Actor, guildId: ID, id: ID, o: Fields, channel?: Channel): Overwrite {
    if (!isId(id)) {
      throw invalidForm("id", "NUMBER_TYPE_COERCE", "Value is not snowflake.");
    }
    const type =
      o.type === "member" || Number(o.type ?? (this.roles.has(id) ? 0 : 1)) === 1 ? 1 : 0;
    if (type === 0) {
      this.role(guildId, id);
    }
    const allow = bits(o.allow ?? 0, "allow") & ALL;
    const deny = bits(o.deny ?? 0, "deny") & ALL;
    const old = channel?.overwrites.find((x) => x.id === id);
    const changed = (allow ^ BigInt(old?.allow ?? 0)) | (deny ^ BigInt(old?.deny ?? 0));
    // Discord looks at the rights in the server and in the category, not in the channel: a bot can open a channel that it locked for itself.
    const parent = channel?.parent_id ? this.channels.get(channel.parent_id) : undefined;
    const mine = actor ? [actor, ...(this.member(guildId, actor)?.roles ?? [])] : [];
    const free = channel?.overwrites.some(
      (x) => mine.includes(x.id) && BigInt(x.allow) & P.MANAGE_ROLES,
    );
    if (
      !free &&
      changed &
        ~(
          this.permissions(actor, guildId) |
          (parent ? this.permissions(actor, guildId, parent) : 0n)
        )
    ) {
      throw missingPermissions();
    }
    return { id, type, allow: allow.toString(), deny: deny.toString() };
  }

  addChannel(actor: Actor, guildId: ID, body: Fields): Channel {
    this.guild(actor, guildId, P.MANAGE_CHANNELS);
    const type = body.type ?? 0;
    oneOf(type, "type", CHANNEL_TYPES);
    if (this.channelsOf(guildId).length >= 500) {
      throw new ApiError(400, 30013, "Maximum number of guild channels reached (500)");
    }
    const { name = "", ...rest } = this.channelFields(actor, guildId, type, {
      ...body,
      name: body.name ?? null,
    });
    const parent = rest.parent_id ? this.channels.get(rest.parent_id) : undefined;
    const c = this.createChannel(guildId, name, {
      ...(parent && !rest.overwrites ? { overwrites: parent.overwrites } : {}),
      ...rest,
      type,
    });
    this.writeAudit(guildId, actor, 10, c.id, { changes: diff({}, c, ["name", "type", "topic"]) });
    return c;
  }

  editChannel(actor: Actor, id: ID, patch: Fields): Channel {
    if (this.channels.get(id)?.thread) {
      return editThread(this, actor, id, patch);
    }
    if (this.channels.get(id)?.type === 3) {
      return editGroup(this, this.channel(actor, id), patch);
    }
    const old = this.guildChannel(actor, id, P.MANAGE_CHANNELS);
    if (
      patch.permission_overwrites != null &&
      !(this.permissions(actor, old.guild_id, old) & P.MANAGE_ROLES)
    ) {
      throw missingPermissions();
    }
    const c: Channel = { ...old, ...this.channelFields(actor, old.guild_id, old.type, patch, old) };
    if (TEXT_TYPES.includes(patch.type) && TEXT_TYPES.includes(old.type)) {
      c.type = patch.type;
    }
    this.saveChannel(c);
    this.writeAudit(old.guild_id, actor, 11, id, {
      changes: diff(old, c, [
        "name",
        "type",
        "topic",
        "nsfw",
        "rate_limit_per_user",
        "bitrate",
        "user_limit",
        "parent_id",
      ]),
    });
    return c;
  }
  saveChannel(c: Channel) {
    const old = this.channels.get(c.id);
    const sees = (x: Channel | undefined, a: App) =>
      !!x && !!(this.permissions(a.id, c.guild_id, x) & P.VIEW_CHANNEL);
    const gained = c.guild_id
      ? [...this.apps.values()].filter(
          (a) => this.member(c.guild_id!, a.id) && !sees(old, a) && sees(c, a),
        )
      : [];
    this.channels.set(c.id, c);
    this.emit({
      t: "CHANNEL_UPDATE",
      guild_id: c.guild_id,
      channel_id: c.id,
      d: wire.channel(this, c),
    });
    for (const a of gained) {
      this.emit({
        t: "THREAD_LIST_SYNC",
        guild_id: c.guild_id,
        only_app: a.id,
        d: {
          guild_id: c.guild_id,
          channel_ids: [c.id],
          ...wire.threadList(this, threadsOfChannel(this, c.id, a.id), a.id),
        },
      });
    }
  }

  moveChannels(actor: Actor, guildId: ID, list: Fields[]): void {
    this.guild(actor, guildId, P.MANAGE_CHANNELS);
    const next = list.map((x) => {
      const c = this.guildChannel(actor, String(x?.id));
      if (c.guild_id !== guildId) {
        throw unknown("Channel", 10003);
      }
      return {
        ...c,
        ...this.channelFields(actor, guildId, c.type, {
          position: x.position,
          parent_id: x.parent_id,
          lock_permissions: x.lock_permissions,
        }),
      };
    });
    const moved = next.filter((c) => c.position !== this.channels.get(c.id)!.position).length;
    for (const c of next) {
      this.saveChannel(c);
    }
    if (moved) {
      this.writeAudit(guildId, actor, 16, null, { options: { count: String(moved) } });
    }
  }

  deleteChannel(actor: Actor, id: ID): Channel {
    const c = this.channel(actor, id);
    if (c.thread) {
      return deleteThread(this, actor, c);
    }
    if (c.type === 3) {
      leaveGroup(this, c, actor ?? c.group!.owner_id, actor ?? c.group!.owner_id);
      return c;
    }
    if (!c.guild_id) {
      return c; // Closing a direct message only hides it.
    }
    this.channel(actor, id, P.MANAGE_CHANNELS);
    const rules = this.settings(this.guilds.get(c.guild_id)!);
    if (
      this.guilds.get(c.guild_id)!.community?.features?.includes("COMMUNITY") &&
      [rules.rules_channel_id, rules.public_updates_channel_id].includes(id)
    ) {
      throw new ApiError(400, 50074, "Cannot delete a channel required for community servers");
    }
    for (const v of [...this.voice.values()]) {
      if (v.channel_id === id) {
        this.#endVoice(v);
      }
    }
    if (this.stages.has(id)) {
      endStage(this, this.stages.get(id)!, actor, true);
    }
    for (const t of this.threadsOf(c.guild_id)) {
      if (t.parent_id === id) {
        this.dropChannel(t);
      }
    }
    endEventsOf(this, id);
    this.dropChannel(c, false);
    this.emit({
      t: "CHANNEL_DELETE",
      guild_id: c.guild_id,
      channel_id: id,
      d: wire.channel(this, c),
    });
    this.channels.delete(id);
    for (const child of this.channelsOf(c.guild_id)) {
      if (child.parent_id === id) {
        this.saveChannel({ ...child, parent_id: null });
      }
    }
    const g = this.guilds.get(c.guild_id)!;
    const s = this.settings(g);
    if (
      [
        g.system_channel_id,
        s.afk_channel_id,
        s.rules_channel_id,
        s.public_updates_channel_id,
        s.safety_alerts_channel_id,
      ].includes(id)
    ) {
      const drop = (v: ID | null) => (v === id ? null : v);
      const fixed = {
        ...g,
        system_channel_id: drop(g.system_channel_id),
        settings: {
          ...s,
          afk_channel_id: drop(s.afk_channel_id),
          rules_channel_id: drop(s.rules_channel_id),
          public_updates_channel_id: drop(s.public_updates_channel_id),
          safety_alerts_channel_id: drop(s.safety_alerts_channel_id),
        },
      };
      this.guilds.set(g.id, fixed);
      this.emit({ t: "GUILD_UPDATE", guild_id: g.id, d: wire.guild(this, fixed) });
    }
    this.writeAudit(c.guild_id, actor, 12, id, { changes: diff(c, {}, ["name", "type"]) });
    return c;
  }

  /** Removes a channel or a thread with its messages. It sends no event. */
  dropChannel(c: Channel, row = true): void {
    for (const m of [...this.messages.values()]) {
      if (m.channel_id === c.id) {
        this.forget(m);
      }
    }
    for (const [k, m] of [...this.threadMembers]) {
      if (m.thread_id === c.id) {
        this.threadMembers.delete(k);
      }
    }
    for (const t of [this.webhooks, this.invites] as Table<{
      channel_id: ID;
      source_channel_id?: ID;
    }>[]) {
      for (const [k, x] of [...t]) {
        if (x.channel_id === c.id || x.source_channel_id === c.id) {
          t.delete(k);
        }
      }
    }
    for (const [k, a] of [...this.activities]) {
      if (a.location.channel_id === c.id) {
        this.activities.delete(k);
      }
    }
    if (row) {
      this.channels.delete(c.id);
    }
  }

  setOverwrite(actor: Actor, channelId: ID, id: ID, body: Fields | null): void {
    const c = this.guildChannel(actor, channelId, P.MANAGE_ROLES);
    const old = c.overwrites.find((o) => o.id === id);
    if (!body && !old) {
      return; // Discord says yes to this.
    }
    if (body && Number(body.type) === 0 && this.roles.get(id)?.guild_id !== c.guild_id) {
      throw unknown("Overwrite", 10009);
    }
    const next = body && this.#overwrite(actor, c.guild_id, id, body, c);
    this.saveChannel({
      ...c,
      overwrites: next
        ? old
          ? c.overwrites.map((o) => (o === old ? next : o))
          : [...c.overwrites, next]
        : c.overwrites.filter((o) => o !== old),
    });
    this.writeAudit(c.guild_id, actor, next ? (old ? 14 : 13) : 15, channelId, {
      changes: diff(old ?? {}, next ?? {}, ["allow", "deny"]),
      options: {
        id,
        type: String((next ?? old)!.type),
        ...(this.roles.has(id) ? { role_name: this.roles.get(id)!.name } : {}),
      },
    });
  }

  /** Finds or opens the direct message channel of two users. */
  openDm(a: ID, b: ID): Channel {
    this.requireUser(b);
    if (a === b) {
      throw new ApiError(400, 50007, "Cannot send messages to this user");
    }
    const old = this.dmsOf(a).find((c) => c.type === 1 && c.recipient_ids!.includes(b));
    if (old) {
      return old;
    }
    const c: Channel = {
      id: newId(),
      guild_id: null,
      type: 1,
      name: "",
      topic: null,
      position: 0,
      parent_id: null,
      overwrites: [],
      last_message_id: null,
      recipient_ids: [a, b],
    };
    this.channels.set(c.id, c);
    this.emit({ t: "CHANNEL_CREATE", guild_id: null, channel_id: c.id, d: wire.channel(this, c) });
    return c;
  }

  // ---- Members ----
  /** `quiet` sends no events and writes no system message. */
  join(guildId: ID, userId: ID, quiet = false): Member {
    return this.atomic(() => this.#join(guildId, userId, quiet));
  }
  /** A link adds a bot. Its own role gets the permissions of the link, also when the bot is already here. */
  addBot(guildId: ID, botId: ID, permissions: bigint, by?: ID): void {
    const role =
      this.member(guildId, botId) && this.rolesOf(guildId).find((r) => r.bot_id === botId);
    if (!role) {
      this.#join(guildId, botId, false, permissions, by);
      return;
    }
    const next = { ...role, permissions: (permissions & ALL).toString() };
    this.roles.set(role.id, next);
    this.emit({
      t: "GUILD_ROLE_UPDATE",
      guild_id: guildId,
      d: { guild_id: guildId, role: wire.role(next) },
    });
  }
  /** The person who made the bot. */
  ownerOf(_: App): User {
    return [...this.users.values()].find((u) => !u.bot)!;
  }

  /** Fills a server with new members who look as if they were always there. */
  names(): Set<string> {
    return new Set([...this.users.values()].map((u) => u.username));
  }
  /** Gives a person a new random name and picture. */
  randomLook(id: ID): User {
    this.users.set(id, { ...this.requireUser(id), ...newLook(this.names()), avatar: newFace() });
    return this.editUser(id, {});
  }
  /** A new random picture. The name stays. */
  randomFace(id: ID): User {
    this.users.set(id, { ...this.requireUser(id), avatar: newFace() });
    return this.editUser(id, {});
  }
  populate(guildId: ID, count: number): void {
    this.guild(SYSTEM, guildId);
    int(count, "count", 1, 5000);
    const taken = this.names();
    this.atomic(() => {
      for (let i = 0; i < count; i++) {
        const { username, ...look } = newLook(taken);
        this.join(guildId, this.createUser(username, { ...look, status: newStatus() }).id, true);
      }
    });
    this.emit({ t: "SANDCORD_REFRESH", guild_id: guildId, only_app: "", d: {} });
  }

  #join(
    guildId: ID,
    userId: ID,
    quiet: boolean,
    permissions = ALL & ~P.ADMINISTRATOR,
    by?: ID,
  ): Member {
    const g = this.guild(SYSTEM, guildId);
    const u = this.requireUser(userId);
    if (this.member(guildId, userId)) {
      throw invalidForm("user_id", "ALREADY_MEMBER", "This user is already in the server.");
    }
    if (this.bans.has(`${guildId}:${userId}`)) {
      throw new ApiError(403, 40007, "The user is banned from this guild.");
    }
    const m: Member = {
      guild_id: g.id,
      user_id: userId,
      nick: null,
      roles: [],
      joined_at: new Date().toISOString(),
      timeout_until: null,
      ...(!u.bot && !quiet && g.community?.rules?.enabled ? { pending: true } : {}),
    };
    if (u.bot) {
      m.roles.push(
        this.createRole(guildId, u.username, {
          permissions: (permissions & ALL).toString(),
          bot_id: userId,
        }).id,
      );
    }
    this.members.set(`${guildId}:${userId}`, m);
    if (quiet) {
      return m;
    }
    if (u.bot) {
      this.emit({ t: "GUILD_CREATE", guild_id: guildId, only_app: userId, d: { id: guildId } });
    }
    this.emit({
      t: "GUILD_MEMBER_ADD",
      guild_id: guildId,
      d: { ...wire.member(this, m), guild_id: guildId },
    });
    if (u.bot) {
      this.writeAudit(guildId, by ?? SYSTEM, 28, userId);
      this.writeAudit(guildId, by ?? SYSTEM, 80, userId, {
        changes: [
          { key: "name", new_value: u.username },
          { key: "type", new_value: "discord" },
        ],
      });
    }
    const c = g.system_channel_id && this.channels.get(g.system_channel_id);
    if (c && !(this.settings(g).system_channel_flags & 1)) {
      this.post(c, userId, { type: 7, ...(u.bot ? { actor_id: by ?? g.owner_id } : {}) });
    }
    integrationChanged(this, guildId, userId, "CREATE");
    moderateName(this, guildId, userId);
    syncLinks(this, userId);
    return this.member(guildId, userId)!;
  }

  leave(guildId: ID, userId: ID): void {
    const m = this.requireMember(guildId, userId);
    if (this.guilds.get(guildId)!.owner_id === userId) {
      throw new ApiError(400, 50055, "Invalid guild. The owner cannot leave the server.");
    }
    const u = this.users.get(userId)!;
    const v = this.voice.get(`${guildId}:${userId}`);
    if (v) {
      this.#endVoice(v);
    }
    for (const t of this.threadsOf(guildId)) {
      removeMember(this, t, userId);
    }
    this.members.delete(`${guildId}:${userId}`);
    if (u.tag?.identity_guild_id === guildId) {
      this.wearTag(userId, null);
    }
    if (u.bot) {
      this.emit({ t: "GUILD_DELETE", guild_id: guildId, only_app: userId, d: { id: guildId } });
      for (const id of m.roles) {
        if (this.roles.get(id)?.bot_id === userId) {
          this.#dropRole(this.roles.get(id)!);
        }
      }
    }
    this.emit({
      t: "GUILD_MEMBER_REMOVE",
      guild_id: guildId,
      d: { guild_id: guildId, user: wire.user(u) },
    });
    integrationChanged(this, guildId, userId, "DELETE");
  }

  kick(actor: Actor, guildId: ID, userId: ID): void {
    this.guild(actor, guildId, P.KICK_MEMBERS);
    this.requireAboveMember(actor, this.requireMember(guildId, userId));
    this.leave(guildId, userId);
    this.writeAudit(guildId, actor, 20, userId);
  }

  ban(actor: Actor, guildId: ID, userId: ID, deleteSeconds = 0): void {
    this.guild(actor, guildId, P.BAN_MEMBERS);
    const u = this.requireUser(userId);
    const m = this.member(guildId, userId);
    int(deleteSeconds, "delete_message_seconds", 0, 604800);
    if (m) {
      this.requireAboveMember(actor, m);
    }
    if (userId === this.guilds.get(guildId)!.owner_id) {
      throw missingPermissions();
    }
    this.bans.set(`${guildId}:${userId}`, {
      guild_id: guildId,
      user_id: userId,
      reason: this.reason,
    });
    this.emit({
      t: "GUILD_BAN_ADD",
      guild_id: guildId,
      d: { guild_id: guildId, user: wire.user(u) },
    });
    if (m) {
      this.leave(guildId, userId);
    }
    if (deleteSeconds) {
      const since = Date.now() - deleteSeconds * 1000;
      for (const c of [...this.channelsOf(guildId), ...this.threadsOf(guildId)]) {
        const mine = [...this.messages.values()].filter(
          (x) =>
            x.channel_id === c.id && x.author_id === userId && Date.parse(x.timestamp) >= since,
        );
        if (mine.length) {
          this.dropMessages(c, mine);
        }
      }
    }
    this.writeAudit(guildId, actor, 22, userId);
  }

  bulkBan(actor: Actor, guildId: ID, ids: unknown, deleteSeconds = 0) {
    this.guild(actor, guildId, P.BAN_MEMBERS | P.MANAGE_GUILD);
    if (!Array.isArray(ids) || !ids.length || ids.length > 200) {
      throw invalidForm("user_ids", "BASE_TYPE_BAD_LENGTH", "Must be between 1 and 200 in length.");
    }
    const banned: ID[] = [];
    const failed: ID[] = [];
    for (const id of ids.map(String)) {
      try {
        if (this.bans.has(`${guildId}:${id}`)) {
          throw new ApiError(400, 0, "already banned");
        }
        this.ban(actor, guildId, id, deleteSeconds);
        banned.push(id);
      } catch (e) {
        if (e instanceof ApiError) {
          failed.push(id);
        } else {
          throw e;
        }
      }
    }
    if (!banned.length) {
      throw new ApiError(400, 500000, "Failed to ban users");
    }
    return { banned_users: banned, failed_users: failed };
  }

  unban(actor: Actor, guildId: ID, userId: ID): void {
    this.guild(actor, guildId, P.BAN_MEMBERS);
    if (!this.bans.has(`${guildId}:${userId}`)) {
      throw unknown("Ban", 10026);
    }
    this.bans.delete(`${guildId}:${userId}`);
    this.emit({
      t: "GUILD_BAN_REMOVE",
      guild_id: guildId,
      d: { guild_id: guildId, user: wire.user(this.users.get(userId)!) },
    });
    this.writeAudit(guildId, actor, 23, userId);
  }

  /** Finds members with no role who joined and last wrote more than `days` ago. Removes them if `run` is true. */
  prune(actor: Actor, guildId: ID, days: number, includeRoles: ID[], run: boolean): number {
    this.guild(
      actor,
      guildId,
      this.guild(actor, guildId).community?.features?.includes("PRUNE_REQUIRES_ADMIN")
        ? P.ADMINISTRATOR
        : P.KICK_MEMBERS | P.MANAGE_GUILD,
    );
    const limit = Date.now() - int(days, "days", 1, 30) * 86400_000;
    const active = new Set<ID>();
    for (const m of this.messages.values()) {
      if (
        m.type !== 7 &&
        Date.parse(m.timestamp) > limit &&
        this.channels.get(m.channel_id)?.guild_id === guildId
      ) {
        active.add(m.author_id);
      }
    }
    const out = this.membersOf(guildId).filter(
      (m) =>
        m.roles.every((r) => includeRoles.includes(r)) &&
        Date.parse(m.joined_at) < limit &&
        !active.has(m.user_id) &&
        m.user_id !== this.guilds.get(guildId)!.owner_id,
    );
    if (run && out.length) {
      for (const m of out) {
        this.leave(guildId, m.user_id);
      }
      this.writeAudit(guildId, actor, 21, null, {
        options: { delete_member_days: String(days), members_removed: String(out.length) },
      });
    }
    return out.length;
  }

  setMemberRole(actor: Actor, guildId: ID, userId: ID, roleId: ID, on: boolean): Member {
    const m = this.requireMember(guildId, userId);
    return this.editMember(actor, guildId, userId, {
      roles: on ? [...new Set([...m.roles, roleId])] : m.roles.filter((r) => r !== roleId),
    });
  }

  editMember(actor: Actor, guildId: ID, userId: ID, patch: Fields): Member {
    this.guild(actor, guildId);
    const old = this.requireMember(guildId, userId);
    const m = { ...old };
    const self = actor === userId;
    // Only the person can change this look. Our own page acts for all people.
    if (self) {
      for (const key of ["avatar", "banner"] as const) {
        if (patch[key] !== undefined) {
          m[key] = this.files.putImage(`member-${key}s`, `${guildId}-${userId}`, patch[key]);
        }
      }
      if (patch.bio !== undefined) {
        m.bio = patch.bio ? str(patch.bio, "bio", 0, 190) : null;
      }
    }

    if (patch.nick !== undefined) {
      if (patch.nick !== null) {
        str(patch.nick, "nick", 0, 32);
      }
      this.guild(actor, guildId, self ? P.CHANGE_NICKNAME : P.MANAGE_NICKNAMES);
      if (!self) {
        this.requireAboveMember(actor, m);
      }
      m.nick = patch.nick || null;
    }
    if (patch.roles != null) {
      if (!Array.isArray(patch.roles)) {
        throw invalidForm("roles", "LIST_TYPE_CONVERT", "Only iterables may be used in a ListType");
      }
      const next = [...new Set(patch.roles.map(String))];
      this.guild(actor, guildId, P.MANAGE_ROLES);
      for (const id of [
        ...next.filter((r) => !m.roles.includes(r)),
        ...m.roles.filter((r) => !next.includes(r)),
      ]) {
        const r = this.role(guildId, id);
        if (id === guildId) {
          throw unknown("Role", 10011);
        }
        if (isManaged(r)) {
          throw missingPermissions();
        }
        this.requireAboveRole(actor, r);
      }
      m.roles = next;
    }
    if (patch.communication_disabled_until !== undefined) {
      const until = patch.communication_disabled_until;
      const time = until === null ? 0 : readTime(until);
      if (Number.isNaN(time) || time > Date.now() + 28 * 86400_000 + 60_000) {
        throw invalidForm(
          "communication_disabled_until",
          "DATE_TIME_TYPE_PARSE",
          "Could not parse, or more than 28 days ahead.",
        );
      }
      this.guild(actor, guildId, P.MODERATE_MEMBERS);
      this.requireAboveMember(actor, m);
      if (until !== null && this.permissions(userId, guildId) & P.ADMINISTRATOR) {
        throw missingPermissions();
      }
      m.timeout_until = until === null ? null : new Date(time).toISOString();
    }
    const voice = this.#checkVoiceEdit(actor, guildId, userId, patch);
    voice?.();
    if (diff(old, m, ["nick", "roles", "timeout_until", "avatar", "banner", "bio"]).length) {
      this.members.set(`${guildId}:${userId}`, m);
      this.emitMember(m);
      this.writeAudit(guildId, actor, 24, userId, {
        changes: diff(
          { nick: old.nick, communication_disabled_until: old.timeout_until },
          { nick: m.nick, communication_disabled_until: m.timeout_until },
          ["nick", "communication_disabled_until"],
        ),
      });
      const names = (ids: ID[]) => ids.map((id) => ({ id, name: this.roles.get(id)?.name ?? "" }));
      const added = m.roles.filter((r) => !old.roles.includes(r));
      const removed = old.roles.filter((r) => !m.roles.includes(r));
      this.writeAudit(guildId, actor, 25, userId, {
        changes: [
          ...(added.length ? [{ key: "$add", new_value: names(added) }] : []),
          ...(removed.length ? [{ key: "$remove", new_value: names(removed) }] : []),
        ],
      });
      if (old.nick !== m.nick) {
        moderateName(this, guildId, userId);
      }
    }
    return this.member(guildId, userId)!;
  }
  emitMember(m: Member) {
    this.emit({
      t: "GUILD_MEMBER_UPDATE",
      guild_id: m.guild_id,
      d: { ...wire.member(this, m), guild_id: m.guild_id },
    });
  }

  // ---- Voice (who is where; voice.ts has the sound) ----
  #checkVoiceEdit(actor: Actor, guildId: ID, userId: ID, patch: Fields): (() => void) | null {
    if (patch.channel_id === undefined && patch.mute == null && patch.deaf == null) {
      return null;
    }
    const v = this.voice.get(`${guildId}:${userId}`);
    if (!v) {
      throw new ApiError(400, 40032, "Target user is not connected to voice.");
    }
    if (patch.mute != null) {
      this.guild(actor, guildId, P.MUTE_MEMBERS);
    }
    if (patch.deaf != null) {
      this.guild(actor, guildId, P.DEAFEN_MEMBERS);
    }
    if (patch.channel_id !== undefined) {
      this.guild(actor, guildId, P.MOVE_MEMBERS);
    }
    const to = patch.channel_id
      ? this.#voiceChannel(actor, guildId, String(patch.channel_id))
      : null;
    return () => {
      // First of all, because it also counts for a person who leaves voice now.
      const m = this.member(guildId, userId)!;
      this.members.set(`${guildId}:${userId}`, {
        ...m,
        mute: patch.mute ?? v.mute,
        deaf: patch.deaf ?? v.deaf,
      });
      if (patch.channel_id === null) {
        this.#endVoice(v);
        this.writeAudit(guildId, actor, 27, null, { options: { count: "1" } });
        return;
      }
      this.saveVoice({
        ...v,
        channel_id: to?.id ?? v.channel_id,
        mute: patch.mute ?? v.mute,
        deaf: patch.deaf ?? v.deaf,
      });
      if (to) {
        this.writeAudit(guildId, actor, 26, null, { options: { channel_id: to.id, count: "1" } });
      }
      this.writeAudit(guildId, actor, 24, userId, {
        changes: diff(v, { mute: patch.mute ?? v.mute, deaf: patch.deaf ?? v.deaf }, [
          "mute",
          "deaf",
        ]),
      });
    };
  }
  #voiceChannel(actor: Actor, guildId: ID, id: ID): Channel {
    const c = this.channel(actor, id, P.CONNECT);
    if (c.guild_id !== guildId || (c.type !== 2 && c.type !== 13)) {
      throw new ApiError(400, 50024, "Cannot execute action on this channel type");
    }
    return c;
  }
  saveVoice(v: VoiceState) {
    const old = this.voice.get(`${v.guild_id}:${v.user_id}`)?.channel_id;
    // In another channel, the right to speak starts again.
    if (old !== v.channel_id) {
      const c = this.channels.get(v.channel_id)!;
      v = {
        ...v,
        request_to_speak: null,
        suppress: c.type === 13 || !(this.permissions(v.user_id, v.guild_id, c) & P.SPEAK),
      };
    }
    this.voice.set(`${v.guild_id}:${v.user_id}`, v);
    this.emit({
      t: "VOICE_STATE_UPDATE",
      guild_id: v.guild_id,
      d: wire.voiceState(this, v, v.channel_id),
    });
    for (const id of new Set([old, v.channel_id])) {
      if (id) {
        this.#countVoice(v.guild_id, id);
      }
    }
  }
  /** A voice session starts with the first person and ends with the last. */
  #countVoice(guild_id: ID, id: ID) {
    const busy = [...this.voice.values()].some((v) => v.channel_id === id);
    if (busy === this.voiceStart.has(id)) {
      return;
    }
    if (busy) {
      this.voiceStart.set(id, Math.floor(Date.now() / 1000));
    } else {
      this.voiceStart.delete(id);
    }
    this.emit({
      t: "VOICE_CHANNEL_START_TIME_UPDATE",
      guild_id,
      channel_id: id,
      d: { id, guild_id, voice_start_time: this.voiceStart.get(id) ?? null },
    });
  }
  #endVoice(v: VoiceState) {
    this.voice.delete(`${v.guild_id}:${v.user_id}`);
    this.emit({ t: "VOICE_STATE_UPDATE", guild_id: v.guild_id, d: wire.voiceState(this, v, null) });
    this.#countVoice(v.guild_id, v.channel_id);
  }

  /** A user joins, moves, mutes themself, or leaves (channel_id null). */
  setVoice(userId: ID, guildId: ID, patch: Fields): VoiceState | null {
    this.guild(userId, guildId);
    const old = this.voice.get(`${guildId}:${userId}`);
    if (patch.channel_id === null) {
      if (old) {
        this.#endVoice(old);
      }
      return null;
    }
    const id = patch.channel_id === undefined ? old?.channel_id : String(patch.channel_id);
    if (!id) {
      throw new ApiError(400, 40032, "Target user is not connected to voice.");
    }
    if (id !== old?.channel_id) {
      const c = this.#voiceChannel(userId, guildId, id);
      const inside = [...this.voice.values()].filter((v) => v.channel_id === id).length;
      if (
        c.user_limit &&
        inside >= c.user_limit &&
        !(this.permissions(userId, guildId, c) & P.MOVE_MEMBERS)
      ) {
        throw new ApiError(403, 50013, "The voice channel is full.");
      }
    }
    // One user can be in one voice channel only, over all servers.
    if (!this.users.get(userId)!.bot) {
      for (const v of [...this.voice.values()]) {
        if (v.user_id === userId && v.guild_id !== guildId) {
          this.#endVoice(v);
        }
      }
    }
    const v: VoiceState = {
      guild_id: guildId,
      user_id: userId,
      channel_id: id,
      session_id: patch.session_id ?? old?.session_id ?? crypto.randomUUID().replaceAll("-", ""),
      mute: old?.mute ?? this.member(guildId, userId)?.mute ?? false,
      deaf: old?.deaf ?? this.member(guildId, userId)?.deaf ?? false,
      self_mute: patch.self_mute ?? old?.self_mute ?? false,
      self_deaf: patch.self_deaf ?? old?.self_deaf ?? false,
      self_video: patch.self_video ?? old?.self_video ?? false,
      self_stream: patch.self_stream ?? old?.self_stream ?? false,
      suppress: old?.suppress ?? false,
      request_to_speak: old?.request_to_speak ?? null,
    };
    this.saveVoice(v);
    return this.voice.get(`${guildId}:${userId}`)!;
  }
  voiceStateOf(actor: Actor, guildId: ID, userId: ID) {
    this.guild(actor, guildId);
    const v = this.voice.get(`${guildId}:${userId}`);
    if (!v) {
      throw unknown("Voice State", 10065);
    }
    return wire.voiceState(this, v, v.channel_id);
  }
  setVoiceStatus(actor: Actor, channelId: ID, status: unknown): void {
    const inside =
      !!actor &&
      this.voice.get(`${this.channels.get(channelId)?.guild_id}:${actor}`)?.channel_id ===
        channelId;
    const c = this.guildChannel(
      actor,
      channelId,
      P.SET_VOICE_CHANNEL_STATUS | (inside ? 0n : P.MANAGE_CHANNELS),
    );
    if (c.type !== 2) {
      throw new ApiError(400, 50024, "Cannot execute action on this channel type");
    }
    this.channels.set(c.id, { ...c, status: status ? str(status, "status", 0, 500) : null });
    this.emit({
      t: "VOICE_CHANNEL_STATUS_UPDATE",
      guild_id: c.guild_id,
      channel_id: c.id,
      d: { id: c.id, guild_id: c.guild_id, status: status || null },
    });
    this.writeAudit(c.guild_id, actor, status ? 192 : 193, c.id, {
      options: { ...(status ? { status: String(status) } : {}), channel_id: c.id },
    });
  }

  // ---- Messages ----
  #checkBody(b: NewMessage) {
    if (b.content != null && !["string", "number", "boolean"].includes(typeof b.content)) {
      throw invalidForm("content", "STRING_TYPE_CONVERT", "Could not interpret as string.");
    }
    const content = b.content == null ? "" : String(b.content);
    if (content.length > 2000) {
      throw invalidForm("content", "BASE_TYPE_MAX_LENGTH", "Must be 2000 or fewer in length.");
    }
    const isNew = (Number(b.flags) & V2) !== 0;
    if (isNew && (content || (Array.isArray(b.embeds) && b.embeds.length) || b.poll)) {
      throw invalidForm(
        content ? "content" : "embeds",
        "MESSAGE_CANNOT_USE_LEGACY_FIELDS_WITH_COMPONENTS_V2",
        `The '${content ? "content" : b.poll && !(Array.isArray(b.embeds) && b.embeds.length) ? "poll" : "embeds"}' field cannot be used when using MessageFlags.IS_COMPONENTS_V2`,
      );
    }
    return {
      content,
      embeds: checkEmbeds(b.embeds),
      components: checkComponents(b.components, isNew ? "new" : "old") as unknown[],
    };
  }

  mentions(content: string, b: NewMessage, guildId: ID | null, mayPingAll: boolean) {
    const am = b.allowed_mentions;
    if (Array.isArray(am?.parse)) {
      for (const [i, x] of am.parse.entries()) {
        oneOf(x, `allowed_mentions.parse.${i}`, ["users", "roles", "everyone"]);
      }
    }
    for (const k of ["users", "roles"] as const) {
      if (am?.parse?.includes?.(k) && am[k]?.length) {
        throw invalidForm(
          "allowed_mentions",
          "MESSAGE_ALLOWED_MENTIONS_PARSE_EXCLUSIVE",
          `parse:["${k}"] and ${k}: [ids...] are mutually exclusive.`,
        );
      }
    }
    const has = (list: unknown, x: string) => Array.isArray(list) && list.map(String).includes(x);
    const allowed = (kind: "users" | "roles", id: ID) =>
      !am || has(am.parse, kind) || has(am[kind], id);
    const ids = (re: RegExp) => [...new Set([...content.matchAll(re)].map((x) => x[1]!))];
    return {
      mention_ids: ids(/<@!?(\d+)>/g).filter((id) => this.users.has(id) && allowed("users", id)),
      mention_role_ids: ids(/<@&(\d+)>/g).filter(
        (id) => this.roles.get(id)?.guild_id === guildId && allowed("roles", id),
      ),
      mention_everyone:
        mayPingAll && /@(everyone|here)\b/.test(content) && (!am || has(am.parse, "everyone")),
    };
  }

  /** Puts the files of a message in storage. `attachments` in the body can give each file a description. */
  storeUploads(channelId: ID, uploads: Upload[], info: unknown): Attachment[] {
    if (uploads.length > 10) {
      throw new ApiError(400, 30015, "Maximum number of attachments in a message reached (10)");
    }
    const list: Fields[] = Array.isArray(info) ? info : [];
    return uploads.map((u, i) => {
      const about = list.find((x) => String(x?.id) === u.key) ?? list[i] ?? {};
      const filename =
        String(about.filename ?? u.filename)
          .split(/[/\\]/)
          .pop()!
          .replace(/[^\p{L}\p{N}._-]/gu, "_")
          .slice(0, 200) || "file";
      // Some libraries do not tell the type. The file name does.
      const type = (
        u.type && u.type !== "application/octet-stream" ? u.type : Bun.file(filename).type
      ).split(";")[0]!;
      const a: Attachment = {
        id: newId(),
        filename,
        size: u.bytes.length,
        content_type: type,
        ...imageSize(u.bytes),
        flags:
          about.is_spoiler === true || (about.is_spoiler == null && filename.startsWith("SPOILER_"))
            ? 8
            : 0,
        ...(about.description ? { description: String(about.description).slice(0, 1024) } : {}),
        ...(about.waveform
          ? { waveform: String(about.waveform), duration_secs: Number(about.duration_secs) || 0 }
          : {}),
      };
      this.files.put(`attachments/${channelId}/${a.id}`, a.content_type, u.bytes);
      return a;
    });
  }

  /** When each person last wrote or made a thread. A deleted message still counts. It is not saved, so a restart ends the wait. */
  slowUsed = new Map<string, number>();
  /** Slow mode counts messages and new threads apart. It never stops a bot. */
  slowMode(actor: ID, c: Channel, kind: "message" | "thread"): void {
    if (
      !c.rate_limit_per_user ||
      this.users.get(actor)?.bot !== false ||
      this.permissions(actor, c.guild_id, c) & P.BYPASS_SLOWMODE
    ) {
      return;
    }
    const wait =
      ((this.slowUsed.get(`${kind}:${c.id}:${actor}`) ?? 0) - Date.now()) / 1000 +
      c.rate_limit_per_user;
    if (wait > 0) {
      throw new ApiError(
        429,
        20016,
        "This action cannot be performed due to slowmode rate limit.",
        undefined,
        { retry_after: Math.ceil(wait * 1000) / 1000, global: false },
      );
    }
  }

  /** `id` is set for the first message of a forum post, which has the id of its thread. */
  /** A voice message is one sound with its wave, and nothing else. */
  #checkVoiceMessage(
    parts: { content: string; embeds: unknown[]; components: unknown[] },
    body: NewMessage,
    uploads: Upload[],
    perms: bigint,
  ): void {
    if (!(perms & P.SEND_VOICE_MESSAGES)) {
      throw new ApiError(403, 50173, "You cannot send voice messages in this channel.");
    }
    if (
      parts.content ||
      parts.embeds.length ||
      parts.components.length ||
      body.poll ||
      body.sticker_ids
    ) {
      throw new ApiError(400, 50159, "Voice messages do not support additional content.");
    }
    if (
      uploads.length !== 1 ||
      !/^audio\//.test(uploads[0]!.type || getMimeType(uploads[0]!.filename) || "")
    ) {
      throw new ApiError(400, 50160, "Voice messages must have a single audio attachment.");
    }
    const about = Array.isArray(body.attachments)
      ? (body.attachments[0] as Fields | undefined)
      : undefined;
    if (!about?.waveform || about.duration_secs == null) {
      throw new ApiError(400, 50161, "Voice messages must have supporting metadata.");
    }
  }
  createMessage(
    author: ID,
    channelId: ID,
    body: NewMessage,
    uploads: Upload[] = [],
    id?: ID,
  ): Message {
    const c = this.channel(author, channelId, P.SEND_MESSAGES);
    const perms = this.permissions(author, c.guild_id, c);
    if (c.thread?.locked && !(perms & P.MANAGE_THREADS)) {
      throw new ApiError(
        400,
        c.thread.archived ? 50083 : 160005,
        c.thread.archived ? "Thread is archived" : "Thread is locked",
      );
    }
    if (FORUMS.includes(c.type)) {
      throw new ApiError(400, 50008, "Cannot send messages in a non-text channel");
    }
    if (c.type === 4) {
      throw new ApiError(400, 50008, "Cannot send messages in a non-text channel");
    }
    if (c.type === 1) {
      const other = this.users.get(c.recipient_ids!.find((id) => id !== author)!)!;
      if (other.dms_open === false) {
        throw new ApiError(403, 50007, "Cannot send messages to this user");
      }
      if (
        !this.guildsOf(author).some((g) => this.member(g.id, other.id)) &&
        !this.apps.get(author)?.user_installs?.includes(other.id)
      ) {
        throw new ApiError(
          403,
          50278,
          "Cannot send messages to this user due to having no mutual guilds",
        );
      }
    }
    const tts = flag(body.tts, "tts");
    const parts = this.#checkBody(body);
    if (typeof body.nonce === "string" && body.nonce.length > 25) {
      throw invalidForm("nonce", "NONCE_TYPE_TOO_LONG", "Must be 25 or fewer characters long.");
    }
    const forward =
      Number(body.message_reference?.type) === 1
        ? this.#forward(author, body.message_reference!)
        : null;
    if (forward && (parts.content || parts.embeds.length || uploads.length)) {
      throw new ApiError(400, 160011, "Forward messages cannot have additional content");
    }
    const poll = body.poll ? newPoll(body.poll) : undefined;
    const sticker_ids = this.#stickers(author, c, body.sticker_ids);
    if (poll && !(perms & P.SEND_POLLS)) {
      throw missingPermissions();
    }
    if (
      !parts.content.trim() &&
      !parts.embeds.length &&
      !parts.components.length &&
      !uploads.length &&
      !poll &&
      !sticker_ids &&
      !forward
    ) {
      throw Number(body.flags) & V2
        ? new ApiError(400, 50035, "Invalid Form Body", {
            components: { _errors: [["Cannot send an empty message", 50006]] },
          })
        : new ApiError(400, 50006, "Cannot send an empty message");
    }
    if (uploads.length && !(perms & P.ATTACH_FILES)) {
      throw missingPermissions();
    }
    if (parts.embeds.length && !(perms & P.EMBED_LINKS)) {
      throw missingPermissions();
    }
    if (Number(body.flags) & 8192) {
      this.#checkVoiceMessage(parts, body, uploads, perms);
    }
    // A file that the message names must be there.
    if (
      Array.isArray(body.attachments) &&
      body.attachments.some(
        (a: any) =>
          !uploads.some((u, i) => u.key === String(a?.id) || i === Number(a?.id)) &&
          !a?.uploaded_filename,
      )
    ) {
      throw new ApiError(400, 50146, "Uploaded file not found.");
    }
    this.slowMode(author, c, "message");

    let gone = false;
    let replyTo: ID | null =
      !forward && body.message_reference?.message_id
        ? String(body.message_reference.message_id)
        : null;
    if (replyTo && !(perms & P.READ_MESSAGE_HISTORY)) {
      throw new ApiError(400, 160002, "Cannot reply without permission to read message history");
    }
    const target = replyTo ? this.messages.get(replyTo) : undefined;
    // A reply shows the other message, so it cannot point to a private one.
    if (replyTo && (target?.channel_id !== channelId || target.ephemeral_to)) {
      if (body.message_reference!.fail_if_not_exists !== false) {
        throw invalidForm(
          "message_reference",
          "MESSAGE_REFERENCE_UNKNOWN_MESSAGE",
          "Unknown message",
        );
      }
      replyTo = null;
      gone = true;
    }
    const mentions = this.mentions(parts.content, body, c.guild_id, !!(perms & P.MENTION_EVERYONE));
    if (replyTo) {
      const id = this.messages.get(replyTo)!.author_id;
      const am = body.allowed_mentions;
      if (
        this.users.has(id) &&
        (am ? am.replied_user === true : true) &&
        !mentions.mention_ids.includes(id)
      ) {
        mentions.mention_ids.push(id);
      }
    }
    const after = moderate(
      this,
      author,
      c,
      parts.content,
      mentions.mention_ids.length + mentions.mention_role_ids.length,
    );
    const attachments = this.storeUploads(channelId, uploads, body.attachments);
    const m = this.post(
      c,
      author,
      {
        ...parts,
        ...mentions,
        attachments,
        reply_to: replyTo,
        type: replyTo || gone ? 19 : 0,
        tts: tts && !!(perms & P.SEND_TTS_MESSAGES),
        flags: ((Number(body.flags) || 0) & MAY_SET) | (forward ? 16384 : 0),
        ...(poll ? { poll } : {}),
        ...(sticker_ids ? { sticker_ids } : {}),
        ...forward,
        ...(id ? { id } : {}),
      },
      body.nonce,
    );
    this.slowUsed.set(`message:${c.id}:${author}`, Date.now());
    after?.(m);
    return m;
  }
  #forward(author: ID, ref: Fields): Partial<Message> {
    const from = this.channel(author, String(ref.channel_id), P.READ_MESSAGE_HISTORY);
    const m = this.message(from.id, String(ref.message_id), author);
    if (![0, 19, 20, 23].includes(m.type) || m.poll || m.ephemeral_to) {
      throw new ApiError(400, 50021, "Cannot execute action on a system message");
    }
    const {
      type,
      content,
      mentions,
      mention_roles,
      attachments,
      embeds,
      timestamp,
      edited_timestamp,
      flags,
      components,
      sticker_items,
    } = wire.message(this, m);
    // A forward of a forward keeps the first copy.
    return {
      reference: {
        type: 1,
        channel_id: from.id,
        message_id: m.id,
        ...(from.guild_id ? { guild_id: from.guild_id } : {}),
      },
      snapshot: m.snapshot ?? {
        type,
        content,
        mentions,
        mention_roles,
        attachments,
        embeds,
        timestamp,
        edited_timestamp,
        flags,
        components,
        ...(sticker_items ? { sticker_items } : {}),
      },
    };
  }
  #stickers(author: ID, c: Channel, ids: unknown): ID[] | undefined {
    if (ids == null || (Array.isArray(ids) && !ids.length)) {
      return undefined;
    }
    if (!Array.isArray(ids) || ids.length > 3) {
      throw invalidForm("sticker_ids", "BASE_TYPE_MAX_LENGTH", "Must be 3 or fewer in length.");
    }
    return ids.map(String).map((id) => {
      const st = this.stickers.get(id);
      if (!st && !wire.packSticker(id)) {
        throw new ApiError(400, 50081, "Cannot use this sticker");
      }
      if (
        st &&
        st.guild_id !== c.guild_id &&
        (!this.member(st.guild_id, author) ||
          !(this.permissions(author, c.guild_id, c) & P.USE_EXTERNAL_STICKERS))
      ) {
        throw new ApiError(400, 50081, "Cannot use this sticker");
      }
      return id;
    });
  }

  /** A message from a command, a button or a webhook. It needs no permission in the channel. `empty` lets a "thinking" message pass. */
  postAs(
    author: ID,
    channelId: ID,
    body: NewMessage,
    uploads: Upload[],
    extra: Partial<Message>,
    empty = false,
    mayPingAll = false,
  ): Message {
    const c = this.channels.get(channelId);
    if (!c) {
      throw unknown("Channel", 10003);
    }
    const parts = this.#checkBody(body);
    const poll = body.poll ? newPoll(body.poll) : undefined;
    if (
      !empty &&
      !poll &&
      !parts.content.trim() &&
      !parts.embeds.length &&
      !parts.components.length &&
      !uploads.length
    ) {
      throw new ApiError(400, 50006, "Cannot send an empty message");
    }
    const mentions = this.mentions(
      parts.content,
      body,
      c.guild_id,
      mayPingAll || !!(this.permissions(author, c.guild_id, c) & P.MENTION_EVERYONE),
    );
    return this.post(c, author, {
      ...parts,
      ...mentions,
      attachments: this.storeUploads(channelId, uploads, body.attachments),
      tts: body.tts === true,
      ...(poll ? { poll } : {}),
      ...extra,
      flags: (extra.flags ?? 0) | ((Number(body.flags) || 0) & (4 | 4096 | V2)),
    });
  }
  /** Changes a message with no permission check. */
  rewrite(m: Message, body: NewMessage, uploads: Upload[] = []): Message {
    return this.#rewrite(this.channels.get(m.channel_id)!, this.messages.get(m.id)!, body, uploads);
  }
  removeMessage(m: Message): void {
    this.dropMessages(this.channels.get(m.channel_id)!, [m]);
  }
  /** Files that a person gives to a command or a form. */
  storeFiles(channelId: ID, uploads: Upload[]): Attachment[] {
    return this.storeUploads(channelId, uploads, null);
  }

  /** Saves and announces a message, with no checks. */
  post(c: Channel, author: ID, fields: Partial<Message>, nonce?: unknown): Message {
    const place =
      c.thread && !fields.ephemeral_to ? noteThreadPost(this, c, author, fields.type ?? 0) : {};
    const m: Message = {
      id: newId(),
      channel_id: c.id,
      author_id: author,
      content: "",
      timestamp: new Date().toISOString(),
      edited_timestamp: null,
      embeds: [],
      components: [],
      reply_to: null,
      flags: 0,
      mention_ids: [],
      mention_role_ids: [],
      mention_everyone: false,
      reactions: [],
      type: 0,
      ...place,
      ...fields,
    };
    this.messages.set(m.id, m);
    if (!m.ephemeral_to) {
      this.channels.set(c.id, { ...this.channels.get(c.id)!, last_message_id: m.id });
    }
    this.emitMessage("MESSAGE_CREATE", m, c, nonce != null ? { nonce } : {});
    return m;
  }

  editMessage(actor: ID, channelId: ID, id: ID, body: NewMessage, uploads: Upload[] = []): Message {
    const c = this.channel(actor, channelId);
    const old = this.message(channelId, id);
    if (old.author_id !== actor) {
      // Someone who manages messages can hide the embeds of other people, and nothing else.
      if (
        Object.keys(body).every((k) => k === "flags") &&
        this.permissions(actor, c.guild_id, c) & P.MANAGE_MESSAGES
      ) {
        return this.saveEdit(c, { ...old, flags: (old.flags & ~4) | (Number(body.flags) & 4) });
      }
      throw new ApiError(403, 50005, "Cannot edit a message authored by another user");
    }
    if (old.flags & 8192 && Object.keys(body).some((k) => k !== "flags")) {
      throw new ApiError(400, 50162, "Voice messages cannot be edited.");
    }
    if (old.poll && !old.poll.finalized) {
      throw new ApiError(400, 520003, "Cannot edit a poll message");
    }
    const text = body.content == null ? "" : String(body.content);
    const after = text && moderate(this, actor, c, text, new Set(text.match(/<@[!&]?\d+>/g)).size);
    const m = this.#rewrite(c, old, body, uploads);
    if (after) {
      after(m);
    }
    if (m.flags & 1) {
      syncCopies(this, m);
    }
    return m;
  }
  #rewrite(c: Channel, old: Message, body: NewMessage, uploads: Upload[]): Message {
    const channelId = c.id;
    // New style components cannot be turned off again. 128 is "thinking", which ends with the first change.
    const flags =
      (body.flags != null
        ? (Number(body.flags) || 0) & (old.flags & 128 ? MAY_SET : 4 | V2)
        : old.flags & ~128) |
      (old.flags & (1 | 2 | 64 | V2));
    const parts = this.#checkBody({
      content: old.content,
      embeds: old.embeds,
      components: old.components,
      ...body,
      flags,
    });
    const listed = Array.isArray(body.attachments)
      ? body.attachments.map((a: Fields) => String(a?.id))
      : null;
    const kept = (old.attachments ?? [])
      .filter((a) => !listed || listed.includes(a.id))
      .map((a) => {
        const x = Array.isArray(body.attachments)
          ? (body.attachments.find((y: Fields) => String(y?.id) === a.id) as Fields | undefined)
          : undefined;
        return {
          ...a,
          ...(x?.description !== undefined
            ? { description: x.description ? String(x.description).slice(0, 1024) : undefined }
            : {}),
          ...(typeof x?.is_spoiler === "boolean"
            ? { flags: ((a.flags ?? 0) & ~8) | (x.is_spoiler ? 8 : 0) }
            : {}),
        };
      });
    if (
      !parts.content.trim() &&
      !parts.embeds.length &&
      !parts.components.length &&
      !kept.length &&
      !uploads.length &&
      !old.poll &&
      !old.sticker_ids
    ) {
      throw new ApiError(400, 50006, "Cannot send an empty message");
    }
    const added = this.storeUploads(
      channelId,
      uploads,
      Array.isArray(body.attachments)
        ? body.attachments.filter((a: Fields) => !kept.some((k) => k.id === String(a?.id)))
        : null,
    );
    for (const a of old.attachments ?? []) {
      if (!kept.some((k) => k.id === a.id)) {
        this.files.delete(`attachments/${channelId}/${a.id}`);
      }
    }
    const mayPingAll =
      !!old.webhook_author ||
      !!(this.permissions(old.author_id, c.guild_id, c) & P.MENTION_EVERYONE);
    const mentions = this.mentions(parts.content, body, c.guild_id, mayPingAll);
    // An edit does not undo the ping of the person who got the reply.
    const replied = old.reply_to && this.messages.get(old.reply_to)?.author_id;
    if (replied && old.mention_ids.includes(replied) && !mentions.mention_ids.includes(replied)) {
      mentions.mention_ids.push(replied);
    }
    return this.saveEdit(c, {
      ...old,
      ...parts,
      ...mentions,
      attachments: [...kept, ...added],
      edited_timestamp: old.flags & 128 ? null : new Date().toISOString(),
      flags,
    });
  }
  saveEdit(c: Channel, m: Message): Message {
    this.messages.set(m.id, m);
    this.emitMessage("MESSAGE_UPDATE", m, c);
    return m;
  }

  emitMessage(t: string, m: Message, c: Channel, more: object = {}) {
    const author = c.guild_id && this.member(c.guild_id, m.author_id);
    const { user: _, ...memberPart } = author ? wire.member(this, author) : { user: null };
    this.emit({
      t,
      guild_id: c.guild_id,
      channel_id: c.id,
      ...(m.ephemeral_to ? { only_user: m.ephemeral_to } : {}),
      d: {
        ...wire.message(this, m),
        ...(c.guild_id ? { guild_id: c.guild_id } : {}),
        channel_type: c.type,
        ...(author ? { member: memberPart } : {}),
        ...more,
      },
    });
  }

  forget(m: Message) {
    this.messages.delete(m.id);
    for (const a of m.attachments ?? []) {
      this.files.delete(`attachments/${m.channel_id}/${a.id}`);
    }
  }
  place(c: Channel) {
    return { channel_id: c.id, ...(c.guild_id ? { guild_id: c.guild_id } : {}) };
  }
  dropMessages(c: Channel, list: Message[]) {
    for (const m of list) {
      this.forget(m);
    }
    const t = this.channels.get(c.id);
    if (t?.thread) {
      this.channels.set(c.id, {
        ...t,
        thread: { ...t.thread, message_count: Math.max(0, t.thread.message_count - list.length) },
      });
    }
    if (list.length === 1) {
      this.emit({
        t: "MESSAGE_DELETE",
        guild_id: c.guild_id,
        channel_id: c.id,
        ...(list[0]!.ephemeral_to ? { only_user: list[0]!.ephemeral_to } : {}),
        d: { id: list[0]!.id, ...this.place(c) },
      });
    } else {
      this.emit({
        t: "MESSAGE_DELETE_BULK",
        guild_id: c.guild_id,
        channel_id: c.id,
        d: { ids: list.map((m) => m.id), ...this.place(c) },
      });
    }
  }

  deleteMessage(actor: Actor, channelId: ID, id: ID): void {
    const c = this.channel(actor, channelId);
    const m = this.message(channelId, id);
    if (m.author_id !== actor) {
      this.channel(actor, channelId, P.MANAGE_MESSAGES);
    }
    this.dropMessages(c, [m]);
    if (m.flags & 1) {
      syncCopies(this, m, true);
    }
    if (m.author_id !== actor && c.guild_id) {
      this.writeAudit(c.guild_id, actor, 72, m.author_id, {
        options: { channel_id: c.id, count: "1" },
      });
    }
  }

  bulkDelete(actor: Actor, channelId: ID, ids: unknown): void {
    const c = this.guildChannel(actor, channelId, P.MANAGE_MESSAGES);
    if (ids == null) {
      throw required("messages");
    }
    if (Array.isArray(ids) && new Set(ids.map(String)).size < ids.length) {
      const seen = new Set<string>();
      const twice = {
        _errors: [
          {
            code: "SET_TYPE_ALREADY_CONTAINS_VALUE",
            message: "The set already contains this value",
          },
        ],
      };
      throw new ApiError(400, 50035, "Invalid Form Body", {
        messages: Object.fromEntries(
          ids.flatMap((x, i) => (seen.size === seen.add(String(x)).size ? [[i, twice]] : [])),
        ),
      });
    }
    if (
      !Array.isArray(ids) ||
      ids.length < 2 ||
      ids.length > 100 ||
      !ids.every((x) => /^\d{1,20}$/.test(String(x)))
    ) {
      throw invalidForm("messages", "BASE_TYPE_BAD_LENGTH", "Must be between 2 and 100 in length.");
    }
    const limit = BigInt(Date.now() - TWO_WEEKS - 1420070400000) << 22n;
    if (ids.some((id) => BigInt(id) < limit)) {
      throw new ApiError(
        400,
        50034,
        "You can only bulk delete messages that are under 14 days old.",
      );
    }
    const found = ids
      .map((id) => this.messages.get(String(id)))
      .filter((m): m is Message => m?.channel_id === channelId && !m.ephemeral_to);
    if (!found.length) {
      return;
    }
    this.dropMessages(c, found);
    this.writeAudit(c.guild_id, actor, 73, channelId, { options: { count: String(found.length) } });
  }

  pin(actor: Actor, channelId: ID, id: ID, on: boolean): void {
    const c = this.channel(actor, channelId);
    if (
      c.guild_id &&
      !(this.permissions(actor, c.guild_id, c) & (P.PIN_MESSAGES | P.MANAGE_MESSAGES))
    ) {
      throw missingPermissions();
    }
    const m = this.message(channelId, id);
    if (on && ![0, 19, 20, 23].includes(m.type)) {
      throw new ApiError(403, 50021, "Cannot execute action on a system message");
    }
    if (!!m.pinned_at === on) {
      return;
    }
    if (on && this.pins(channelId).length >= 250) {
      throw new ApiError(400, 30003, "Maximum number of pins reached for the channel (250)");
    }
    const pinned_at = on ? new Date().toISOString() : null;
    this.saveEdit(c, { ...m, pinned_at });
    const last = this.pins(channelId)[0]?.pinned_at ?? null;
    this.channels.set(channelId, { ...this.channels.get(channelId)!, last_pin_timestamp: last });
    this.emit({
      t: "CHANNEL_PINS_UPDATE",
      guild_id: c.guild_id,
      channel_id: channelId,
      d: { ...this.place(c), last_pin_timestamp: last },
    });
    if (c.guild_id) {
      this.writeAudit(c.guild_id, actor, on ? 74 : 75, m.author_id, {
        options: { channel_id: channelId, message_id: id },
      });
    }
    if (on) {
      this.post(c, actor ?? this.guilds.get(c.guild_id!)!.owner_id, { type: 6, reply_to: id });
    }
  }
  pins(channelId: ID): Message[] {
    return [...this.messages.values()]
      .filter((m) => m.channel_id === channelId && m.pinned_at)
      .sort((a, b) => b.pinned_at!.localeCompare(a.pinned_at!));
  }

  history(
    actor: Actor,
    channelId: ID,
    q: { limit?: number; before?: ID; after?: ID; around?: ID } = {},
  ): Message[] {
    const c = this.channel(actor, channelId);
    const limit = q.limit ?? 50;
    if (!(this.permissions(actor, c.guild_id, c) & P.READ_MESSAGE_HISTORY)) {
      return [];
    }
    let list = [...this.messages.values()].filter(
      (m) => m.channel_id === channelId && (!m.ephemeral_to || m.ephemeral_to === actor),
    );
    if (q.around) {
      const at = list.findIndex((m) => BigInt(m.id) >= BigInt(q.around!));
      const start = Math.max(0, (at < 0 ? list.length : at) - (limit >> 1));
      return list.slice(start, start + limit).reverse();
    }
    if (q.before) {
      list = list.filter((m) => BigInt(m.id) < BigInt(q.before!));
    }
    if (q.after) {
      list = list.filter((m) => BigInt(m.id) > BigInt(q.after!));
    }
    return (q.after ? list.slice(0, limit) : list.slice(-limit)).reverse();
  }

  // ---- Reactions ----
  react(
    actor: ID,
    channelId: ID,
    messageId: ID,
    emoji: string,
    on: boolean,
    target: ID = actor,
  ): void {
    const c = this.channel(
      actor,
      channelId,
      on || target === actor ? P.READ_MESSAGE_HISTORY : P.MANAGE_MESSAGES,
    );
    const m = this.message(channelId, messageId);
    emoji = this.checkEmoji(emoji, on ? actor : SYSTEM, m);
    const old = m.reactions.find((r) => r.emoji === emoji);
    if (on && !old) {
      this.channel(actor, channelId, P.ADD_REACTIONS);
      if (m.reactions.length >= 20) {
        throw new ApiError(400, 30010, "Maximum number of reactions reached (20)");
      }
    }
    if (on === !!old?.user_ids.includes(target)) {
      return;
    }
    const reactions = on
      ? old
        ? m.reactions.map((r) => (r === old ? { ...r, user_ids: [...r.user_ids, target] } : r))
        : [...m.reactions, { emoji, user_ids: [target] }]
      : m.reactions
          .map((r) => (r === old ? { ...r, user_ids: r.user_ids.filter((u) => u !== target) } : r))
          .filter((r) => r.user_ids.length);
    this.messages.set(m.id, { ...m, reactions });
    const who = c.guild_id && this.member(c.guild_id, target);
    this.emit({
      t: on ? "MESSAGE_REACTION_ADD" : "MESSAGE_REACTION_REMOVE",
      guild_id: c.guild_id,
      channel_id: c.id,
      d: {
        user_id: target,
        message_id: m.id,
        ...this.place(c),
        emoji: wire.emoji(this, emoji),
        burst: false,
        type: 0,
        ...(on
          ? { message_author_id: m.author_id, ...(who ? { member: wire.member(this, who) } : {}) }
          : {}),
      },
    });
  }
  /** Gives the form that we store: the emoji itself, or name:id for an emoji of a server or a bot. */
  checkEmoji(emoji: string, actor: Actor, m: Message): string {
    const own = /^(?:a:)?\w+:(\d+)$/.exec(emoji)?.[1];
    if (own) {
      return (
        m.reactions.find((r) => r.emoji.endsWith(`:${own}`))?.emoji ?? findEmoji(this, actor, own)
      );
    }
    if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(emoji)) {
      throw new ApiError(400, 10014, "Unknown Emoji");
    }
    return emoji;
  }
  reactors(actor: Actor, channelId: ID, messageId: ID, emoji: string): User[] {
    this.channel(actor, channelId, P.READ_MESSAGE_HISTORY);
    const m = this.message(channelId, messageId);
    const key = this.checkEmoji(emoji, SYSTEM, m);
    return (m.reactions.find((r) => r.emoji === key)?.user_ids ?? []).map(
      (id) => this.users.get(id)!,
    );
  }
  /** Removes all reactions, or all reactions with one emoji. */
  clearReactions(actor: Actor, channelId: ID, messageId: ID, emoji?: string): void {
    const c = this.guildChannel(actor, channelId, P.MANAGE_MESSAGES);
    const m = this.message(channelId, messageId);
    if (emoji) {
      emoji = this.checkEmoji(emoji, SYSTEM, m);
    }
    this.messages.set(m.id, {
      ...m,
      reactions: emoji ? m.reactions.filter((r) => r.emoji !== emoji) : [],
    });
    this.emit({
      t: emoji ? "MESSAGE_REACTION_REMOVE_EMOJI" : "MESSAGE_REACTION_REMOVE_ALL",
      guild_id: c.guild_id,
      channel_id: c.id,
      d: {
        message_id: m.id,
        ...this.place(c),
        ...(emoji ? { emoji: wire.emoji(this, emoji) } : {}),
      },
    });
  }

  typing(actor: ID, channelId: ID): void {
    const c = this.channel(actor, channelId, P.SEND_MESSAGES);
    const m = c.guild_id && this.member(c.guild_id, actor);
    this.emit({
      t: "TYPING_START",
      guild_id: c.guild_id,
      channel_id: c.id,
      d: {
        ...this.place(c),
        user_id: actor,
        timestamp: Math.floor(Date.now() / 1000),
        ...(m ? { member: wire.member(this, m) } : {}),
      },
    });
  }

  /** Things that happen with time. The server calls this again and again. */
  tick(now = Date.now()): void {
    for (const [id, p] of [...this.presences]) {
      if (p.until && p.until <= now) {
        this.setPresence(id, { status: "online" });
      }
    }
    archiveOld(this, now);
    endPolls(this, now);
    endInvites(this, now);
    runEvents(this, now);
    endStages(this, now);
    runSubscriptions(this, now);
    endLobbies(this, now);
  }

  auditLog(
    actor: Actor,
    guildId: ID,
    q: {
      limit: number;
      user_id?: ID;
      target_id?: ID;
      action_type?: number;
      before?: ID;
      after?: ID;
    },
  ) {
    this.guild(actor, guildId, P.VIEW_AUDIT_LOG);
    const list = [...this.audit.values()].filter(
      (e) =>
        e.guild_id === guildId &&
        (!q.user_id || e.user_id === q.user_id) &&
        (!q.target_id || e.target_id === q.target_id) &&
        (q.action_type === undefined || e.action_type === q.action_type) &&
        (!q.before || BigInt(e.id) < BigInt(q.before)) &&
        (!q.after || BigInt(e.id) > BigInt(q.after)),
    );
    const entries = q.after ? list.slice(0, q.limit) : list.slice(-q.limit).reverse();
    const people = new Set(entries.flatMap((e) => [e.user_id, e.target_id]));
    return {
      audit_log_entries: entries.map(wire.auditEntry),
      users: [...people].flatMap((id) =>
        id && this.users.has(id) ? [wire.user(this.users.get(id)!)] : [],
      ),
      integrations: [],
      webhooks: [...this.webhooks.values()]
        .filter((h) => people.has(h.id))
        .map((h) => {
          const { token: _, url: __, ...safe } = webhook(this, h, actor) as Record<string, unknown>;
          return safe;
        }),
      guild_scheduled_events: [...this.events.values()]
        .filter((e) => people.has(e.id))
        .map((e) => scheduledEvent(this, e)),
      threads: this.threadsOf(guildId)
        .filter((t) => people.has(t.id))
        .map((t) => wire.channel(this, t)),
      application_commands: [],
      auto_moderation_rules: [],
    };
  }

  // ---- First-run data ----
  seed(): void {
    this.atomic(() => this.#seed());
  }
  #seed(): void {
    const you = this.createUser("you", { global_name: "You", avatar: newFace() });
    const g = this.createGuild("Test Server", you.id);
    this.createChannel(g.id, "bot-commands", {
      parent_id: this.channels.get(g.system_channel_id!)!.parent_id,
    });
    this.createRole(g.id, "Member", { color: 0x2ecc71, permissions: DEFAULT_EVERYONE.toString() });
    // A new role goes below the older ones, so Moderator moves to the top.
    const mod = this.createRole(g.id, "Moderator", {
      color: 0x3498db,
      hoist: true,
      permissions: (
        DEFAULT_EVERYONE |
        P.KICK_MEMBERS |
        P.BAN_MEMBERS |
        P.MODERATE_MEMBERS |
        P.MANAGE_MESSAGES |
        P.MANAGE_NICKNAMES |
        P.MUTE_MEMBERS |
        P.MOVE_MEMBERS
      ).toString(),
    });
    this.moveRoles(SYSTEM, g.id, [{ id: mod.id, position: 2 }]);
    for (const name of ["alice", "bob", "charlie"]) {
      this.join(g.id, this.createUser(name, { avatar: newFace() }).id);
    }
    const alice = [...this.users.values()].find((u) => u.username === "alice")!;
    this.setMemberRole(SYSTEM, g.id, alice.id, mod.id, true);
    this.audit.clear();
  }

  /** Goes back to first-run data. Known bots stay and rejoin the first server. */
  reset(): void {
    this.atomic(() => this.#reset());
  }
  #reset(): void {
    const bots = [...this.apps.values()].map((a) => ({ app: a, user: this.users.get(a.id)! }));
    for (const { app } of bots) {
      for (const g of this.guildsOf(app.id)) {
        this.emit({ t: "GUILD_DELETE", guild_id: g.id, only_app: app.id, d: { id: g.id } });
      }
    }
    for (const t of [
      this.users,
      this.guilds,
      this.roles,
      this.channels,
      this.members,
      this.bans,
      this.messages,
      this.audit,
      this.threadMembers,
      this.emojis,
      this.stickers,
      this.webhooks,
      this.invites,
      this.templates,
      this.events,
      this.rules,
      this.requests,
      this.sounds,
      this.entitlements,
      this.subscriptions,
      this.logins,
      this.links,
      this.lobbies,
    ]) {
      t.clear();
    }
    for (const [id] of [...this.presences]) {
      if (!bots.some((b) => b.app.id === id)) {
        this.presences.delete(id);
      }
    }
    this.voice.clear();
    this.stages.clear();
    this.quietEvents.clear();
    this.voiceStart.clear();
    this.activities.clear();
    this.files.clear();
    for (const { user } of bots) {
      this.users.set(user.id, { ...user, avatar: null });
    }
    this.seed();
    const first = this.guilds.values().next().value!;
    for (const { user } of bots) {
      this.join(first.id, user.id);
    }
  }
}
