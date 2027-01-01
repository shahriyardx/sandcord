// Threads and forum posts.

import { newId, readTime } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, idOf, json, type Kit, limitOf, none, object, type Router, yes } from "../rest.ts";
import { ApiError, type Channel, type ID, type Message, type ThreadMember } from "../types.ts";
import * as wire from "../wire.ts";
import {
  type Actor,
  bits,
  diff,
  int,
  invalidForm,
  missingAccess,
  missingPermissions,
  oneOf,
  required,
  str,
  unknown,
  type World,
} from "../world.ts";
import { moderate } from "./automod.ts";

export const THREADS = { durations: [60, 1440, 4320, 10080] };
type Fields = Record<string, any>;
const AUDITED = [
  "name",
  "archived",
  "locked",
  "auto_archive_duration",
  "rate_limit_per_user",
  "invitable",
  "applied_tags",
  "flags",
];

/** A private thread is only for its members and for people who manage threads. */
export const isHidden = (w: World, c: Channel, user: ID, perms: bigint) =>
  c.type === 12 && !(perms & P.MANAGE_THREADS) && !w.threadMembers.has(`${c.id}:${user}`);
/** The open threads of a channel that somebody can see. */
export const threadsOfChannel = (w: World, id: ID, viewer: Actor) =>
  [...w.channels.values()].filter(
    (t) =>
      t.parent_id === id &&
      t.thread &&
      !t.thread.archived &&
      w.permissions(viewer, t.guild_id, t) & P.VIEW_CHANNEL,
  );

function find(
  w: World,
  actor: Actor,
  id: ID,
  perm = 0n,
): Channel & { thread: NonNullable<Channel["thread"]>; guild_id: ID } {
  const c = w.channel(actor, id, perm);
  if (!c.thread) {
    throw new ApiError(400, 50024, "Cannot execute action on this channel type");
  }
  return c as any;
}
const duration = (v: unknown, normal: number) => {
  if (v == null) {
    return normal;
  }
  oneOf(v, "auto_archive_duration", THREADS.durations);
  return v as number;
};

// ---- Members of a thread ----
export function addMember(w: World, c: Channel, user: ID): void {
  const key = `${c.id}:${user}`;
  if (w.threadMembers.has(key) || !c.guild_id || !w.member(c.guild_id, user)) {
    return;
  }
  const m: ThreadMember = {
    thread_id: c.id,
    user_id: user,
    join_timestamp: new Date().toISOString(),
    flags: 1,
  };
  w.threadMembers.set(key, m);
  // A person who is added to a private thread sees it for the first time.
  if (c.type === 12 && w.apps.has(user)) {
    w.emit({
      t: "THREAD_CREATE",
      guild_id: c.guild_id,
      channel_id: c.id,
      only_app: user,
      d: wire.channel(w, c, user),
    });
  }
  changed(w, c, {
    added_members: [
      { ...wire.threadMember(w, m, true), presence: wire.presence(w, c.guild_id, user) },
    ],
  });
}
export function removeMember(w: World, c: Channel, user: ID): void {
  if (!w.threadMembers.has(`${c.id}:${user}`)) {
    return;
  }
  changed(w, c, { removed_member_ids: [user] }, () => w.threadMembers.delete(`${c.id}:${user}`));
}
/** The event goes out before a member is gone, so that a bot hears about its own end. */
function changed(w: World, c: Channel, more: object, after?: () => void) {
  const count = wire.threadMembers(w, c.id).length - (after ? 1 : 0);
  w.emit({
    t: "THREAD_MEMBERS_UPDATE",
    guild_id: c.guild_id,
    channel_id: c.id,
    d: { id: c.id, guild_id: c.guild_id, member_count: Math.min(50, count), ...more },
  });
  after?.();
}

