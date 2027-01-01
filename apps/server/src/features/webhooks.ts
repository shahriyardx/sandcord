// Webhooks, followed channels and published messages.
import { randomBytes } from "node:crypto";
import { newId } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, idOf, json, type Kit, list, none, object, type Router, yes } from "../rest.ts";
import { ApiError, type Channel, type ID, type Message, type Webhook } from "../types.ts";
import * as wire from "../wire.ts";
import {
  type Actor,
  diff,
  invalidForm,
  missingAccess,
  SYSTEM,
  str,
  unknown,
  type World,
} from "../world.ts";
import { createPost } from "./threads.ts";

type Fields = Record<string, any>;
const nameOf = (v: unknown, field = "name") => {
  const name = str(v, field, 1, 80);
  if (/clyde|discord/i.test(name)) {
    throw invalidForm(
      field,
      "USERNAME_INVALID_CONTAINS",
      `Username cannot contain "${/clyde|discord/i.exec(name)![0].toLowerCase()}"`,
    );
  }
  return name;
};
const told = (w: World, h: Webhook) =>
  w.emit({
    t: "WEBHOOKS_UPDATE",
    guild_id: h.guild_id,
    channel_id: h.channel_id,
    d: { guild_id: h.guild_id, channel_id: h.channel_id },
  });

export function createWebhook(
  w: World,
  actor: Actor,
  channelId: ID,
  b: Fields,
  source?: Channel,
): Webhook {
  const c = w.guildChannel(actor, channelId, P.MANAGE_WEBHOOKS);
  if (c.thread || c.type === 4) {
    throw new ApiError(400, 50024, "Cannot execute action on this channel type");
  }
  if ([...w.webhooks.values()].filter((h) => h.channel_id === channelId).length >= 15) {
    throw new ApiError(400, 30007, "Maximum number of webhooks reached (15)");
  }
  const h: Webhook = {
    id: newId(),
    type: source ? 2 : 1,
    guild_id: c.guild_id,
    channel_id: channelId,
    name: source ? `${w.guilds.get(source.guild_id!)!.name} #${source.name}` : nameOf(b.name),
    avatar: null,
    token: source ? null : randomBytes(51).toString("base64url"),
    user_id: actor ?? w.guilds.get(c.guild_id)!.owner_id,
    app_id: actor && w.apps.has(actor) ? actor : null,
    ...(source ? { source_channel_id: source.id } : {}),
  };
  if (b.avatar) {
    h.avatar = w.files.putImage("avatars", h.id, b.avatar);
  }
  w.webhooks.set(h.id, h);
  told(w, h);
  w.writeAudit(h.guild_id, actor, 50, h.id, {
    changes: [
      { key: "name", new_value: h.name },
      { key: "channel_id", new_value: channelId },
    ],
  });
  return h;
}

export function webhook(w: World, h: Webhook, viewer: Actor, withUser = true) {
  const from = h.source_channel_id ? w.channels.get(h.source_channel_id) : undefined;
  const g = from && w.guilds.get(from.guild_id!)!;
  const open = h.token && (!h.app_id || h.app_id === viewer || viewer === SYSTEM || !withUser);
  return {
    id: h.id,
    type: h.type,
    name: h.name,
    avatar: h.avatar,
    channel_id: h.channel_id,
    guild_id: h.guild_id,
    application_id: h.app_id,
    ...(withUser && w.users.has(h.user_id) ? { user: wire.user(w.users.get(h.user_id)!) } : {}),
    ...(open
      ? { token: h.token, url: `${w.baseUrl}${w.secretPath}/api/webhooks/${h.id}/${h.token}` }
      : {}),
    ...(from
      ? {
          source_channel: { id: from.id, name: from.name },
          source_guild: { id: g!.id, name: g!.name, icon: g!.icon ?? null },
        }
      : {}),
  };
}

