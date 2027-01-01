import { P } from "@sandcord/server/src/permissions.ts";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { as, openChannel, refresh, useLoad } from "./api.ts";
// Threads and forums.
import { Choice, options } from "./controls.tsx";
import { EmojiImg, withOwnEmoji } from "./extras.tsx";
import { Lock, MessageSquare, MessagesSquare, Pin, Plus } from "./icons.tsx";
import { Markdown, time } from "./markdown.tsx";
import { copy } from "./members.tsx";
import {
  type Channel,
  can,
  type Guild,
  get,
  isForum,
  type MenuItem,
  type Message,
  nameOf,
  set,
  type Tag,
  useStore,
} from "./store.ts";
import { Avatar, ask, confirm, Dialog, openMenu, openModal } from "./ui.tsx";

export const threadsOf = (g: Guild, parent: string) =>
  g.threads.filter((t) => t.parent_id === parent);
const lastTime = (t: Channel) => Number(BigInt(t.last_message_id ?? t.id) >> 22n) + 1420070400000;
const HOW_LONG: [string, string][] = [
  ["60", "1 hour"],
  ["1440", "24 hours"],
  ["4320", "3 days"],
  ["10080", "1 week"],
];

export function newThread(channel: Channel, m?: Message): void {
  const secret = !m && channel.type === 0 && can(channel.permissions, P.CREATE_PRIVATE_THREADS);
  ask(
    "Create thread",
    [
      {
        name: "name",
        label: "Thread name",
        required: true,
        max: 100,
        value: m?.content.slice(0, 40),
      },
      ...(m
        ? []
        : [{ name: "text", label: "First message", type: "textarea" as const, max: 2000 }]),
      ...(secret
        ? [
            {
              name: "secret",
              label: "Private thread",
              type: "checkbox" as const,
              hint: "Only people that you add, and moderators, can see it.",
            },
          ]
        : []),
    ],
    "Create thread",
    async (v) => {
      const t = await as(
        "POST",
        m ? `/channels/${channel.id}/messages/${m.id}/threads` : `/channels/${channel.id}/threads`,
        { name: v.name, ...(m ? {} : { type: v.secret ? 12 : channel.type === 5 ? 10 : 11 }) },
        { self: true },
      );
      if (v.text) {
        await as(
          "POST",
          `/channels/${t.id}/messages`,
          { content: withOwnEmoji(v.text) },
          { self: true },
        );
      }
      await refresh();
      await openChannel(t.id);
    },
  );
}

export function threadMenu(g: Guild, t: Channel): MenuItem[] {
  const s = get();
  const parent = g.channels.find((c) => c.id === t.parent_id);
  const manage = can(t.permissions, P.MANAGE_THREADS);
  const own = manage || t.owner_id === s.me;
  const data = t.thread_metadata!;
  const edit = (b: object) => as("PATCH", `/channels/${t.id}`, b);
  const forum = !!parent && isForum(parent);
  const tags = parent?.available_tags ?? [];
  return [
    t.member
      ? {
          label: "Leave Thread",
          onClick: () =>
            as("DELETE", `/channels/${t.id}/thread-members/@me`, undefined, { self: true }),
        }
      : {
          label: "Join Thread",
          onClick: () =>
            as("PUT", `/channels/${t.id}/thread-members/@me`, undefined, { self: true }),
        },
    {
      label: "Add a Person…",
      onClick: () =>
        ask(
          "Add a person",
          [
            {
              name: "id",
              label: "Who",
              type: "select",
              value: g.members[0]?.user.id,
              options: g.members.map((m): [string, string] => [m.user.id, nameOf(m.user, g)]),
            },
          ],
          "Add",
          (v) => as("PUT", `/channels/${t.id}/thread-members/${v.id}`),
        ),
    },
    "-",
    ...(own
      ? [
          {
            label: "Edit Thread…",
            onClick: () =>
              ask(
                "Edit thread",
                [
                  { name: "name", label: "Name", value: t.name, required: true, max: 100 },
                  {
                    name: "auto_archive_duration",
                    label: "Hide after no messages for",
                    type: "select",
                    value: String(data.auto_archive_duration),
                    options: HOW_LONG,
                  },
                  ...(manage
                    ? [
                        {
                          name: "rate_limit_per_user",
                          label: "Slow mode, in seconds",
                          type: "number" as const,
                          min: 0,
                          max: 21600,
                          value: t.rate_limit_per_user ?? 0,
                        },
                      ]
                    : []),
                ],
                "Save",
                ({ auto_archive_duration, ...v }) =>
                  edit({ ...v, auto_archive_duration: Number(auto_archive_duration) }),
              ),
          },
        ]
      : []),
    ...(own && forum && tags.length
      ? [
          {
            label: "Tags",
            children: tags.map((x): MenuItem => {
              const on = !!t.applied_tags?.includes(x.id);
              return {
                label: `${x.emoji_name ?? ""} ${x.name}`.trim(),
                checked: on,
                onClick: () =>
                  edit({
                    applied_tags: on
                      ? t.applied_tags!.filter((id) => id !== x.id)
                      : [...(t.applied_tags ?? []), x.id],
                  }),
              };
            }),
          },
        ]
      : []),
    ...(manage && forum
      ? [
          {
            label: (t.flags ?? 0) & 2 ? "Unpin Post" : "Pin Post",
            onClick: () => edit({ flags: (t.flags ?? 0) ^ 2 }),
          },
        ]
      : []),
    ...(own
      ? [
          {
            label: data.archived ? "Open Again" : "Close Thread",
            onClick: () => edit({ archived: !data.archived }),
          },
        ]
      : []),
    ...(manage
      ? [
          {
            label: data.locked ? "Unlock Thread" : "Lock Thread",
            onClick: () =>
              edit({ locked: !data.locked, ...(data.locked ? {} : { archived: true }) }),
          },
          {
            label: "Delete Thread",
            danger: true,
            onClick: () =>
              confirm(
                `Delete ${t.name}`,
                "This deletes the thread and its messages. You cannot undo it.",
                "Delete",
                async () => {
                  await as("DELETE", `/channels/${t.id}`);
                  if (get().channelId === t.id) {
                    await openChannel(t.parent_id);
                  }
                },
              ),
          },
        ]
      : []),
    "-",
    { label: "Copy Thread ID", onClick: () => copy(t.id) },
  ];
}