// ---- Life of a thread ----
function save(w: World, c: Channel) {
  w.channels.set(c.id, c);
  w.emit({ t: "THREAD_UPDATE", guild_id: c.guild_id, channel_id: c.id, d: wire.channel(w, c) });
}
/** Counts a new message. A message opens an archived thread, and its writer becomes a member. */
export function noteThreadPost(w: World, old: Channel, author: ID, type: number): Partial<Message> {
  let c = w.channels.get(old.id)!;
  if (c.thread!.archived && type !== 21) {
    save(
      w,
      (c = {
        ...c,
        thread: { ...c.thread!, archived: false, archive_timestamp: new Date().toISOString() },
      }),
    );
  }
  const t = c.thread!;
  const first =
    type === 21 ||
    (c.last_message_id === null && w.channels.get(c.parent_id!)?.available_tags !== undefined);
  w.channels.set(c.id, {
    ...c,
    thread: {
      ...t,
      message_count: t.message_count + (first ? 0 : 1),
      total_message_sent: t.total_message_sent + (first ? 0 : 1),
    },
  });
  if (type !== 21) {
    addMember(w, c, author);
  }
  return { position: t.total_message_sent };
}
export function archiveOld(w: World, now: number): void {
  for (const c of [...w.channels.values()]) {
    if (!c.thread || c.thread.archived) {
      continue;
    }
    const last = c.last_message_id && w.messages.get(c.last_message_id);
    const at = Math.max(
      Date.parse(c.thread.archive_timestamp),
      last ? Date.parse(last.timestamp) : 0,
    );
    if (at + c.thread.auto_archive_duration * 60_000 < now) {
      save(w, {
        ...c,
        thread: { ...c.thread, archived: true, archive_timestamp: new Date(now).toISOString() },
      });
    }
  }
}

const tagsOf = (w: World, actor: Actor, parent: Channel, input: unknown, old: ID[] = []): ID[] => {
  if (input == null) {
    input = old;
  }
  if (!Array.isArray(input) || input.length > 5) {
    throw invalidForm("applied_tags", "BASE_TYPE_MAX_LENGTH", "Must be 5 or fewer in length.");
  }
  const tags = [...new Set(input.map(String))].filter((id) =>
    parent.available_tags?.some((t) => t.id === id),
  ); // Discord drops the tags that it does not know.
  for (const id of tags) {
    const tag = parent.available_tags?.find((t) => t.id === id);
    if (
      tag?.moderated &&
      !old.includes(id) &&
      !(w.permissions(actor, parent.guild_id, parent) & P.MANAGE_THREADS)
    ) {
      throw missingPermissions();
    }
  }
  if ((parent.flags ?? 0) & 16 && !tags.length) {
    throw new ApiError(400, 40067, "A tag is required to create a forum post in this channel");
  }
  return tags;
};

export function createThread(
  w: World,
  actor: ID,
  parentId: ID,
  b: Fields,
  o: { type: number; id?: ID; tags?: ID[] },
): Channel {
  const parent = w.channels.get(parentId)!;
  const now = new Date().toISOString();
  try {
    if (w.users.has(actor)) {
      moderate(w, actor, parent, String(b.name ?? ""), 0);
    }
  } catch (e) {
    throw e instanceof ApiError && e.code === 200000
      ? new ApiError(400, 200001, "Title was blocked by automatic moderation")
      : e;
  }
  w.slowMode(actor, parent, "thread");
  const c: Channel = {
    id: o.id ?? newId(),
    guild_id: parent.guild_id,
    type: o.type,
    name: str(b.name, "name", 1, 100),
    topic: null,
    position: 0,
    parent_id: parentId,
    overwrites: [],
    last_message_id: null,
    rate_limit_per_user:
      b.rate_limit_per_user == null
        ? (parent.default_thread_rate_limit_per_user ?? 0)
        : int(b.rate_limit_per_user, "rate_limit_per_user", 0, 21600),
    thread: {
      owner_id: actor,
      archived: false,
      archive_timestamp: now,
      create_timestamp: now,
      auto_archive_duration: duration(
        b.auto_archive_duration,
        parent.default_auto_archive_duration ?? 4320,
      ),
      locked: false,
      invitable: b.invitable !== false,
      message_count: 0,
      total_message_sent: 0,
      applied_tags: o.tags ?? [],
    },
  };
  w.slowUsed.set(`thread:${parentId}:${actor}`, Date.now());
  w.channels.set(c.id, c);
  // Only people can be members. A webhook can make a forum post, too.
  if (w.users.has(actor)) {
    w.threadMembers.set(`${c.id}:${actor}`, {
      thread_id: c.id,
      user_id: actor,
      join_timestamp: now,
      flags: 1,
    });
  }
  w.emit({
    t: "THREAD_CREATE",
    guild_id: c.guild_id,
    channel_id: c.id,
    d: { ...wire.channel(w, c), newly_created: true },
  });
  if (w.users.has(actor)) {
    w.writeAudit(c.guild_id!, actor, 110, c.id, {
      changes: [
        { key: "name", new_value: c.name },
        { key: "type", new_value: c.type },
      ],
    });
  }
  return c;
}