/** Writes a message as a webhook. */
/** A webhook that no app owns can send components only if it asks for them, and never a button that sends an interaction. */
function plainParts(b: Fields, allowed: boolean): Fields {
  if (!allowed) {
    const { components: _, ...rest } = b;
    return rest;
  }
  if (JSON.stringify(b.components ?? []).includes('"custom_id"')) {
    throw invalidForm(
      "components",
      "WEBHOOK_INTERACTIVE_COMPONENTS",
      "A webhook that no app owns cannot send interactive components.",
    );
  }
  return b;
}
export function execute(w: World, h: Webhook, b: Fields, uploads: any[], threadId?: ID): Message {
  const home = w.channels.get(h.channel_id)!;
  const forum = home.type === 15 || home.type === 16;
  const extra: Partial<Message> = {
    webhook_id: h.id,
    ...(h.app_id ? { application_id: h.app_id } : {}),
    webhook_author: { username: h.name, avatar: h.avatar },
  };
  if (b.username) {
    extra.webhook_author!.username = nameOf(b.username, "username");
  }
  if (b.avatar_url) {
    if (typeof b.avatar_url !== "string" || !/^https?:\/\//.test(b.avatar_url)) {
      throw invalidForm(
        "avatar_url",
        "URL_TYPE_INVALID_SCHEME",
        "Scheme must be one of ('http', 'https').",
      );
    }
    // Discord copies the picture. We keep the link, and /cdn sends the reader to it.
    const hash = new Bun.CryptoHasher("md5").update(b.avatar_url).digest("hex");
    w.files.put(`avatars/${h.id}/${hash}`, "text/x-link", Buffer.from(b.avatar_url));
    extra.webhook_author!.avatar = hash;
  }
  const send = (id: ID, more = {}) =>
    w.postAs(h.id, id, b, uploads, { ...extra, ...more }, false, true);
  if (threadId) {
    const t = w.channels.get(threadId);
    if (!t?.thread || t.parent_id !== home.id) {
      throw new ApiError(400, 10003, "Unknown Channel");
    }
    if (b.thread_name) {
      throw new ApiError(
        400,
        220002,
        "Webhooks posted to forum channels cannot have both a thread_name and thread_id",
      );
    }
    return send(threadId);
  }
  if (!forum) {
    if (b.thread_name) {
      throw new ApiError(400, 220003, "Webhooks can only create threads in forum channels");
    }
    return send(home.id);
  }
  if (!b.thread_name) {
    throw new ApiError(
      400,
      220001,
      "Webhooks posted to forum channels must have a thread_name or thread_id",
    );
  }
  return createPost(w, h.id, home.id, { name: b.thread_name, applied_tags: b.applied_tags }, (t) =>
    send(t.id, { id: t.id }),
  ).message;
}

/** Turns the message format of Slack into ours. */
function slack(b: Fields): Fields {
  const color = (c: unknown) => {
    const n = parseInt(
      ({ good: "2eb886", warning: "daa038", danger: "a30200" } as Record<string, string>)[
        String(c)
      ] ?? String(c ?? "").replace("#", ""),
      16,
    );
    return Number.isNaN(n) ? undefined : n;
  };
  const links = (t: unknown) =>
    typeof t === "string"
      ? t
          .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "[$2]($1)")
          .replace(/<!(everyone|here|channel)>/g, (_m, x) => (x === "here" ? "@here" : "@everyone"))
      : undefined;
  return {
    content: links(b.text),
    username: b.username ?? undefined,
    avatar_url: b.icon_url ?? undefined,
    embeds: list(b.attachments ?? []).map((a: Fields) => ({
      title: a?.title ?? undefined,
      url: a.title_link ?? undefined,
      description: links([a.pretext, a.text].filter(Boolean).join("\n")) || undefined,
      color: color(a.color),
      timestamp: a.ts ? new Date(a.ts * 1000).toISOString() : undefined,
      footer: a.footer ? { text: a.footer, icon_url: a.footer_icon ?? undefined } : undefined,
      author: a.author_name
        ? {
            name: a.author_name,
            url: a.author_link ?? undefined,
            icon_url: a.author_icon ?? undefined,
          }
        : undefined,
      image: a.image_url ? { url: a.image_url } : undefined,
      thumbnail: a.thumb_url ? { url: a.thumb_url } : undefined,
      fields: list(a?.fields ?? []).map((f: Fields) => ({
        name: f.name ?? f.title ?? "\u200b",
        value: f.value ?? "\u200b",
        inline: f.inline ?? f.short ?? false,
      })),
    })),
  };
}

