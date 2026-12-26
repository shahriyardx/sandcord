import type { Database } from "bun:sqlite";
import { newId } from "./ids.ts";
import { ALL, computePermissions, DEFAULT_EVERYONE, isAbove, P } from "./permissions.ts";
import { Table } from "./store.ts";
import {
  ApiError, type App, type Ban, type Channel, type Guild, type ID, type Member, type Message, type Role,
  type User, type WorldEvent,
} from "./types.ts";
import * as wire from "./wire.ts";

/** Who does an action. SYSTEM skips the permission checks; the admin page uses it. */
export const SYSTEM = null;
export type Actor = ID | null;

export interface NewMessage {
  content?: unknown; embeds?: unknown; components?: unknown; flags?: unknown;
  message_reference?: { message_id?: unknown; fail_if_not_exists?: unknown } | null;
  allowed_mentions?: { parse?: string[]; users?: string[]; roles?: string[] } | null;
}

const unknown = (what: string, code: number) => new ApiError(404, code, `Unknown ${what}`);
const missingAccess = () => new ApiError(403, 50001, "Missing Access");
const missingPermissions = () => new ApiError(403, 50013, "Missing Permissions");
export const invalidForm = (path: string, code: string, message: string) => {
  let errors: any = { _errors: [{ code, message }] };
  for (const key of path.split(".").reverse()) errors = { [key]: errors };
  return new ApiError(400, 50035, "Invalid Form Body", errors);
};

/** The fake Discord: all data and all rules. It knows nothing about HTTP or WebSockets. */
export class World {
  users: Table<User>; apps: Table<App>; guilds: Table<Guild>; roles: Table<Role>;
  channels: Table<Channel>; members: Table<Member>; bans: Table<Ban>; messages: Table<Message>;
  #listeners = new Set<(e: WorldEvent) => void>();

  constructor(db: Database) {
    this.users = new Table(db, "user"); this.apps = new Table(db, "app");
    this.guilds = new Table(db, "guild"); this.roles = new Table(db, "role");
    this.channels = new Table(db, "channel"); this.members = new Table(db, "member");
    this.bans = new Table(db, "ban"); this.messages = new Table(db, "message");
    if (this.guilds.size === 0) this.seed();
  }

  onEvent(fn: (e: WorldEvent) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }
  #emit(e: WorldEvent) { for (const fn of this.#listeners) fn(e); }

  // ---- Reading ----
  member(guildId: ID, userId: ID) { return this.members.get(`${guildId}:${userId}`); }
  membersOf(guildId: ID) { return [...this.members.values()].filter((m) => m.guild_id === guildId); }
  rolesOf(guildId: ID) { return [...this.roles.values()].filter((r) => r.guild_id === guildId); }
  channelsOf(guildId: ID) { return [...this.channels.values()].filter((c) => c.guild_id === guildId); }
  guildsOf(userId: ID) { return [...this.guilds.values()].filter((g) => this.member(g.id, userId)); }

  permissions(actor: Actor, guildId: ID, channel?: Channel): bigint {
    if (actor === SYSTEM) return ALL;
    const m = this.member(guildId, actor);
    return m ? computePermissions(this.guilds.get(guildId)!, this.rolesOf(guildId), m, channel) : 0n;
  }

  /** Finds a server that the actor is in, and checks a permission. */
  guild(actor: Actor, id: ID, perm = 0n): Guild {
    const g = this.guilds.get(id);
    if (!g) throw unknown("Guild", 10004);
    if (actor !== SYSTEM && !this.member(id, actor)) throw missingAccess();
    if ((this.permissions(actor, id) & perm) !== perm) throw missingPermissions();
    return g;
  }
  channel(actor: Actor, id: ID, perm = 0n): Channel {
    const c = this.channels.get(id);
    if (!c) throw unknown("Channel", 10003);
    const perms = this.permissions(actor, c.guild_id, c);
    if (!(perms & P.VIEW_CHANNEL)) throw missingAccess();
    if ((perms & perm) !== perm) throw missingPermissions();
    return c;
  }
  requireMember(guildId: ID, userId: ID): Member {
    const m = this.member(guildId, userId);
    if (!m) throw this.users.has(userId) ? unknown("Member", 10007) : unknown("User", 10013);
    return m;
  }
  message(channelId: ID, id: ID): Message {
    const m = this.messages.get(id);
    if (!m || m.channel_id !== channelId) throw unknown("Message", 10008);
    return m;
  }