function fromMessage(w: World, actor: ID, channelId: ID, messageId: ID, b: Fields): Channel {
  const parent = w.channel(actor, channelId, P.CREATE_PUBLIC_THREADS | P.READ_MESSAGE_HISTORY);
  const m = w.message(channelId, messageId);
  if (parent.type !== 0 && parent.type !== 5) {
    throw new ApiError(400, 50024, "Cannot execute action on this channel type");
  }
  if (w.channels.has(messageId)) {
    throw new ApiError(400, 160004, "A thread has already been created for this message");
  }
  if (![0, 19, 20, 23].includes(m.type)) {
    throw new ApiError(400, 50021, "Cannot execute action on a system message");
  }
  const c = createThread(w, actor, channelId, b, {
    type: parent.type === 5 ? 10 : 11,
    id: messageId,
  });
  w.emitMessage("MESSAGE_UPDATE", m, parent);
  w.post(c, actor, {
    type: 21,
    reference: {
      type: 0,
      guild_id: parent.guild_id!,
      channel_id: channelId,
      message_id: messageId,
    },
  });
  return w.channels.get(c.id)!;
}

/** A forum post is a thread and its first message, with the same id. */
export function createPost(
  w: World,
  actor: ID,
  parentId: ID,
  b: Fields,
  write: (thread: Channel) => Message,
): { thread: Channel; message: Message } {
  const parent = w.channels.get(parentId)!;
  const tags = tagsOf(w, actor, parent, b.applied_tags);
  const made = createThread(w, actor, parentId, b, { type: 11, tags });
  try {
    const message = write(made);
    return { thread: w.channels.get(made.id)!, message };
  } catch (e) {
    remove(w, w.channels.get(made.id)!);
    w.slowUsed.delete(`thread:${parentId}:${actor}`);
    throw e;
  }
}

export function editThread(w: World, actor: Actor, id: ID, b: Fields): Channel {
  const old = find(w, actor, id);
  const t = { ...old.thread };
  const c: Channel = { ...old, thread: t };
  const perms = w.permissions(actor, old.guild_id, old);
  const manage = !!(perms & P.MANAGE_THREADS);
  const only = (...keys: string[]) => Object.keys(b).every((k) => keys.includes(k));
  // Anyone who can write can open an archived thread again, if it is not locked.
  const opens =
    b.archived === false &&
    only("archived", "auto_archive_duration") &&
    !!(perms & P.SEND_MESSAGES) &&
    !t.locked;
  if (
    !manage &&
    !opens &&
    !(
      actor === t.owner_id &&
      only("name", "archived", "auto_archive_duration", "applied_tags", "invitable") &&
      !t.locked
    )
  ) {
    throw missingPermissions();
  }
  if (t.archived && b.archived !== false && !only("archived", "locked", "flags")) {
    throw new ApiError(400, 50083, "Thread is archived");
  }
  if (b.name != null) {
    c.name = str(b.name, "name", 1, 100);
  }
  if (b.archived != null && b.archived !== t.archived) {
    t.archived = b.archived === true;
    t.archive_timestamp = new Date().toISOString();
  }
  if (b.locked != null) {
    t.locked = b.locked === true;
  }
  if (b.invitable != null && c.type === 12) {
    t.invitable = b.invitable === true;
  }
  t.auto_archive_duration = duration(b.auto_archive_duration, t.auto_archive_duration);
  if (b.rate_limit_per_user != null) {
    c.rate_limit_per_user = int(b.rate_limit_per_user, "rate_limit_per_user", 0, 21600);
  }
  if (b.applied_tags != null) {
    t.applied_tags = tagsOf(
      w,
      actor,
      w.channels.get(c.parent_id!)!,
      b.applied_tags,
      t.applied_tags,
    );
  }
  if (b.flags != null) {
    c.flags = Number(bits(b.flags, "flags") & 2n);
  }
  if (
    c.flags &&
    !old.flags &&
    w.threadsOf(c.guild_id!).some((x) => x.parent_id === c.parent_id && x.id !== c.id && x.flags)
  ) {
    throw new ApiError(
      400,
      30047,
      "Maximum number of pinned threads in a forum channel has been reached (1)",
    );
  }
  save(w, c);
  const flat = (x: Channel) => ({
    ...x.thread,
    name: x.name,
    flags: x.flags ?? 0,
    rate_limit_per_user: x.rate_limit_per_user,
  });
  w.writeAudit(old.guild_id, actor, 111, id, { changes: diff(flat(old), flat(c), AUDITED) });
  return c;
}
function remove(w: World, c: Channel) {
  w.emit({
    t: "THREAD_DELETE",
    guild_id: c.guild_id,
    channel_id: c.id,
    d: { id: c.id, guild_id: c.guild_id, parent_id: c.parent_id, type: c.type },
  });
  w.dropChannel(c);
}
export function deleteThread(w: World, actor: Actor, c: Channel): Channel {
  w.channel(actor, c.id, P.MANAGE_THREADS);
  remove(w, c);
  const parent = w.channels.get(c.parent_id!);
  const m = w.messages.get(c.id);
  if (parent && m) {
    w.emitMessage("MESSAGE_UPDATE", m, parent);
  }
  w.writeAudit(c.guild_id!, actor, 112, c.id, { changes: [{ key: "name", old_value: c.name }] });
  return c;
}