const go = (id: string) => {
  set({ modal: null });
  void openChannel(id);
};
export const showThreads = (id: string, by?: DOMRect) => openModal(<Threads id={id} by={by} />);
function Threads({ id, by }: { id: string; by?: DOMRect }) {
  const [q, setQ] = useState("");
  const s = useStore();
  const g = s.view!.guilds.find((x) => x.channels.some((c) => c.id === id));
  const channel = g?.channels.find((c) => c.id === id);
  if (!g || !channel) {
    return null;
  }
  const all = threadsOf(g, id)
    .filter((t) => t.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => lastTime(b) - lastTime(a));
  const part = (title: string, list: Channel[]) =>
    list.length > 0 && (
      <section>
        <h3 className="label">
          {title} — {list.length}
        </h3>
        {list.map((t) => (
          <button
            key={t.id}
            className="person"
            onClick={() => go(t.id)}
            onContextMenu={(e) => openMenu(e, threadMenu(g, t))}
          >
            <MessageSquare size={20} />
            <span>
              <b>{t.name}</b>
              <small>
                {t.message_count} messages • {time(lastTime(t), "R")}
                {t.type === 12 && " • private"}
                {t.thread_metadata!.locked && " • locked"}
              </small>
            </span>
          </button>
        ))}
      </section>
    );
  return (
    <Dialog label="Threads" className="drop" by={by} place="below">
      <header>
        <MessagesSquare size={20} />
        <h2>Threads</h2>
        <Input
          className="h-8 flex-1"
          aria-label="Search for a thread"
          placeholder="Search for Thread Name"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {can(channel.permissions, P.CREATE_PUBLIC_THREADS) && (
          <Button size="sm" onClick={() => newThread(channel)}>
            Create
          </Button>
        )}
      </header>
      <div className="fields">
        {!all.length && (
          <div className="nopins">
            <MessagesSquare size={56} />
            <h2>{q ? "No thread has this name." : "There are no threads."}</h2>
            {!q && (
              <>
                <p>
                  Stay focused on one talk with a thread. It is a small channel for a short time.
                </p>
                {can(channel.permissions, P.CREATE_PUBLIC_THREADS) && (
                  <Button onClick={() => newThread(channel)}>Create Thread</Button>
                )}
              </>
            )}
          </div>
        )}
        {part(
          "Joined",
          all.filter((t) => !t.thread_metadata!.archived && t.member),
        )}
        {part(
          "Other open threads",
          all.filter((t) => !t.thread_metadata!.archived && !t.member),
        )}
        {part(
          "Closed",
          all.filter((t) => t.thread_metadata!.archived),
        )}
      </div>
    </Dialog>
  );
}

/** The line under a message that opens its thread. */
export function ThreadChip({ t, g }: { t: Channel; g?: Guild }) {
  const now = g?.threads.find((x) => x.id === t.id) ?? t;
  return (
    <button
      className="threadchip"
      onClick={() => void openChannel(t.id)}
      onContextMenu={(e) => g && now.permissions !== undefined && openMenu(e, threadMenu(g, now))}
    >
      <MessagesSquare size={18} />
      <b>{now.name}</b>
      <span>{now.message_count ?? 0} messages ›</span>
    </button>
  );
}