  // ---- Role order rules ----
  #topRole(m: Member): Role {
    return this.rolesOf(m.guild_id).filter((r) => r.id === m.guild_id || m.roles.includes(r.id))
      .reduce((a, b) => (isAbove(b, a) ? b : a));
  }
  #requireAboveRole(actor: Actor, role: Role) {
    if (actor === SYSTEM || this.guilds.get(role.guild_id)!.owner_id === actor) return;
    if (!isAbove(this.#topRole(this.member(role.guild_id, actor)!), role)) throw missingPermissions();
  }
  #requireAboveMember(actor: Actor, target: Member) {
    if (actor === SYSTEM) return;
    if (this.guilds.get(target.guild_id)!.owner_id === target.user_id) throw missingPermissions();
    this.#requireAboveRole(actor, this.#topRole(target));
  }

  // ---- Users and bots ----
  createUser(username: string, opts: Partial<User> = {}): User {
    const u: User = { id: newId(), username, global_name: null, avatar: null, bot: false, ...opts };
    if (this.users.has(u.id)) throw invalidForm("id", "ID_TAKEN", "This id is already in use.");
    this.users.set(u.id, u);
    return u;
  }

  /** Finds the bot, or makes it and adds it to the first server. */
  ensureApp(id: ID): App {
    const old = this.apps.get(id);
    if (old) return old;
    if (this.users.has(id)) throw new ApiError(401, 0, "401: Unauthorized");
    this.createUser(`bot-${id.slice(-4)}`, { id, bot: true });
    const app: App = { id, privileged_intents: (1 << 1) | (1 << 8) | (1 << 15), commands: [] };
    this.apps.set(id, app);
    const first = this.guilds.values().next().value;
    if (first) this.join(first.id, id);
    return app;
  }

  // ---- Servers, roles, channels ----
  createGuild(name: string, ownerId: ID, id = newId()): Guild {
    if (this.guilds.has(id)) throw invalidForm("id", "ID_TAKEN", "This id is already in use.");
    const g: Guild = { id, name, owner_id: ownerId, system_channel_id: null };
    this.guilds.set(id, g);
    this.roles.set(id, {
      id, guild_id: id, name: "@everyone", color: 0, hoist: false, mentionable: false,
      permissions: DEFAULT_EVERYONE.toString(), position: 0, bot_id: null,
    });
    this.join(id, ownerId);
    g.system_channel_id = this.createChannel(id, "general").id;
    this.guilds.set(id, g);
    return g;
  }

  createRole(guildId: ID, name: string, opts: Partial<Role> = {}): Role {
    // A new role goes to position 1, just above @everyone, as on Discord.
    for (const old of this.rolesOf(guildId)) if (old.position > 0) this.#moveRole(old, old.position + 1);
    const r: Role = {
      id: newId(), guild_id: guildId, name, color: 0, hoist: false, mentionable: false,
      permissions: "0", position: 1, bot_id: null, ...opts,
    };
    this.roles.set(r.id, r);
    this.#emit({ t: "GUILD_ROLE_CREATE", guild_id: guildId, d: { guild_id: guildId, role: wire.role(r) } });
    return r;
  }

  #moveRole(r: Role, position: number) {
    const moved = { ...r, position };
    this.roles.set(r.id, moved);
    this.#emit({ t: "GUILD_ROLE_UPDATE", guild_id: r.guild_id, d: { guild_id: r.guild_id, role: wire.role(moved) } });
  }

  createChannel(guildId: ID, name: string, opts: Partial<Channel> = {}): Channel {
    const c: Channel = {
      id: newId(), guild_id: guildId, type: 0, name, topic: null, position: this.channelsOf(guildId).length,
      parent_id: null, overwrites: [], last_message_id: null, ...opts,
    };
    this.channels.set(c.id, c);
    this.#emit({ t: "CHANNEL_CREATE", guild_id: guildId, channel_id: c.id, d: wire.channel(c) });
    return c;
  }

  // ---- Members ----
  join(guildId: ID, userId: ID): Member {
    const g = this.guild(SYSTEM, guildId);
    const u = this.users.get(userId);
    if (!u) throw unknown("User", 10013);
    if (this.member(guildId, userId)) throw invalidForm("user_id", "ALREADY_MEMBER", "This user is already in the server.");
    if (this.bans.has(`${guildId}:${userId}`)) throw new ApiError(403, 40007, "The user is banned from this guild.");
    const m: Member = {
      guild_id: g.id, user_id: userId, nick: null, roles: [], joined_at: new Date().toISOString(), timeout_until: null,
    };
    if (u.bot) m.roles.push(this.createRole(guildId, u.username, {
      permissions: (ALL & ~P.ADMINISTRATOR).toString(), bot_id: userId,
    }).id);
    this.members.set(`${guildId}:${userId}`, m);
    if (u.bot) this.#emit({ t: "GUILD_CREATE", guild_id: guildId, only_app: userId, d: { id: guildId } });
    this.#emit({ t: "GUILD_MEMBER_ADD", guild_id: guildId, d: { ...wire.member(this, m), guild_id: guildId } });
    return m;
  }

  leave(guildId: ID, userId: ID): void {
    const m = this.requireMember(guildId, userId);
    if (this.guilds.get(guildId)!.owner_id === userId) throw invalidForm("user_id", "OWNER", "The owner cannot leave the server.");
    const u = this.users.get(userId)!;
    this.members.delete(`${guildId}:${userId}`);
    if (u.bot) {
      this.#emit({ t: "GUILD_DELETE", guild_id: guildId, only_app: userId, d: { id: guildId } });
      for (const id of m.roles) if (this.roles.get(id)?.bot_id === userId) {
        this.roles.delete(id);
        this.#emit({ t: "GUILD_ROLE_DELETE", guild_id: guildId, d: { guild_id: guildId, role_id: id } });
      }
    }
    this.#emit({ t: "GUILD_MEMBER_REMOVE", guild_id: guildId, d: { guild_id: guildId, user: wire.user(u) } });
  }

  kick(actor: Actor, guildId: ID, userId: ID): void {
    this.guild(actor, guildId, P.KICK_MEMBERS);
    this.#requireAboveMember(actor, this.requireMember(guildId, userId));
    this.leave(guildId, userId);
  }

  ban(actor: Actor, guildId: ID, userId: ID, reason: string | null = null): void {
    this.guild(actor, guildId, P.BAN_MEMBERS);
    const u = this.users.get(userId);
    if (!u) throw unknown("User", 10013);
    const m = this.member(guildId, userId);
    if (m) this.#requireAboveMember(actor, m);
    this.bans.set(`${guildId}:${userId}`, { guild_id: guildId, user_id: userId, reason });
    this.#emit({ t: "GUILD_BAN_ADD", guild_id: guildId, d: { guild_id: guildId, user: wire.user(u) } });
    if (m) this.leave(guildId, userId);
  }

  unban(actor: Actor, guildId: ID, userId: ID): void {
    this.guild(actor, guildId, P.BAN_MEMBERS);
    if (!this.bans.has(`${guildId}:${userId}`)) throw unknown("Ban", 10026);
    this.bans.delete(`${guildId}:${userId}`);
    this.#emit({ t: "GUILD_BAN_REMOVE", guild_id: guildId, d: { guild_id: guildId, user: wire.user(this.users.get(userId)!) } });
  }

  setMemberRole(actor: Actor, guildId: ID, userId: ID, roleId: ID, on: boolean): Member {
    const m = this.requireMember(guildId, userId);
    return this.editMember(actor, guildId, userId, {
      roles: on ? [...new Set([...m.roles, roleId])] : m.roles.filter((r) => r !== roleId),
    });
  }

  editMember(actor: Actor, guildId: ID, userId: ID, patch: { nick?: unknown; roles?: unknown; communication_disabled_until?: unknown }): Member {
    this.guild(actor, guildId);
    const m = { ...this.requireMember(guildId, userId) };
    const self = actor === userId;

    if (patch.nick !== undefined) {
      if (patch.nick !== null && (typeof patch.nick !== "string" || patch.nick.length > 32))
        throw invalidForm("nick", "BASE_TYPE_BAD_LENGTH", "Must be between 1 and 32 in length.");
      this.guild(actor, guildId, self ? P.CHANGE_NICKNAME : P.MANAGE_NICKNAMES);
      if (!self) this.#requireAboveMember(actor, m);
      m.nick = patch.nick || null;
    }
    if (patch.roles !== undefined) {
      if (!Array.isArray(patch.roles)) throw invalidForm("roles", "LIST_TYPE_CONVERT", "Only iterables may be used in a ListType");
      const next = [...new Set(patch.roles.map(String))];
      this.guild(actor, guildId, P.MANAGE_ROLES);
      for (const id of [...next.filter((r) => !m.roles.includes(r)), ...m.roles.filter((r) => !next.includes(r))]) {
        const r = this.roles.get(id);
        if (!r || r.guild_id !== guildId || id === guildId) throw unknown("Role", 10011);
        if (r.bot_id) throw missingPermissions();
        this.#requireAboveRole(actor, r);
      }
      m.roles = next;
    }
    if (patch.communication_disabled_until !== undefined) {
      const until = patch.communication_disabled_until;
      const time = until === null ? 0 : Date.parse(String(until));
      if (Number.isNaN(time) || time > Date.now() + 28 * 86400_000 + 60_000)
        throw invalidForm("communication_disabled_until", "DATE_TIME_TYPE_PARSE", "Could not parse, or more than 28 days ahead.");
      this.guild(actor, guildId, P.MODERATE_MEMBERS);
      this.#requireAboveMember(actor, m);
      if (until !== null && this.permissions(userId, guildId) & P.ADMINISTRATOR) throw missingPermissions();
      m.timeout_until = until === null ? null : new Date(time).toISOString();
    }
    this.members.set(`${guildId}:${userId}`, m);
    this.#emit({ t: "GUILD_MEMBER_UPDATE", guild_id: guildId, d: { ...wire.member(this, m), guild_id: guildId } });
    return m;
  }

  // ---- Messages ----
  #checkBody(b: NewMessage) {
    const content = b.content == null ? "" : String(b.content);
    if (content.length > 2000) throw invalidForm("content", "BASE_TYPE_MAX_LENGTH", "Must be 2000 or fewer in length.");
    for (const key of ["embeds", "components"] as const)
      if (b[key] != null && (!Array.isArray(b[key]) || b[key].length > 10))
        throw invalidForm(key, "BASE_TYPE_MAX_LENGTH", "Must be 10 or fewer in length.");
    return { content, embeds: (b.embeds ?? []) as unknown[], components: (b.components ?? []) as unknown[] };
  }

  #mentions(content: string, b: NewMessage, guildId: ID, mayPingAll: boolean) {
    const am = b.allowed_mentions;
    const allowed = (kind: "users" | "roles", id: ID) => !am || !!am.parse?.includes(kind) || !!am[kind]?.includes(id);
    const ids = (re: RegExp) => [...new Set([...content.matchAll(re)].map((x) => x[1]!))];
    return {
      mention_ids: ids(/<@!?(\d+)>/g).filter((id) => this.users.has(id) && allowed("users", id)),
      mention_role_ids: ids(/<@&(\d+)>/g).filter((id) => this.roles.get(id)?.guild_id === guildId && allowed("roles", id)),
      mention_everyone: mayPingAll && /@(everyone|here)\b/.test(content) && (!am || !!am.parse?.includes("everyone")),
    };
  }

  createMessage(author: ID, channelId: ID, body: NewMessage): Message {
    const c = this.channel(author, channelId, P.SEND_MESSAGES);
    const perms = this.permissions(author, c.guild_id, c);
    const parts = this.#checkBody(body);
    if (!parts.content.trim() && !parts.embeds.length && !parts.components.length)
      throw new ApiError(400, 50006, "Cannot send an empty message");
    if (!(perms & P.EMBED_LINKS)) parts.embeds = [];

    let replyTo: ID | null = body.message_reference?.message_id ? String(body.message_reference.message_id) : null;
    if (replyTo && this.messages.get(replyTo)?.channel_id !== channelId) {
      if (body.message_reference!.fail_if_not_exists !== false)
        throw invalidForm("message_reference", "REPLIES_UNKNOWN_MESSAGE", "Unknown message");
      replyTo = null;
    }
    const mentions = this.#mentions(parts.content, body, c.guild_id, !!(perms & P.MENTION_EVERYONE));
    if (replyTo) {
      const id = this.messages.get(replyTo)!.author_id;
      const am = body.allowed_mentions as { replied_user?: boolean } | null | undefined;
      if ((am ? am.replied_user === true : true) && !mentions.mention_ids.includes(id)) mentions.mention_ids.push(id);
    }
    const m: Message = {
      id: newId(), channel_id: channelId, author_id: author, timestamp: new Date().toISOString(),
      edited_timestamp: null, reply_to: replyTo, flags: Number(body.flags ?? 0) || 0, reactions: [], ...parts, ...mentions,
    };
    this.messages.set(m.id, m);
    this.channels.set(c.id, { ...c, last_message_id: m.id });
    this.#emitMessage("MESSAGE_CREATE", m, c);
    return m;
  }

  editMessage(actor: ID, channelId: ID, id: ID, body: NewMessage): Message {
    const c = this.channel(actor, channelId);
    const old = this.message(channelId, id);
    if (old.author_id !== actor) throw new ApiError(403, 50005, "Cannot edit a message authored by another user");
    const parts = this.#checkBody({ content: old.content, embeds: old.embeds, components: old.components, ...body });
    if (!parts.content.trim() && !parts.embeds.length && !parts.components.length)
      throw new ApiError(400, 50006, "Cannot send an empty message");
    const mayPingAll = !!(this.permissions(actor, c.guild_id, c) & P.MENTION_EVERYONE);
    const m: Message = {
      ...old, ...parts, ...this.#mentions(parts.content, body, c.guild_id, mayPingAll), edited_timestamp: new Date().toISOString(),
    };
    this.messages.set(id, m);
    this.#emitMessage("MESSAGE_UPDATE", m, c);
    return m;
  }

  #emitMessage(t: string, m: Message, c: Channel) {
    const author = this.member(c.guild_id, m.author_id);
    this.#emit({
      t, guild_id: c.guild_id, channel_id: c.id,
      d: { ...wire.message(this, m), guild_id: c.guild_id, ...(author ? { member: wire.memberOnly(author) } : {}) },
    });
  }

  deleteMessage(actor: Actor, channelId: ID, id: ID): void {
    const c = this.channel(actor, channelId);
    const m = this.message(channelId, id);
    if (m.author_id !== actor) this.channel(actor, channelId, P.MANAGE_MESSAGES);
    this.messages.delete(id);
    this.#emit({ t: "MESSAGE_DELETE", guild_id: c.guild_id, channel_id: c.id, d: { id, channel_id: c.id, guild_id: c.guild_id } });
  }

  history(actor: Actor, channelId: ID, q: { limit?: number; before?: ID; after?: ID } = {}): Message[] {
    const c = this.channel(actor, channelId);
    if (!(this.permissions(actor, c.guild_id, c) & P.READ_MESSAGE_HISTORY)) return [];
    let list = [...this.messages.values()].filter((m) => m.channel_id === channelId);
    if (q.before) list = list.filter((m) => BigInt(m.id) < BigInt(q.before!));
    if (q.after) list = list.filter((m) => BigInt(m.id) > BigInt(q.after!));
    const limit = q.limit ?? 50;
    return (q.after ? list.slice(0, limit) : list.slice(-limit)).reverse();
  }

  react(actor: ID, channelId: ID, messageId: ID, emoji: string, on: boolean, target: ID = actor): void {
    const c = this.channel(actor, channelId, on || target === actor ? P.READ_MESSAGE_HISTORY : P.MANAGE_MESSAGES);
    const m = this.message(channelId, messageId);
    if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(emoji)) throw new ApiError(400, 10014, "Unknown Emoji");
    const old = m.reactions.find((r) => r.emoji === emoji);
    if (on && !old) this.channel(actor, channelId, P.ADD_REACTIONS);
    if (on === !!old?.user_ids.includes(target)) return;
    const reactions = on
      ? old ? m.reactions.map((r) => (r === old ? { ...r, user_ids: [...r.user_ids, target] } : r))
        : [...m.reactions, { emoji, user_ids: [target] }]
      : m.reactions.map((r) => (r === old ? { ...r, user_ids: r.user_ids.filter((u) => u !== target) } : r))
        .filter((r) => r.user_ids.length);
    this.messages.set(m.id, { ...m, reactions });
    const who = this.member(c.guild_id, target);
    this.#emit({
      t: on ? "MESSAGE_REACTION_ADD" : "MESSAGE_REACTION_REMOVE", guild_id: c.guild_id, channel_id: c.id,
      d: {
        user_id: target, channel_id: c.id, message_id: m.id, guild_id: c.guild_id, emoji: wire.emoji(emoji), burst: false, type: 0,
        ...(on ? { message_author_id: m.author_id, ...(who ? { member: wire.member(this, who) } : {}) } : {}),
      },
    });
  }

  typing(actor: ID, channelId: ID): void {
    const c = this.channel(actor, channelId, P.SEND_MESSAGES);
    this.#emit({
      t: "TYPING_START", guild_id: c.guild_id, channel_id: c.id,
      d: {
        channel_id: c.id, guild_id: c.guild_id, user_id: actor, timestamp: Math.floor(Date.now() / 1000),
        member: wire.member(this, this.member(c.guild_id, actor)!),
      },
    });
  }

  // ---- First-run data ----
  seed(): void {
    const you = this.createUser("you", { global_name: "You" });
    const g = this.createGuild("Test Server", you.id);
    this.createChannel(g.id, "bot-commands");
    this.createRole(g.id, "Member", { color: 0x2ecc71 });
    const mod = this.createRole(g.id, "Moderator", {
      color: 0x3498db, hoist: true, permissions: (P.KICK_MEMBERS | P.BAN_MEMBERS | P.MANAGE_MESSAGES).toString(),
    });
    // The newest role is the lowest, so Moderator must move above Member.
    for (const r of this.rolesOf(g.id)) if (r.position > 0) this.#moveRole(r, r.id === mod.id ? 2 : 1);
    for (const name of ["alice", "bob", "charlie"]) this.join(g.id, this.createUser(name).id);
    const alice = [...this.users.values()].find((u) => u.username === "alice")!;
    this.setMemberRole(SYSTEM, g.id, alice.id, mod.id, true);
  }

  /** Goes back to first-run data. Known bots stay and rejoin the first server. */
  reset(): void {
    const bots = [...this.apps.values()].map((a) => ({ app: a, user: this.users.get(a.id)! }));
    for (const { app } of bots) for (const g of this.guildsOf(app.id))
      this.#emit({ t: "GUILD_DELETE", guild_id: g.id, only_app: app.id, d: { id: g.id } });
    for (const t of [this.users, this.guilds, this.roles, this.channels, this.members, this.bans, this.messages]) t.clear();
    this.seed();
    const first = this.guilds.values().next().value!;
    for (const { user } of bots) { this.users.set(user.id, user); this.join(first.id, user.id); }
  }
}