// ---- Routes ----
export function threads(r: Router, { world: w, me, self, guildOf, target, show }: Kit): void {
  r.post("/channels/:channel/messages/:message/threads", (c) =>
    json(
      wire.channel(
        w,
        fromMessage(
          w,
          self(c),
          c.req.param("channel"),
          c.req.param("message"),
          object(c.get("body")),
        ),
        me(c),
      ),
      201,
    ),
  );
  r.post("/channels/:channel/threads", (c) => {
    const b = object(c.get("body"));
    const id = c.req.param("channel");
    const parent = w.channel(self(c), id);
    if (parent.available_tags || parent.type === 15 || parent.type === 16) {
      w.channel(me(c), id, P.SEND_MESSAGES);
      if (b.message == null && !c.get("uploads").length) {
        throw required("message");
      }
      const { thread, message } = createPost(w, self(c), id, b, (t) => {
        const m = w.createMessage(self(c), t.id, object(b.message ?? {}), c.get("uploads"), t.id);
        return m;
      });
      return json({ ...wire.channel(w, thread, me(c)), message: show(c, message) }, 201);
    }
    const type = b.type ?? 12;
    if (![10, 11, 12].includes(type)) {
      throw invalidForm(
        "type",
        "BASE_TYPE_CHOICES",
        "Value must be one of (10, 11, 12, 19).",
        ...(type < 10
          ? [
              {
                code: "NUMBER_TYPE_MIN",
                message: "int32 value should be greater than or equal to 10.",
              },
            ]
          : []),
      );
    }
    if (parent.type !== 0 && parent.type !== 5) {
      throw new ApiError(400, 50024, "Cannot execute action on this channel type");
    }
    w.channel(me(c), id, type === 12 ? P.CREATE_PRIVATE_THREADS : P.CREATE_PUBLIC_THREADS);
    const t = createThread(w, self(c), id, b, { type });
    if (type !== 12) {
      w.post(parent, self(c), {
        type: 18,
        content: t.name,
        reference: { type: 0, guild_id: parent.guild_id!, channel_id: t.id },
      });
    }
    return json(wire.channel(w, t, me(c)), 201);
  });

  // ---- Lists ----
  r.get("/guilds/:guild/threads/active", (c) => {
    const g = guildOf(c);
    const list = w
      .threadsOf(g.id)
      .filter((t) => !t.thread!.archived && w.permissions(me(c), g.id, t) & P.VIEW_CHANNEL)
      .reverse();
    return json({ ...wire.threadList(w, list, me(c)), has_more: false });
  });
  const archived = (c: C, private_: boolean, mine: boolean) => {
    const parent = w.channel(
      me(c),
      c.req.param("channel")!,
      P.READ_MESSAGE_HISTORY | (private_ && !mine ? P.MANAGE_THREADS : 0n),
    );
    const n = limitOf(c, 100, 50);
    const before = c.req.query("before");
    const time = (t: Channel) => t.thread!.archive_timestamp;
    const all = [...w.channels.values()]
      .filter(
        (t) =>
          t.parent_id === parent.id &&
          t.thread?.archived &&
          (t.type === 12) === private_ &&
          (!mine || w.threadMembers.has(`${t.id}:${me(c)}`)),
      )
      .filter(
        (t) =>
          !before ||
          (/^\d+$/.test(before)
            ? BigInt(t.id) < BigInt(before)
            : Date.parse(time(t)) < readTime(before)),
      )
      .sort((a, b) =>
        mine ? (BigInt(a.id) < BigInt(b.id) ? 1 : -1) : time(b).localeCompare(time(a)),
      );
    return json({ ...wire.threadList(w, all.slice(0, n), me(c)), has_more: all.length > n });
  };
  r.get("/channels/:channel/threads/archived/public", (c) => archived(c, false, false));
  r.get("/channels/:channel/threads/archived/private", (c) => archived(c, true, false));
  r.get("/channels/:channel/users/@me/threads/archived/private", (c) => archived(c, true, true));
  r.get("/channels/:channel/threads/search", (c) => {
    const parent = w.channel(me(c), c.req.param("channel"), P.READ_MESSAGE_HISTORY);
    const q = c.req.query();
    const name = (q.name ?? "").toLowerCase();
    const tags = (c.req.queries("tag") ?? []).flatMap((x) => x.split(","));
    const min = idOf(c, "min_id");
    const max = idOf(c, "max_id");
    const n = limitOf(c, 25, 25);
    const from = Number(q.offset ?? 0) || 0;
    const key = (t: Channel) =>
      q.sort_by === "archive_time"
        ? Date.parse(t.thread!.archive_timestamp)
        : Number(
            BigInt(q.sort_by === "last_message_time" ? (t.last_message_id ?? t.id) : t.id) >> 22n,
          );
    const all = [...w.channels.values()]
      .filter(
        (t) =>
          t.parent_id === parent.id &&
          t.thread &&
          w.permissions(me(c), t.guild_id, t) & P.VIEW_CHANNEL &&
          t.name.toLowerCase().includes(name) &&
          (q.archived === undefined || t.thread.archived === yes(c, "archived")) &&
          (!min || BigInt(t.id) > BigInt(min)) &&
          (!max || BigInt(t.id) < BigInt(max)) &&
          (!tags.length ||
            (q.tag_setting === "match_all"
              ? tags.every((x) => t.thread!.applied_tags.includes(x))
              : tags.some((x) => t.thread!.applied_tags.includes(x)))),
      )
      .sort((a, b) => (key(b) - key(a)) * (q.sort_order === "asc" ? -1 : 1));
    const page = all.slice(from, from + n);
    return json({
      ...wire.threadList(w, page, me(c)),
      has_more: all.length > from + n,
      total_results: all.length,
      first_messages: page.flatMap((t) =>
        w.messages.has(t.id) ? [show(c, w.messages.get(t.id)!)] : [],
      ),
    });
  });

  // ---- Members ----
  const members = "/channels/:channel/thread-members";
  r.get(members, (c) => {
    const t = find(w, me(c), c.req.param("channel"));
    const after = BigInt(idOf(c, "after") ?? 0);
    const full = yes(c, "with_member");
    const all = wire
      .threadMembers(w, t.id)
      .filter((m) => BigInt(m.user_id) > after)
      .sort((a, b) => (BigInt(a.user_id) < BigInt(b.user_id) ? -1 : 1));
    return json(
      (full ? all.slice(0, limitOf(c, 100, 100)) : all).map((m) => wire.threadMember(w, m, full)),
    );
  });
  r.get(`${members}/:user`, (c) => {
    // Only this address does not know "@me".
    if (c.req.param("user") === "@me") {
      throw invalidForm("user_id", "NUMBER_TYPE_COERCE", 'Value "@me" is not snowflake.');
    }
    const t = find(w, me(c), c.req.param("channel"));
    const m = w.threadMembers.get(`${t.id}:${target(c)}`);
    if (!m) {
      throw w.users.has(target(c)) ? unknown("Member", 10007) : unknown("User", 10013);
    }
    return json(wire.threadMember(w, m, yes(c, "with_member")));
  });
  const open = (t: Channel) => {
    if (t.thread!.archived) {
      throw new ApiError(400, 50083, "Thread is archived");
    }
  };
  r.put(`${members}/:user`, (c) => {
    const user = target(c);
    const t = find(w, me(c), c.req.param("channel"), user === me(c) ? 0n : P.SEND_MESSAGES);
    if (!w.threadMembers.has(`${t.id}:${user}`)) {
      open(t);
    }
    w.requireMember(t.guild_id, user);
    if (
      user !== me(c) &&
      t.type === 12 &&
      !t.thread.invitable &&
      me(c) !== t.thread.owner_id &&
      !(w.permissions(me(c), t.guild_id, t) & P.MANAGE_THREADS)
    ) {
      throw missingPermissions();
    }
    if (!(w.permissions(user, t.guild_id, w.channels.get(t.parent_id!)!) & P.VIEW_CHANNEL)) {
      throw missingAccess();
    }
    addMember(w, t, user);
    return none();
  });
  r.delete(`${members}/:user`, (c) => {
    const user = target(c);
    const t = find(w, me(c), c.req.param("channel"));
    open(t);
    if (
      user !== me(c) &&
      !(t.type === 12 && me(c) === t.thread.owner_id) &&
      !(w.permissions(me(c), t.guild_id, t) & P.MANAGE_THREADS)
    ) {
      throw missingPermissions();
    }
    removeMember(w, t, user);
    return none();
  });
}