// ---- Forums ----
const TagChip = ({ t, on, onClick }: { t: Tag; on?: boolean; onClick?: () => void }) => {
  const body = (
    <>
      {(t.emoji_id || t.emoji_name) && (
        <EmojiImg e={{ id: t.emoji_id, name: t.emoji_name }} size={14} />
      )}{" "}
      {t.name}
    </>
  );
  return onClick ? (
    <button className={on ? "chip on" : "chip"} aria-pressed={on} onClick={onClick}>
      {body}
    </button>
  ) : (
    <span className="chip">{body}</span>
  );
};
function newPost(forum: Channel): void {
  const tags = (forum.available_tags ?? []).filter(
    (t) => !t.moderated || can(forum.permissions, P.MANAGE_THREADS),
  );
  ask(
    "New post",
    [
      { name: "name", label: "Title", required: true, max: 100 },
      { name: "content", label: "Message", type: "textarea", required: true, max: 2000 },
      ...tags.map((t) => ({
        name: `tag${t.id}`,
        label: `${t.emoji_name ?? ""} ${t.name}`.trim(),
        type: "checkbox" as const,
      })),
    ],
    "Post",
    async (v) => {
      const t = await as(
        "POST",
        `/channels/${forum.id}/threads`,
        {
          name: v.name,
          message: { content: withOwnEmoji(v.content) },
          applied_tags: tags.filter((x) => v[`tag${x.id}`]).map((x) => x.id),
        },
        { self: true },
      );
      await refresh();
      await openChannel(t.id);
    },
  );
}
export function Forum({ channel: c, guild: g }: { channel: Channel; guild: Guild }) {
  const s = useStore();
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState(c.default_sort_order ?? 0);
  const [found] = useLoad<any>(
    `/channels/${c.id}/threads/search`,
    /^(THREAD_|MESSAGE_(CREATE|UPDATE|DELETE))/,
  );
  const key = (t: Channel) => (sort ? Number(BigInt(t.id) >> 22n) : lastTime(t));
  const pinned = (t: Channel) => Number(!!((t.flags ?? 0) & 2));
  const list = threadsOf(g, c.id)
    .filter((t) => !tags.length || tags.some((x) => t.applied_tags?.includes(x)))
    .sort(
      (a, b) =>
        pinned(b) - pinned(a) ||
        Number(a.thread_metadata!.archived) - Number(b.thread_metadata!.archived) ||
        key(b) - key(a),
    );
  return (
    <div className="forum">
      {c.topic && (
        <div className="card content">
          <Markdown text={c.topic} />
        </div>
      )}
      <div className="row">
        {BigInt(c.permissions) & P.SEND_MESSAGES ? (
          <Button onClick={() => newPost(c)}>
            <Plus size={16} /> New post
          </Button>
        ) : null}
        {(c.available_tags ?? []).map((t) => (
          <TagChip
            key={t.id}
            t={t}
            on={tags.includes(t.id)}
            onClick={() =>
              setTags(tags.includes(t.id) ? tags.filter((x) => x !== t.id) : [...tags, t.id])
            }
          />
        ))}
        <span className="space" />
        <Choice
          className="w-52"
          label="Order"
          value={String(sort)}
          onChange={(v) => setSort(Number(v))}
          list={options([
            ["0", "Newest message first"],
            ["1", "Newest post first"],
          ])}
        />
      </div>
      {list.map((t) => {
        const owner = s.server!.users.find((u) => u.id === t.owner_id);
        const first: Message | undefined = found?.first_messages.find(
          (m: Message) => m.id === t.id,
        );
        const picture = first?.attachments.find((a) => a.content_type?.startsWith("image/"));
        return (
          <button
            key={t.id}
            className={`card post${t.id in s.unread ? " fresh" : ""}`}
            onClick={() => void openChannel(t.id)}
            onContextMenu={(e) => openMenu(e, threadMenu(g, t))}
          >
            <span className="chips">
              {pinned(t) > 0 && <Pin size={14} />}
              {t.thread_metadata!.locked && <Lock size={14} />}
              {t.applied_tags?.map((id) => {
                const x = c.available_tags?.find((y) => y.id === id);
                return x && <TagChip key={id} t={x} />;
              })}
              {t.thread_metadata!.archived && <span className="chip">closed</span>}
            </span>
            <h3>{t.name}</h3>
            {first && (
              <p>
                <b>{nameOf(first.author, g)}:</b>{" "}
                {first.content ? (
                  <Markdown text={first.content.split("\n")[0]!.slice(0, 200)} small />
                ) : picture ? (
                  "picture"
                ) : (
                  "…"
                )}
              </p>
            )}
            <small>
              {owner && <Avatar user={owner} size={16} />} <MessageSquare size={14} />{" "}
              {t.message_count} • {time(lastTime(t), "R")}
            </small>
          </button>
        );
      })}
      {!list.length && (
        <p className="dim">
          {tags.length ? "No post has these tags." : "There are no posts yet. Make the first one."}
        </p>
      )}
    </div>
  );
}