/** Makes the embed that Discord shows for a GitHub event. Null means that this event shows nothing. */
function github(event: string, b: Fields): Fields | null {
  const repo = b.repository?.name ?? b.repository?.full_name ?? "repository";
  const full = b.repository?.full_name ?? repo;
  const who = b.sender;
  const embed = (title: string, url?: string, description?: string | null, color?: number) => ({
    username: "GitHub",
    embeds: [
      {
        title: title.slice(0, 256),
        url,
        description: description?.slice(0, 500) || undefined,
        color,
        author: who ? { name: who.login, url: who.html_url, icon_url: who.avatar_url } : undefined,
      },
    ],
  });
  const a = b.action;
  const i = b.issue;
  const p = b.pull_request;
  const branch = String(b.ref ?? "").replace(/^refs\/(heads|tags)\//, "");
  switch (event) {
    case "push": {
      const list: Fields[] = b.commits ?? [];
      const n = list.length;
      if (b.forced) {
        return embed(
          `[${repo}] Branch ${branch} was force-pushed to \`${String(b.head_commit?.id ?? "").slice(0, 7)}\``,
          b.compare,
          null,
          0xfcbd1f,
        );
      }
      return n
        ? embed(
            `[${repo}:${branch}] ${n} new commit${n > 1 ? "s" : ""}`,
            b.compare,
            list
              .map(
                (c) =>
                  `[\`${c.id.slice(0, 7)}\`](${c.url}) ${c.message.split("\n")[0]} - ${c.author?.username ?? c.author?.name}`,
              )
              .join("\n"),
            0x7289da,
          )
        : null;
    }
    case "issues":
      return ["opened", "closed", "reopened"].includes(a)
        ? embed(
            `[${full}] Issue ${a}: #${i.number} ${i.title}`,
            i.html_url,
            a === "opened" ? i.body : null,
            a === "opened" ? 0xeb6420 : undefined,
          )
        : null;
    case "issue_comment":
      return a === "created"
        ? embed(
            `[${full}] New comment on ${i.pull_request ? "pull request" : "issue"} #${i.number}: ${i.title}`,
            b.comment.html_url,
            b.comment.body,
            0xe68d60,
          )
        : null;
    case "pull_request":
      return ["opened", "closed", "reopened"].includes(a)
        ? embed(
            `[${full}] Pull request ${a}: #${p.number} ${p.title}`,
            p.html_url,
            a === "opened" ? p.body : null,
            a === "opened" ? 0x009800 : undefined,
          )
        : null;
    case "pull_request_review":
      return a === "submitted"
        ? embed(
            `[${full}] Pull request review submitted: #${p.number} ${p.title}`,
            b.review.html_url,
            b.review.body,
          )
        : null;
    case "pull_request_review_comment":
      return a === "created"
        ? embed(
            `[${full}] New review comment on pull request #${p.number}: ${p.title}`,
            b.comment.html_url,
            b.comment.body,
          )
        : null;
    case "commit_comment":
      return embed(
        `[${full}] New comment on commit \`${String(b.comment.commit_id).slice(0, 7)}\``,
        b.comment.html_url,
        b.comment.body,
      );
    case "release":
      return a === "published"
        ? embed(`[${full}] New release published: ${b.release.tag_name}`, b.release.html_url)
        : null;
    case "watch":
      return embed(`[${full}] New star added`, b.repository?.html_url);
    case "fork":
      return embed(`[${full}] Fork created: ${b.forkee?.full_name}`, b.forkee?.html_url);
    case "create":
    case "delete":
      return embed(
        `[${full}] ${event === "create" ? "New " : ""}${b.ref_type} ${event}d: ${branch}`,
        event === "create" ? b.repository?.html_url : undefined,
      );
    case "member":
      return embed(`[${full}] New collaborator added: ${b.member?.login}`, b.member?.html_url);
    case "public":
      return embed(`[${full}] Now open sourced!`, b.repository?.html_url);
    case "check_run":
    case "check_suite": {
      const k = b[event];
      return a === "completed" && k.conclusion && k.conclusion !== "neutral"
        ? embed(
            `[${repo}] ${k.name ?? k.app?.name} ${k.conclusion} on ${k.head_branch ?? k.check_suite?.head_branch ?? "commit"}`,
            k.html_url,
            null,
            k.conclusion === "success" ? 0x009800 : 0xfc2929,
          )
        : null;
    }
    case "discussion":
      return a === "created" || a === "answered"
        ? embed(
            `[${full}] ${a === "created" ? "New discussion" : "Discussion marked as answered"} #${b.discussion.number}: ${b.discussion.title}`,
            b.discussion.html_url,
            a === "created" ? b.discussion.body : b.answer?.body,
          )
        : null;
    case "discussion_comment":
      return a === "created"
        ? embed(
            `[${full}] New comment on discussion #${b.discussion.number}: ${b.discussion.title}`,
            b.comment.html_url,
            b.comment.body,
          )
        : null;
    default:
      return null;
  }
}

/** The files of a message, once more for another channel. */
const copyFiles = (w: World, m: Message, to: ID) =>
  (m.attachments ?? []).flatMap((a) => {
    const file = w.files.get(`attachments/${m.channel_id}/${a.id}`);
    if (!file) {
      return [];
    }
    const id = newId();
    w.files.put(`attachments/${to}/${id}`, file.type, file.bytes);
    return [{ ...a, id }];
  });
/** The copies of a published message follow its edits. When it is deleted, they say so. */
export function syncCopies(w: World, m: Message, gone = false): void {
  for (const x of [...w.messages.values()]) {
    const c = w.channels.get(x.channel_id);
    if (!(x.flags & 2) || x.reference?.message_id !== m.id || !c) {
      continue;
    }
    for (const a of x.attachments ?? []) {
      w.files.delete(`attachments/${x.channel_id}/${a.id}`);
    }
    w.saveEdit(c, {
      ...x,
      edited_timestamp: new Date().toISOString(),
      ...(gone
        ? {
            content: "[Original Message Deleted]",
            embeds: [],
            components: [],
            attachments: [],
            flags: 2 | 8,
          }
        : {
            content: m.content,
            embeds: m.embeds,
            components: m.components,
            attachments: copyFiles(w, m, x.channel_id),
            flags: (m.flags & ~1) | 2,
          }),
    });
  }
}
/** Sends a message of an announcement channel to all channels that follow it. */
function publish(w: World, actor: Actor, channelId: ID, id: ID): Message {
  const c = w.channel(actor, channelId);
  const m = w.message(channelId, id);
  if (c.type !== 5) {
    throw missingAccess();
  }
  if (
    !(
      w.permissions(actor, c.guild_id, c) &
      (m.author_id === actor ? P.SEND_MESSAGES : P.MANAGE_MESSAGES)
    )
  ) {
    throw new ApiError(403, 50013, "Missing Permissions");
  }
  if (![0, 19, 20, 23].includes(m.type)) {
    throw new ApiError(400, 50068, "Invalid message type");
  }
  if (m.flags & 1) {
    throw new ApiError(400, 40033, "This message has already been crossposted");
  }
  const done = w.saveEdit(c, { ...m, flags: m.flags | 1 });
  const g = w.guilds.get(c.guild_id!)!;
  for (const h of [...w.webhooks.values()]) {
    if (h.source_channel_id === c.id && w.channels.has(h.channel_id)) {
      w.post(w.channels.get(h.channel_id)!, h.id, {
        content: m.content,
        embeds: m.embeds,
        components: m.components,
        attachments: copyFiles(w, m, h.channel_id),
        flags: (m.flags & ~1) | 2,
        webhook_id: h.id,
        webhook_author: { username: `${g.name} #${c.name}`, avatar: h.avatar },
        reference: { type: 0, guild_id: g.id, channel_id: c.id, message_id: m.id },
      });
    }
  }
  return done;
}

export function webhooks(
  r: Router,
  { world: w, me, self, guildOf, show, interactions }: Kit,
): void {
  const all = (match: (h: Webhook) => boolean, viewer: Actor) =>
    json([...w.webhooks.values()].filter(match).map((h) => webhook(w, h, viewer)));
  r.get("/channels/:channel/webhooks", (c) => {
    const id = w.guildChannel(me(c), c.req.param("channel"), P.MANAGE_WEBHOOKS).id;
    return all((h) => h.channel_id === id, me(c));
  });
  r.get("/guilds/:guild/webhooks", (c) => {
    const { id } = guildOf(c, P.MANAGE_WEBHOOKS);
    return all((h) => h.guild_id === id, me(c));
  });
  r.post("/channels/:channel/webhooks", (c) =>
    json(webhook(w, createWebhook(w, me(c), c.req.param("channel"), object(c.get("body"))), me(c))),
  );

  const find = (c: C): Webhook => {
    const h = w.webhooks.get(c.req.param("hook")!);
    const token = c.req.param("token");
    if (!h) {
      throw unknown("Webhook", 10015);
    }
    if (token !== undefined) {
      if (!h.token || h.token !== token) {
        throw new ApiError(401, 50027, "Invalid Webhook Token");
      }
    } else {
      w.guild(me(c), h.guild_id, P.MANAGE_WEBHOOKS);
    }
    return h;
  };
  const byToken = (c: C) => c.req.param("token") !== undefined;
  const actorOf = (c: C) => (byToken(c) ? SYSTEM : me(c));
  for (const path of ["/webhooks/:hook", "/webhooks/:hook/:token"]) {
    r.get(path, (c) => json(webhook(w, find(c), me(c), !byToken(c))));
    r.patch(path, (c) => {
      const old = find(c);
      const b = object(c.get("body"));
      const h = { ...old };
      if (b.name !== undefined) {
        h.name = nameOf(b.name);
      }
      if (b.avatar !== undefined) {
        h.avatar = w.files.putImage("avatars", h.id, b.avatar);
      }
      if (b.channel_id != null && !byToken(c)) {
        h.channel_id = w.guildChannel(me(c), String(b.channel_id), P.MANAGE_WEBHOOKS).id;
      }
      if (w.channels.get(h.channel_id)?.guild_id !== h.guild_id) {
        throw unknown("Channel", 10003);
      }
      w.webhooks.set(h.id, h);
      told(w, h);
      if (old.channel_id !== h.channel_id) {
        told(w, old);
      }
      w.writeAudit(h.guild_id, actorOf(c), 51, h.id, {
        changes: diff({ ...old, avatar_hash: old.avatar }, { ...h, avatar_hash: h.avatar }, [
          "name",
          "avatar_hash",
          "channel_id",
        ]),
      });
      return json(webhook(w, h, me(c), !byToken(c)));
    });
    r.delete(path, (c) => {
      const h = find(c);
      w.webhooks.delete(h.id);
      told(w, h);
      w.writeAudit(h.guild_id, actorOf(c), 52, h.id, {
        changes: [{ key: "name", old_value: h.name }],
      });
      return none();
    });
  }

  // The same addresses serve the answers to commands. There the first id is the bot and not a webhook.
  const hook = "/webhooks/:hook/:token";
  const view = (c: C, m: Message) => json(wire.message(w, m, c.req.param("hook")));
  const isAnswer = (c: C) =>
    w.apps.has(c.req.param("hook")!) && !w.webhooks.has(c.req.param("hook")!);
  r.post(hook, (c) => {
    const b = object(c.get("body"));
    if (isAnswer(c)) {
      return view(
        c,
        interactions.followUp(c.req.param("hook"), c.req.param("token"), b, c.get("uploads")),
      );
    }
    const h = find(c);
    const m = execute(
      w,
      h,
      h.app_id ? b : plainParts(b, yes(c, "with_components")),
      c.get("uploads"),
      idOf(c, "thread_id"),
    );
    return yes(c, "wait") ? json(show(c, m)) : none();
  });
  r.post(`${hook}/slack`, (c) => {
    execute(w, find(c), slack(object(c.get("body"))), [], idOf(c, "thread_id"));
    return new Response("ok");
  });
  r.post(`${hook}/github`, (c) => {
    const h = find(c);
    const m = github(c.req.header("x-github-event") ?? "", object(c.get("body")));
    if (m) {
      execute(w, h, m, [], idOf(c, "thread_id"));
    }
    return none();
  });
  const sent = (c: C): Message => {
    const id = c.req.param("message")!;
    if (isAnswer(c)) {
      return interactions.find(c.req.param("hook")!, c.req.param("token")!, id);
    }
    const h = find(c);
    const m = w.messages.get(id);
    if (
      !m ||
      m.webhook_id !== h.id ||
      !m.webhook_author ||
      (idOf(c, "thread_id") && m.channel_id !== idOf(c, "thread_id"))
    ) {
      throw unknown("Message", 10008);
    }
    return m;
  };
  r.get(`${hook}/messages/:message`, (c) => view(c, sent(c)));
  r.patch(`${hook}/messages/:message`, (c) => {
    const m = sent(c);
    const b = object(c.get("body"));
    const h = w.webhooks.get(c.req.param("hook"));
    return view(
      c,
      w.rewrite(m, h && !h.app_id ? plainParts(b, yes(c, "with_components")) : b, c.get("uploads")),
    );
  });
  r.delete(`${hook}/messages/:message`, (c) => {
    w.removeMessage(sent(c));
    return none();
  });

  r.post("/channels/:channel/followers", (c) => {
    const from = w.guildChannel(me(c), c.req.param("channel"));
    const to = String(object(c.get("body")).webhook_channel_id);
    if (from.type !== 5) {
      throw invalidForm(
        "channel_id",
        "CHANNEL_FOLLOWER_INVALID_SOURCE_CHANNEL",
        "Can only follow announcement channels.",
      );
    }
    const h = createWebhook(w, me(c), to, {}, from);
    w.post(w.channels.get(to)!, h.user_id, {
      type: 12,
      content: h.name,
      reference: { type: 0, guild_id: from.guild_id, channel_id: from.id },
    });
    return json({ channel_id: from.id, webhook_id: h.id });
  });
  r.post("/channels/:channel/messages/:message/crosspost", (c) =>
    json(show(c, publish(w, self(c), c.req.param("channel"), c.req.param("message")))),
  );
}
