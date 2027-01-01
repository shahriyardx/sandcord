import { P } from "@sandcord/server/src/permissions.ts";
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { as, jumpTo, linkTo, loadOlder, openChannel } from "./api.ts";
import { CommandBar, CommandList, findSlashes, Runs } from "./command.tsx";
import { EMOJI, PARTS, recent, used } from "./emoji.ts";
import {
  allEmoji,
  EmojiImg,
  emojiKey,
  Forwarded,
  forward,
  INVITE,
  InviteCard,
  newPoll,
  Poll,
  StickerImg,
  showPeople,
  withOwnEmoji,
} from "./extras.tsx";
import {
  AtSign,
  BarChart3,
  Bell,
  BellOff,
  Clock,
  Copy,
  CornerUpLeft,
  Eye,
  File as FileIcon,
  Forward as ForwardIcon,
  Grid,
  Hash,
  IdCard,
  Info,
  Link2,
  Lock,
  Megaphone,
  MessageSquare,
  MessagesSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Poll as PollIcon,
  Radio,
  RadioTower,
  Reply,
  Search,
  ShieldAlert,
  Smile,
  Sparkle,
  Speaker,
  Sticker as StickerIcon,
  Trash2,
  Upload,
  UserPlus,
  Users,
  UsersRound,
  Volume2,
  X,
} from "./icons.tsx";
import { appItems, Components, dismiss, type Slash } from "./interact.tsx";
import { Gate, inGuild, interactionInfo, paint, RoleIcon, showNotify } from "./look.tsx";
import { Markdown, time } from "./markdown.tsx";
import { copy, MemberList, memberMenu, showProfile } from "./members.tsx";
import { Rich, type RichField } from "./rich.tsx";
import { RulesGate } from "./safety.tsx";
import {
  type Channel,
  can,
  channelOf,
  chatName,
  type Emoji,
  fresh,
  type Guild,
  get,
  guildOf,
  hex,
  isForum,
  isMuted,
  isThread,
  type MenuItem,
  type Message,
  muteItem,
  nameOf,
  readItem,
  type Sticker,
  set,
  useStore,
} from "./store.ts";
import { Forum, newThread, showThreads, ThreadChip, threadMenu } from "./threads.tsx";
import { Avatar, confirm, GuildIcon, mediaUrl, openMenu, Tag } from "./ui.tsx";

export const ChannelIcon = ({ type, size = 20 }: { type: number; size?: number }) =>
  type === 2 ? (
    <Volume2 size={size} />
  ) : type === 5 ? (
    <Megaphone size={size} />
  ) : type === 3 ? (
    <UsersRound size={size} />
  ) : type === 1 ? (
    <AtSign size={size} />
  ) : type === 12 ? (
    <Lock size={size} />
  ) : type === 10 || type === 11 ? (
    <MessageSquare size={size} />
  ) : type === 15 || type === 16 ? (
    <MessagesSquare size={size} />
  ) : type === 13 ? (
    <RadioTower size={size} />
  ) : (
    <Hash size={size} />
  );
const titleOf = (c: Channel) => (isPrivate(c) ? chatName(c) : c.name);
const isPrivate = (c: Channel) => c.type === 1 || c.type === 3;

/** Reads "from:ann in:general has:link hello" as Discord's search box does. */
export function searchQuery(
  text: string,
  g: Pick<Guild, "members" | "channels" | "threads">,
): string {
  const q = new URLSearchParams();
  const person = (n: string) =>
    g.members.find((m) =>
      [m.user.username, m.nick, m.user.global_name].some(
        (x) => x?.toLowerCase() === n.replace(/^@/, "").toLowerCase(),
      ),
    )?.user.id ?? "0";
  const rest = text
    .replace(
      /(?:^|\s)(from|mentions|in|has|pinned|before|after):("[^"]+"|\S+)/g,
      (_, key: string, raw: string) => {
        const v = raw.replace(/^"|"$/g, "");
        const day = (more: number) =>
          String(BigInt(Math.max(0, Date.parse(v) + more * 86400_000 - 1420070400000) || 0) << 22n);
        if (key === "from") {
          q.append("author_id", person(v));
        } else if (key === "mentions") {
          q.append("mentions", person(v));
        } else if (key === "has") {
          q.append("has", v);
        } else if (key === "pinned") {
          q.set("pinned", v);
        } else if (key === "in") {
          q.append(
            "channel_id",
            [...g.channels, ...g.threads].find((c) => c.name === v.replace(/^#/, ""))?.id ?? "0",
          );
        } else if (key === "before") {
          q.set("max_id", day(0));
        } else {
          q.set("min_id", day(1));
        }
        return " ";
      },
    )
    .replace(/\s+/g, " ")
    .trim();
  if (rest) {
    q.set("content", rest);
  }
  return q.toString();
}
export function Chat() {
  const s = useStore();
  const channel = channelOf(s);
  const guild = guildOf(s);
  const [panel, setPanel] = useState<{ title: string; list: Message[]; pins?: boolean } | null>(
    null,
  );
  const [q, setQ] = useState("");
  useEffect(() => {
    if (panel?.pins) {
      setPanel(null);
    }
  }, [channel?.id]);
  useEffect(() => {
    setPanel(null);
    setQ("");
  }, [s.guildId, s.me]);
  if (!channel) {
    return (
      <main className="chat empty">
        <p>
          {s.guildId === "home"
            ? "Choose a person on the left to write to them."
            : "You cannot see a text channel in this server."}
        </p>
      </main>
    );
  }
  const parent = isThread(channel)
    ? guild?.channels.find((c) => c.id === channel.parent_id)
    : undefined;
  const forum = isForum(channel);
  const find = async () => {
    if (guild && q.trim()) {
      const r = await as(
        "GET",
        `/guilds/${guild.id}/messages/search?include_nsfw=true&${searchQuery(q, guild)}`,
      );
      setPanel({
        title: `${r.total_results} ${r.total_results === 1 ? "result" : "results"}`,
        list: r.messages.map((x: Message[]) => x[0]),
      });
    }
  };
  return (
    <main className="chat">
      <header className="bar">
        {parent && (
          <>
            <button className="crumb" onClick={() => void openChannel(parent.id)}>
              <ChannelIcon type={parent.type} size={20} />
              {parent.name}
            </button>{" "}
            ›{" "}
          </>
        )}
        <ChannelIcon type={channel.type} size={24} />
        <h1>{titleOf(channel)}</h1>
        {channel.topic && !forum && (
          <span className="topic" title={channel.topic}>
            <Markdown text={channel.topic} small />
          </span>
        )}
        <span className="space" />
        {parent && (
          <button
            className="icon"
            aria-label="Thread options"
            title="Thread options"
            onClick={(e) => openMenu(e, threadMenu(guild!, channel))}
          >
            <MoreHorizontal size={22} />
          </button>
        )}
        {(channel.type === 0 || channel.type === 5) && (
          <button
            className="icon"
            aria-label="Threads"
            title="Threads"
            onClick={(e) => showThreads(channel.id, e.currentTarget.getBoundingClientRect())}
          >
            <MessagesSquare size={22} />
          </button>
        )}
        {guild && (
          <button
            className="icon"
            aria-label="Notifications"
            title="Notification Settings"
            onClick={(e) =>
              openMenu(e, [
                muteItem(channel.id, isThread(channel) ? "Thread" : "Channel"),
                readItem([channel.id]),
                "-",
                { label: "Server Notification Settings", onClick: () => showNotify(guild) },
              ])
            }
          >
            {isMuted(s, channel) ? <BellOff size={22} /> : <Bell size={22} />}
          </button>
        )}
        {!forum && (
          <button
            className="icon"
            aria-label="Pinned messages"
            title="Pinned messages"
            onClick={async () =>
              setPanel(
                panel?.pins
                  ? null
                  : {
                      title: "Pinned Messages",
                      pins: true,
                      list: (await as("GET", `/channels/${channel.id}/messages/pins`)).items.map(
                        (x: any) => x.message,
                      ),
                    },
              )
            }
          >
            <Pin size={22} />
          </button>
        )}
        {guild && (
          <button
            className={s.showMembers ? "icon on" : "icon"}
            aria-label="Member list"
            aria-pressed={s.showMembers}
            title="Member list"
            onClick={() => set({ showMembers: !s.showMembers })}
          >
            <Users size={22} />
          </button>
        )}
        {guild && (
          <form
            className="search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              void find().catch(() => {});
            }}
          >
            <input
              aria-label="Search messages"
              placeholder={`Search ${guild.name}`}
              title="Also: from:name  in:channel  has:link  mentions:name  pinned:true  before:2026-01-31  after:2026-01-31"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <button className="icon" aria-label="Search">
              <Search size={16} />
            </button>
          </form>
        )}
        {panel && (
          <section className={panel.pins ? "pins pinned" : "pins"} aria-label={panel.title}>
            <h2>
              <span>
                {panel.pins ? <Pin size={20} /> : <Search size={18} />}
                {panel.title}
              </span>{" "}
              <button className="icon" aria-label="Close" onClick={() => setPanel(null)}>
                <X size={18} />
              </button>
            </h2>
            {panel.list.length ? (
              panel.list.map((m) => {
                const at =
                  [...(guild?.channels ?? []), ...(guild?.threads ?? [])].find(
                    (c) => c.id === m.channel_id,
                  ) ?? channel;
                return (
                  <div key={m.id}>
                    {!panel.pins && (
                      <button
                        className="plain"
                        onClick={() => {
                          setPanel(null);
                          void jumpTo(at.id, m.id);
                        }}
                      >
                        #{at.name} • Jump
                      </button>
                    )}
                    <Row m={m} first guild={guild} channel={at} still />
                    {panel.pins && (
                      <button
                        className="plain"
                        onClick={() => {
                          setPanel(null);
                          void jumpTo(channel.id, m.id);
                        }}
                      >
                        Jump
                      </button>
                    )}
                    {panel.pins && (
                      <button
                        className="plain"
                        onClick={async () => {
                          await as("DELETE", `/channels/${channel.id}/messages/pins/${m.id}`);
                          setPanel({ ...panel, list: panel.list.filter((x) => x !== m) });
                        }}
                      >
                        Unpin
                      </button>
                    )}
                  </div>
                );
              })
            ) : panel.pins ? (
              <>
                <div className="nopins">
                  <Pin size={56} />
                  <b>This channel has no pinned messages… yet.</b>
                </div>
                <footer>
                  <b>Tip:</b>People with the right to pin can pin a message from its right-click
                  menu.
                </footer>
              </>
            ) : (
              <p>I found nothing.</p>
            )}
          </section>
        )}
      </header>
      <div className="body">
        <div className="talk">
          {forum && guild ? (
            <Forum key={channel.id} channel={channel} guild={guild} />
          ) : (
            <>
              <Gate key={`g${channel.id}`} channel={parent ?? channel}>
                <Messages key={channel.id} channel={channel} guild={guild} />
                <Composer key={`c${channel.id}${s.me}`} channel={channel} guild={guild} />
              </Gate>
            </>
          )}
        </div>
        {guild && <MemberList guild={guild} />}
      </div>
    </main>
  );
}

function Messages({ channel, guild }: { channel: Channel; guild?: Guild }) {
  const { messages, hasMore, me, runs } = useStore();
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const height = useRef(0);
  const loading = useRef(false);
  const last = useRef(0);
  const size = useRef("");
  const newest = useRef<string>(undefined);
  // Pictures and the command bar change the height later. The list stays at its end then.
  useEffect(() => {
    const el = box.current!;
    const watch = new ResizeObserver(() => {
      size.current = `${el.scrollHeight} ${el.clientHeight}`;
      if (stick.current) {
        el.scrollTop = el.scrollHeight;
      }
    });
    watch.observe(el);
    watch.observe(el.querySelector("ol")!);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = box.current!;
    const end = messages.at(-1);
    // What a person does themself always comes into view: a message, or the answer to a command.
    if (
      end &&
      end.id !== newest.current &&
      (end.author.id === me || end.interaction_metadata?.user.id === me)
    ) {
      stick.current = true;
    }
    newest.current = end?.id;
    if (stick.current) {
      el.scrollTop = el.scrollHeight;
    } else if (loading.current) {
      el.scrollTop += el.scrollHeight - height.current;
      loading.current = false;
    }
    height.current = el.scrollHeight;
  }, [messages]);
  const scroll = () => {
    const el = box.current!;
    // Only a person who scrolls up leaves the end. The browser also moves the list when a message gets shorter, for example
    // when an answer takes the place of "thinking…". Then the size is new, so that move does not count.
    const moved = size.current === `${el.scrollHeight} ${el.clientHeight}`;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (atEnd || (moved && el.scrollTop < last.current)) {
      stick.current = atEnd;
    }
    last.current = el.scrollTop;
    if (el.scrollTop < 100 && hasMore && !loading.current) {
      loading.current = true;
      height.current = el.scrollHeight;
      void loadOlder();
    }
  };
  return (
    <div className="messages" ref={box} onScroll={scroll}>
      {!hasMore && (
        <div className="start">
          <span>
            <ChannelIcon type={channel.type} size={40} />
          </span>
          <h2>
            {isPrivate(channel) || isThread(channel)
              ? titleOf(channel)
              : `Welcome to #${channel.name}!`}
          </h2>
          <p>
            {channel.type === 3
              ? `Welcome to the beginning of the ${titleOf(channel)} group.`
              : channel.type === 1
                ? `This is the start of your direct messages with ${titleOf(channel)}.`
                : isThread(channel)
                  ? "This is the start of the thread."
                  : `This is the start of the #${channel.name} channel.`}
          </p>
        </div>
      )}
      <ol>
        {messages.map((m, i) => {
          const before = messages[i - 1];
          const day = new Date(m.timestamp).toDateString();
          const newDay = !before || new Date(before.timestamp).toDateString() !== day;
          const first =
            newDay ||
            before.author.id !== m.author.id ||
            before.author.username !== m.author.username ||
            Date.parse(m.timestamp) - Date.parse(before.timestamp) > 420_000 ||
            m.type !== 0 ||
            !NORMAL.includes(before.type) ||
            m.flags & 64 ||
            before.flags & 64;
          return (
            <Fragment key={m.id}>
              <li id={`m${m.id}`}>
                {newDay && (
                  <div className="day">
                    <span>{time(Date.parse(m.timestamp), "D")}</span>
                  </div>
                )}
                <Row m={m} first={!!first} guild={guild} channel={channel} />
              </li>
              {runs.length > 0 && <Runs channel={channel.id} after={m.id} />}
            </Fragment>
          );
        })}
        <Runs channel={channel.id} end />
      </ol>
    </div>
  );
}

/** Normal, reply, slash command, command on a person or message. All other types are notices. */
const NORMAL = [0, 19, 20, 23];
const ALONE = [19, 20, 23];
const JOINED = [
  "%s joined the party.",
  "%s is here.",
  "Welcome, %s. We hope you brought pizza.",
  "A wild %s appeared.",
  "%s just landed.",
  "%s just slid into the server.",
  "Glad you're here, %s.",
];
const when = (iso: string) => {
  const d = new Date(iso);
  const days = Math.round(
    (new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400_000,
  );
  return days === 0
    ? time(+d, "t")
    : days === 1
      ? `Yesterday at ${time(+d, "t")}`
      : `${time(+d, "d")}, ${time(+d, "t")}`;
};

function Row({
  m: loaded,
  first,
  guild,
  channel,
  still = false,
}: {
  m: Message;
  first: boolean;
  guild?: Guild;
  channel: Channel;
  still?: boolean;
}) {
  const s = useStore();
  const m = fresh(loaded, s.server?.users);
  const mine = m.author.id === s.me;
  const [picking, setPicking] = useState<{ x: number; y: number } | null>(null);
  const path = `/channels/${channel.id}/messages/${m.id}`;
  const may = (p: bigint) => !guild || can(channel.permissions, p);
  const myRoles = guild?.members.find((x) => x.user.id === s.me)?.roles ?? [];
  const pinged =
    m.mention_everyone ||
    m.mentions.some((u) => u.id === s.me) ||
    m.mention_roles.some((r) => myRoles.includes(r));
  const react = (emoji: string, on = true) => (
    on && !/:\d+$/.test(emoji) && used(emoji),
    as(on ? "PUT" : "DELETE", `${path}/reactions/${encodeURIComponent(emoji)}/@me`, undefined, {
      self: true,
    }).catch(() => {})
  );
  const remove = () =>
    confirm("Delete message", "Do you want to delete this message?", "Delete", () =>
      as("DELETE", path, undefined, { self: mine }),
    );
  const canDelete = mine || (guild && may(P.MANAGE_MESSAGES));
  const system = !NORMAL.includes(m.type);
  const secret = !!(m.flags & 64);
  const top = first || ALONE.includes(m.type);
  const menu = (e: React.MouseEvent) =>
    still ||
    openMenu(
      e,
      secret
        ? [
            { label: "Copy Text", icon: <Copy size={18} />, onClick: () => copy(m.content) },
            { label: "Dismiss Message", onClick: () => dismiss(m) },
            { label: "Copy Message ID", icon: <IdCard size={18} />, onClick: () => copy(m.id) },
          ]
        : [
            ...(may(P.ADD_REACTIONS)
              ? [
                  {
                    label: "",
                    quick: recent()
                      .slice(0, 4)
                      .map((x) => ({ label: x, onClick: () => react(x) })),
                  },
                  {
                    label: "Add Reaction",
                    icon: <Smile size={18} />,
                    onClick: () => setPicking({ x: e.clientX + 200, y: e.clientY }),
                  },
                  "-" as const,
                ]
              : []),
            ...(system
              ? []
              : [
                  { label: "Reply", icon: <Reply size={18} />, onClick: () => set({ reply: m }) },
                  ...(m.poll
                    ? []
                    : [
                        {
                          label: "Forward…",
                          icon: <ForwardIcon size={18} />,
                          onClick: () => forward(m),
                        },
                      ]),
                ]),
            ...(!system &&
            !m.thread &&
            (channel.type === 0 || channel.type === 5) &&
            may(P.CREATE_PUBLIC_THREADS)
              ? [
                  {
                    label: "Create Thread",
                    icon: <MessagesSquare size={18} />,
                    onClick: () => newThread(channel, m),
                  },
                ]
              : []),
            ...(channel.type === 5 && !system && !(m.flags & 3) && (mine || may(P.MANAGE_MESSAGES))
              ? [
                  {
                    label: "Publish",
                    icon: <Megaphone size={18} />,
                    onClick: () => as("POST", `${path}/crosspost`),
                  },
                ]
              : []),
            ...(mine && m.poll && !m.poll.results.is_finalized
              ? [
                  {
                    label: "End Poll Now",
                    icon: <BarChart3 size={18} />,
                    onClick: () =>
                      as("POST", `/channels/${channel.id}/polls/${m.id}/expire`, undefined, {
                        self: true,
                      }),
                  },
                ]
              : []),
            ...(mine && !system && !m.message_snapshots && !m.poll
              ? [
                  {
                    label: "Edit Message",
                    icon: <Pencil size={18} />,
                    onClick: () => set({ editing: m.id }),
                  },
                ]
              : []),
            ...(may(P.PIN_MESSAGES) || may(P.MANAGE_MESSAGES)
              ? [
                  {
                    label: m.pinned ? "Unpin Message" : "Pin Message",
                    icon: <Pin size={18} />,
                    onClick: () =>
                      as(
                        m.pinned ? "DELETE" : "PUT",
                        `/channels/${channel.id}/messages/pins/${m.id}`,
                      ),
                  },
                ]
              : []),
            { label: "Copy Text", icon: <Copy size={18} />, onClick: () => copy(m.content) },
            {
              label: "Copy Message Link",
              icon: <Link2 size={18} />,
              onClick: () => copy(location.origin + linkTo(channel.id, m.id)),
            },
            {
              label: "Mark Unread",
              icon: <Eye size={18} />,
              onClick: () => {
                set({ unread: { ...get().unread, [channel.id]: 0 } });
              },
            },
            ...(m.content
              ? [
                  {
                    label: "Speak Message",
                    icon: <Speaker size={18} />,
                    onClick: () => {
                      speechSynthesis.cancel();
                      speechSynthesis.speak(new SpeechSynthesisUtterance(m.content));
                    },
                  },
                ]
              : []),
            ...(m.interaction_metadata
              ? [
                  {
                    label: "View Interaction Info",
                    icon: <Info size={18} />,
                    onClick: () => interactionInfo(m),
                  },
                ]
              : []),
            "-",
            ...appItems(3, m.id),
            ...(guild && m.reactions.length && may(P.MANAGE_MESSAGES)
              ? [
                  {
                    label: "Remove All Reactions",
                    icon: <Smile size={18} />,
                    danger: true,
                    onClick: () => as("DELETE", `${path}/reactions`),
                  },
                ]
              : []),
            ...(canDelete
              ? [
                  {
                    label: "Delete Message",
                    icon: <Trash2 size={18} />,
                    danger: true,
                    onClick: remove,
                  },
                ]
              : []),
            "-",
            { label: "Copy Message ID", icon: <IdCard size={18} />, onClick: () => copy(m.id) },
          ],
    );
  const person = {
    onClick: (e: React.MouseEvent) =>
      m.webhook_id && !s.server?.users.some((u) => u.id === m.author.id)
        ? undefined
        : showProfile(m.author, e),
    onContextMenu: (e: React.MouseEvent) =>
      openMenu(
        e,
        m.webhook_id
          ? [{ label: "Copy Webhook ID", onClick: () => copy(m.webhook_id) }]
          : memberMenu(m.author, guild),
      ),
  };
  const who = (
    <button className="name" {...person}>
      {nameOf(m.author, guild)}
    </button>
  );
  const place = (id?: string) => {
    const c = [...(guild?.channels ?? []), ...(guild?.threads ?? [])].find((x) => x.id === id);
    return (
      <button className="name" onClick={() => c && void openChannel(c.id)}>
        {c?.name ?? "a channel"}
      </button>
    );
  };
  if (m.type === 21) {
    return m.referenced_message ? (
      <Row m={m.referenced_message} first guild={guild} channel={channel} still />
    ) : (
      <article className="message system">
        <MessageSquare size={18} />
        <p>The first message of this thread was deleted.</p>
      </article>
    );
  }
  if (m.type === 24) {
    const f = Object.fromEntries((m.embeds[0]?.fields ?? []).map((x: any) => [x.name, x.value]));
    return (
      <article className="message system" onContextMenu={menu}>
        <ShieldAlert size={18} color="#f0b232" />
        <p>
          <b>AutoMod</b> {f.flagged_message_id ? "flagged" : "blocked"} a message of {who}
          {f.channel_id && <> in {place(f.channel_id)}</>} <time>{when(m.timestamp)}</time>
        </p>
        <div className="embed" style={{ borderColor: "#f0b232" }}>
          <div className="content">
            <Markdown text={m.embeds[0]?.description ?? ""} small />
            <small className="subtext">
              Rule: {f.rule_name}
              {f.keyword && ` • Word: ${f.keyword}`}
            </small>
          </div>
        </div>
      </article>
    );
  }
  if (m.type === 46) {
    const f = Object.fromEntries((m.embeds[0]?.fields ?? []).map((x: any) => [x.name, x.value]));
    return (
      <article className="message system" onContextMenu={menu}>
        <BarChart3 size={18} />
        <p>
          The poll of {who} <b>{f.poll_question_text}</b> has closed.{" "}
          {f.victor_answer_text ? (
            <>
              Winner: <b>{f.victor_answer_text}</b> ({f.victor_answer_votes} of {f.total_votes}{" "}
              votes).
            </>
          ) : (
            "There is no winner."
          )}{" "}
          <time>{when(m.timestamp)}</time>
        </p>
      </article>
    );
  }
  if (system) {
    return (
      <article className="message system" onContextMenu={menu}>
        {m.type === 7 ? (
          <UserPlus size={18} color="#23a55a" />
        ) : m.type === 18 ? (
          <MessagesSquare size={18} />
        ) : m.type >= 8 && m.type <= 11 ? (
          <Sparkle size={18} color="#f47fff" />
        ) : [27, 28, 29, 31].includes(m.type) ? (
          <Radio size={18} color="#23a55a" />
        ) : m.type === 6 ? (
          <Pin size={18} />
        ) : (
          <Bell size={18} />
        )}
        <p>
          {m.type === 7 ? (
            (() => {
              const [a, b] = JOINED[Number(BigInt(m.id) >> 22n) % JOINED.length]!.split("%s");
              return (
                <>
                  {a}
                  <button className="name" {...person}>
                    {nameOf(m.author, guild)}
                  </button>
                  {b}
                  {m.actor && <small> Added by {nameOf(m.actor, guild)}.</small>}
                </>
              );
            })()
          ) : m.type === 1 ? (
            <>
              {who} added <b>{m.mentions[0] && nameOf(m.mentions[0])}</b> to the group.
            </>
          ) : m.type === 2 ? (
            <>
              {who}
              {m.mentions[0]?.id === m.author.id ? (
                " left the group."
              ) : (
                <>
                  {" "}
                  removed <b>{m.mentions[0] && nameOf(m.mentions[0])}</b> from the group.
                </>
              )}
            </>
          ) : m.type === 6 ? (
            <>{who} pinned a message to this channel.</>
          ) : m.type === 18 ? (
            <>
              {who} started a thread:{" "}
              {guild?.threads.some((t) => t.id === m.message_reference?.channel_id) ? (
                place(m.message_reference?.channel_id)
              ) : (
                <b>{m.content}</b>
              )}
            </>
          ) : m.type >= 8 && m.type <= 11 ? (
            <>
              {who} just boosted the server
              {m.content && (
                <>
                  {" "}
                  <b>{m.content}</b> times
                </>
              )}
              !
              {m.type > 8 && (
                <>
                  {" "}
                  {guild?.name} has achieved <b>Level {m.type - 8}!</b>
                </>
              )}
            </>
          ) : m.type === 36 ? (
            <>
              {who} paused invites or direct messages until{" "}
              <b>{time(Date.parse(m.content), "f")}</b>.
            </>
          ) : m.type === 37 ? (
            <>{who} ended the pause of invites and direct messages.</>
          ) : m.type === 12 ? (
            <>
              {who} added <b>{m.content}</b> to this channel. Its news will show here.
            </>
          ) : m.type === 27 ? (
            <>
              {who} started the stage <b>{m.content}</b>.
            </>
          ) : m.type === 28 ? (
            <>
              {who} ended the stage <b>{m.content}</b>.
            </>
          ) : m.type === 29 ? (
            <>{who} is now a speaker.</>
          ) : m.type === 31 ? (
            <>
              {who} changed the stage topic: <b>{m.content}</b>
            </>
          ) : (
            m.content
          )}{" "}
          <time>{when(m.timestamp)}</time>
        </p>
        <Reactions m={m} react={react} />
      </article>
    );
  }
  return (
    <article
      className={`message${top ? " first" : ""}${secret ? " secret" : ""}${pinged ? " pinged" : ""}${s.reply?.id === m.id ? " replying" : ""}`}
      onContextMenu={menu}
    >
      {m.type === 19 && (
        <div
          className={m.referenced_message && !still ? "reply go" : "reply"}
          onClick={() => {
            if (m.referenced_message && !still) {
              void jumpTo(channel.id, m.referenced_message.id);
            }
          }}
        >
          {m.referenced_message ? (
            <>
              <Avatar user={m.referenced_message.author} size={16} />
              <b style={paint(m.referenced_message.author.id, guild)}>
                {nameOf(m.referenced_message.author, guild)}
              </b>
              <span>
                {m.referenced_message.content ? (
                  <Markdown
                    text={m.referenced_message.content.split("\n")[0]!.replace(/^[#>-]+ /, "")}
                    small
                  />
                ) : (
                  <em>Open the message to see it</em>
                )}
              </span>
            </>
          ) : (
            <>
              <CornerUpLeft size={12} />
              <em>The first message was deleted</em>
            </>
          )}
        </div>
      )}
      {(m.type === 20 || m.type === 23) && m.interaction_metadata && (
        <div className="reply">
          <Avatar user={m.interaction_metadata.user} size={16} />
          <b style={paint(m.interaction_metadata.user.id, guild)}>
            {nameOf(m.interaction_metadata.user, guild)}
          </b>
          <span>
            used{" "}
            <span className="mention">
              {m.type === 20 ? "/" : ""}
              {m.interaction_metadata.name}
            </span>
          </span>
        </div>
      )}
      {top ? (
        <>
          <button className="face" aria-label={`Profile of ${m.author.username}`} {...person}>
            <Avatar user={inGuild(m.author, guild)} size={40} />
          </button>
          <h3>
            <button className="name" style={paint(m.author.id, guild)} {...person}>
              {nameOf(m.author, guild)}
            </button>
            <RoleIcon id={m.author.id} g={guild} />
            <Tag user={m.author} />
            <time title={time(Date.parse(m.timestamp), "F")}>{when(m.timestamp)}</time>
          </h3>
        </>
      ) : (
        <time className="clock">{time(Date.parse(m.timestamp), "t")}</time>
      )}
      {s.editing === m.id && !still ? (
        <Editor m={m} path={path} />
      ) : (
        m.content && (
          <div className="content">
            <Markdown text={m.content} />
            {m.edited_timestamp && (
              <small className="edited" title={time(Date.parse(m.edited_timestamp), "F")}>
                {" "}
                (edited)
              </small>
            )}
          </div>
        )
      )}
      {m.message_snapshots?.map(({ message: x }: any, i: number) => (
        <Forwarded key={i}>
          {x.content && (
            <div className="content">
              <Markdown text={x.content} />
            </div>
          )}
          {x.attachments.map((a: any) => (
            <Attachment key={a.id} a={a} />
          ))}
          {x.embeds.map((e: any, n: number) => (
            <Embed key={n} e={e} />
          ))}
          {x.sticker_items?.map((t: any) => (
            <StickerImg key={t.id} s={t} />
          ))}
          {(() => {
            const at = s.view!.guilds.find((g) => g.id === m.message_reference?.guild_id);
            const c = at?.channels.find((y) => y.id === m.message_reference?.channel_id);
            return (
              <small>
                {c && <>#{c.name} • </>}
                {when(x.timestamp)}
              </small>
            );
          })()}
        </Forwarded>
      ))}
      {!!(m.flags & 128) && (
        <p className="thinking">
          <i />
          <i />
          <i /> {nameOf(m.author, guild)} is thinking…
        </p>
      )}
      {!(m.flags & 32768) &&
        m.attachments
          .filter((a) => !JSON.stringify(m.embeds).includes(a.url))
          .map((a) => <Attachment key={a.id} a={a} />)}
      {!(m.flags & 4) && m.embeds.map((e, i) => <Embed key={i} e={e} />)}
      {m.sticker_items?.map((t: any) => (
        <StickerImg key={t.id} s={t} />
      ))}
      {m.poll && <Poll m={m} channel={channel} />}
      {!still &&
        [...new Set([...m.content.matchAll(INVITE)].map((x) => x[1]!))]
          .slice(0, 3)
          .map((code) => <InviteCard key={code} code={code} />)}
      {m.components.length > 0 && <Components m={m} />}
      {secret && (
        <p className="only">
          <Eye size={14} /> Only you can see this •{" "}
          <button onClick={() => dismiss(m)}>Dismiss message</button>
        </p>
      )}
      <Reactions m={m} react={react} path={path} clean={!!guild && may(P.MANAGE_MESSAGES)} />
      {m.thread && m.thread.id !== channel.id && !still && <ThreadChip t={m.thread} g={guild} />}
      {!still && !secret && (
        <div className="tools">
          {may(P.ADD_REACTIONS) && (
            <>
              {recent()
                .slice(0, 3)
                .map((x) => (
                  <button
                    key={x}
                    className="icon quick"
                    aria-label={`React with ${x}`}
                    onClick={() => react(x)}
                  >
                    {x}
                  </button>
                ))}
              <i />
              <button
                className="icon"
                aria-label="Add reaction"
                title="Add Reaction"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPicking(picking ? null : { x: r.right, y: r.top });
                }}
              >
                <Smile size={20} />
              </button>
            </>
          )}
          {mine && !m.message_snapshots && !m.poll ? (
            <button
              className="icon"
              aria-label="Edit"
              title="Edit"
              onClick={() => set({ editing: m.id })}
            >
              <Pencil size={20} />
            </button>
          ) : (
            <button
              className="icon"
              aria-label="Reply"
              title="Reply"
              onClick={() => set({ reply: m })}
            >
              <Reply size={20} />
            </button>
          )}
          {!m.poll && (
            <button
              className="icon"
              aria-label="Forward"
              title="Forward"
              onClick={() => forward(m)}
            >
              <ForwardIcon size={20} />
            </button>
          )}
          <button className="icon" aria-label="More" title="More" onClick={(e) => menu(e)}>
            <MoreHorizontal size={20} />
          </button>
          {/* Shows while you hold Shift, and does not ask. */}
          {canDelete && (
            <button
              className="icon red fast"
              aria-label="Delete now"
              title="Delete"
              onClick={() => as("DELETE", path, undefined, { self: mine }).catch(() => {})}
            >
              <Trash2 size={20} />
            </button>
          )}
        </div>
      )}
      {picking && (
        <EmojiPicker
          at={picking}
          close={() => setPicking(null)}
          pick={(x) => {
            setPicking(null);
            void react(x);
          }}
        />
      )}
    </article>
  );
}

function Reactions({
  m,
  react,
  path,
  clean,
}: {
  m: Message;
  react: (emoji: string, on?: boolean) => unknown;
  path?: string;
  clean?: boolean;
}) {
  if (!m.reactions.length) {
    return null;
  }
  return (
    <div className="reactions">
      {m.reactions.map((r) => {
        const key = emojiKey(r.emoji);
        const at = `${path}/reactions/${encodeURIComponent(key)}`;
        return (
          <button
            key={key}
            className={r.me ? "me" : ""}
            aria-pressed={r.me}
            onClick={() => react(key, !r.me)}
            onContextMenu={(e) =>
              path &&
              openMenu(e, [
                {
                  label: "See Who Reacted",
                  onClick: () => showPeople("Reactions", () => as("GET", `${at}?limit=100`)),
                },
                ...(clean
                  ? [
                      {
                        label: "Remove This Reaction",
                        danger: true,
                        onClick: () => as("DELETE", at),
                      },
                    ]
                  : []),
              ])
            }
          >
            <EmojiImg e={r.emoji} /> <b>{r.count}</b>
          </button>
        );
      })}
    </div>
  );
}

function Editor({ m, path }: { m: Message; path: string }) {
  const [text, setText] = useState(m.content);
  const stop = () => set({ editing: null });
  const save = async () => {
    if (!text.trim() && !m.attachments.length) {
      return confirm("Delete message", "Do you want to delete this message?", "Delete", () =>
        as("DELETE", path, undefined, { self: true }),
      );
    }
    if (text !== m.content) {
      await as("PATCH", path, { content: withOwnEmoji(text) }, { self: true });
    }
    stop();
  };
  return (
    <div className="editor">
      <Rich
        autoFocus
        label="Edit message"
        value={text}
        onChange={setText}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            stop();
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void save().catch(() => {});
          }
        }}
      />
      <small>
        escape to <button onClick={stop}>cancel</button> • enter to{" "}
        <button onClick={() => void save()}>save</button>
      </small>
    </div>
  );
}

const size = (n: number) =>
  n < 1024
    ? `${n} bytes`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1048576).toFixed(2)} MB`;
function Attachment({ a }: { a: any }) {
  const url = mediaUrl(a.url);
  const [open, setOpen] = useState(!((a.flags ?? 0) & 8));
  if (/^image\//.test(a.content_type)) {
    return (
      <a
        className={open ? "image" : "image hidden"}
        href={url}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => {
          if (!open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <img src={url} alt={a.description ?? a.filename} width={a.width} height={a.height} />
      </a>
    );
  }
  if (/^video\//.test(a.content_type)) {
    return <video className="image" src={url} controls />;
  }
  return (
    <div className="file">
      <FileIcon size={32} />
      <p>
        <a href={url} target="_blank" rel="noreferrer">
          {a.filename}
        </a>
        <small>{size(a.size)}</small>
      </p>
      {/^audio\//.test(a.content_type) && <audio src={url} controls />}
    </div>
  );
}

export function Embed({ e }: { e: any }) {
  const text = (t: string) => <Markdown text={t} small />;
  return (
    <div className="embed" style={{ borderColor: e.color != null ? hex(e.color) : "#1e1f22" }}>
      <div>
        {e.author && (
          <p className="author">
            {e.author.icon_url && <img src={mediaUrl(e.author.icon_url)} alt="" />}
            {e.author.url ? (
              <a href={e.author.url} target="_blank" rel="noreferrer">
                {e.author.name}
              </a>
            ) : (
              e.author.name
            )}
          </p>
        )}
        {e.title && (
          <h4>
            {e.url ? (
              <a href={e.url} target="_blank" rel="noreferrer">
                {text(e.title)}
              </a>
            ) : (
              text(e.title)
            )}
          </h4>
        )}
        {e.description && <div className="content">{text(e.description)}</div>}
        {e.fields?.length > 0 && (
          <dl>
            {e.fields.map((f: any, i: number) => (
              <div key={i} className={f.inline ? "inline" : ""}>
                <dt>{text(f.name)}</dt>
                <dd>{text(f.value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {e.thumbnail && <img className="thumb" src={mediaUrl(e.thumbnail.url)} alt="" />}
      {e.image && <img className="big" src={mediaUrl(e.image.url)} alt="" />}
      {(e.footer || e.timestamp) && (
        <footer>
          {e.footer?.icon_url && <img src={mediaUrl(e.footer.icon_url)} alt="" />}
          {e.footer?.text}
          {e.footer?.text && e.timestamp && " • "}
          {e.timestamp && when(e.timestamp)}
        </footer>
      )}
    </div>
  );
}

export function EmojiPicker({
  at,
  pick,
  close,
  sticker,
  first = "emoji",
}: {
  at: { x: number; y: number };
  pick: (emoji: string, own?: Emoji) => void;
  close: () => void;
  sticker?: (s: Sticker) => void;
  first?: "emoji" | "stickers";
}) {
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState(first);
  const [packs, setPacks] = useState<Sticker[]>([]);
  const [over, setOver] = useState<{ name: string; body: ReactNode } | null>(null);
  const s = useStore();
  const has = (n: string) => n.toLowerCase().includes(q.toLowerCase());
  const guilds = [...(s.view?.guilds ?? [])].sort(
    (a, b) => Number(b.id === s.guildId) - Number(a.id === s.guildId),
  );
  useEffect(() => {
    const out = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) {
        close();
      }
    };
    setTimeout(() => addEventListener("mousedown", out));
    return () => removeEventListener("mousedown", out);
  }, [close]);
  useEffect(() => {
    if (tab === "stickers") {
      void as("GET", "/sticker-packs").then((r) =>
        setPacks(r.sticker_packs.flatMap((p: any) => p.stickers)),
      );
    }
  }, [tab]);
  const one = (name: string, body: ReactNode, go: () => void, key = name) => (
    <button
      key={key}
      aria-label={name}
      onMouseEnter={() => setOver({ name, body })}
      onFocus={() => setOver({ name, body })}
      onClick={go}
    >
      {body}
    </button>
  );
  const names = new Map(EMOJI.map(([n, x]) => [x, n]));
  type Part = { id: string; title: string; mark: ReactNode; list: ReactNode[] };
  const parts: Part[] =
    tab === "emoji"
      ? [
          {
            id: "recent",
            title: "Frequently Used",
            mark: <Clock size={20} />,
            list: q ? [] : recent().map((x) => one(names.get(x) ?? x, x, () => pick(x), `r${x}`)),
          },
          ...guilds.map(
            (g): Part => ({
              id: g.id,
              title: g.name,
              mark: (
                <span className="mini">
                  <GuildIcon guild={g} size={28} />
                </span>
              ),
              list: g.emojis
                .filter((e) => has(e.name))
                .map((e) =>
                  one(
                    e.name,
                    <EmojiImg e={e} size={32} />,
                    () => pick(`${e.name}:${e.id}`, e),
                    e.id,
                  ),
                ),
            }),
          ),
          ...PARTS.map(([title, from], i): Part => {
            const a = EMOJI.findIndex(([n]) => n === from);
            const b = PARTS[i + 1]
              ? EMOJI.findIndex(([n]) => n === PARTS[i + 1]![1])
              : EMOJI.length;
            return {
              id: from,
              title,
              mark: <span className="mark">{EMOJI[a]![1]}</span>,
              list: EMOJI.slice(a, b)
                .filter(([n]) => has(n))
                .map(([n, x]) => one(n, x, () => pick(x))),
            };
          }),
        ]
      : [
          ...guilds.map(
            (g): Part => ({
              id: g.id,
              title: g.name,
              mark: (
                <span className="mini">
                  <GuildIcon guild={g} size={28} />
                </span>
              ),
              list: g.stickers
                .filter((x) => has(x.name))
                .map((x) => one(x.name, <StickerImg s={x} size={86} />, () => sticker!(x), x.id)),
            }),
          ),
          {
            id: "packs",
            title: "sandcord basics",
            mark: <StickerIcon size={20} />,
            list: packs
              .filter((x) => has(x.name))
              .map((x) => one(x.name, <StickerImg s={x} size={86} />, () => sticker!(x), x.id)),
          },
        ];
  const full = parts.filter((p) => p.list.length);
  return (
    <div
      className="picker"
      ref={ref}
      role="dialog"
      aria-label={tab === "emoji" ? "Emoji" : "Stickers"}
      style={{
        left: Math.max(8, Math.min(at.x - 424, innerWidth - 432)),
        top: Math.max(8, Math.min(at.y - 440, innerHeight - 448)),
      }}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <header>
        {sticker && (
          <nav>
            {(["stickers", "emoji"] as const).map((t) => (
              <button
                key={t}
                className={t === tab ? "on" : ""}
                aria-pressed={t === tab}
                onClick={() => {
                  setTab(t);
                  setOver(null);
                }}
              >
                {t === "emoji" ? "Emoji" : "Stickers"}
              </button>
            ))}
          </nav>
        )}
        <label>
          <Search size={18} />
          <input
            autoFocus
            placeholder={tab === "emoji" ? "Find the perfect emoji" : "Find the perfect sticker"}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (tab === "emoji" && e.key === "Enter" && q && !full.length) {
                pick(q);
              }
            }}
          />
        </label>
      </header>
      <aside>
        {full.map((p) => (
          <button
            key={p.id}
            aria-label={p.title}
            title={p.title}
            onClick={() =>
              ref
                .current!.querySelector(`[data-part="${p.id}"]`)
                ?.scrollIntoView({ block: "start" })
            }
          >
            {p.mark}
          </button>
        ))}
      </aside>
      <div className={`list-${tab}`}>
        {full.map((p) => (
          <section key={p.id} data-part={p.id}>
            <h3>{p.title}</h3>
            <div>{p.list}</div>
          </section>
        ))}
        {!full.length && (
          <p>
            {tab === "emoji"
              ? "No emoji has this name. Press Enter to use the text that you pasted."
              : "No stickers."}
          </p>
        )}
      </div>
      <footer>
        {over ? (
          <>
            {over.body}
            <b>{tab === "emoji" ? `:${over.name}:` : over.name}</b>
          </>
        ) : (
          <span>{tab === "emoji" ? "Choose an emoji" : "Choose a sticker"}</span>
        )}
      </footer>
    </div>
  );
}

// ---- Writing ----
interface Hint {
  text: string;
  label: ReactNode;
  note?: string;
}
function hints(word: string, guild?: Guild): Hint[] {
  const q = word.slice(1).toLowerCase();
  const has = (n: string | null | undefined) => !!n?.toLowerCase().includes(q);
  if (word[0] === "@" && guild) {
    return [
      ...guild.members
        .filter((m) => has(m.nick) || has(m.user.username) || has(m.user.global_name))
        .slice(0, 8)
        .map((m) => ({
          text: `<@${m.user.id}>`,
          label: (
            <>
              <Avatar user={m.user} size={24} status={m.status} />
              {nameOf(m.user, guild)}
            </>
          ),
          note: m.user.username,
        })),
      ...guild.roles
        .filter((r) => r.id !== guild.id && has(r.name))
        .slice(0, 5)
        .map((r) => ({
          text: `<@&${r.id}>`,
          label: <span style={{ color: r.color ? hex(r.color) : undefined }}>@{r.name}</span>,
          note: "role",
        })),
      ...["everyone", "here"]
        .filter((x) => x.startsWith(q))
        .map((x) => ({ text: `@${x}`, label: `@${x}`, note: "all members" })),
    ];
  }
  if (word[0] === "#" && guild) {
    return guild.channels
      .filter((c) => c.type !== 4 && has(c.name))
      .slice(0, 10)
      .map((c) => ({
        text: `<#${c.id}>`,
        label: (
          <>
            <ChannelIcon type={c.type} />
            {c.name}
          </>
        ),
      }));
  }
  if (word[0] === ":" && q.length > 1) {
    return [
      ...allEmoji()
        .filter((e) => has(e.name))
        .slice(0, 8)
        .map((e) => ({
          text: `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`,
          label: (
            <>
              <EmojiImg e={e} size={22} /> :{e.name}:
            </>
          ),
        })),
      ...EMOJI.filter(([n]) => n.includes(q))
        .slice(0, 10)
        .map(([n, x]) => ({
          text: x,
          label: (
            <>
              {x} :{n}:
            </>
          ),
        })),
    ];
  }
  return [];
}

/** Text and files that are not sent yet, for each channel and person. */
const drafts = new Map<string, { text: string; files: File[] }>();
function Composer({ channel, guild }: { channel: Channel; guild?: Guild }) {
  const s = useStore();
  const key = `${channel.id} ${s.me}`;
  const [text, setText] = useState(drafts.get(key)?.text ?? "");
  const [files, setFiles] = useState<File[]>(drafts.get(key)?.files ?? []);
  const [ping, setPing] = useState(true);
  const [picker, setPicker] = useState<{ x: number; y: number; tab: "emoji" | "stickers" } | null>(
    null,
  );
  const area = useRef<RichField>(null);
  const file = useRef<HTMLInputElement>(null);
  const typed = useRef(0);
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [slash, setSlash] = useState<Slash | null>(null);
  const isCommand = text.startsWith("/") && !text.includes("\n");
  const word = isCommand ? text : /(?:^|\s)([@#:][^\s@#:]*)$/.exec(text.slice(0, caret))?.[1];
  const commands = isCommand ? findSlashes(s.commands, text) : [];
  const list: Hint[] = word && !isCommand ? hints(word, guild) : [];
  const size = commands.length || list.length;
  useEffect(() => {
    drafts.set(key, { text, files });
  }, [text, files]);
  useEffect(() => setPick(0), [word]);
  useEffect(() => {
    if (s.reply) {
      area.current?.focus();
    }
  }, [s.reply]);
  useEffect(() => {
    const put = (e: Event) => {
      setText(
        (t) => `${t}${t && !t.endsWith(" ") ? " " : ""}${(e as CustomEvent<string>).detail} `,
      );
      setTimeout(() => area.current?.focus(), 50);
    };
    addEventListener("sandcord:insert", put);
    return () => removeEventListener("sandcord:insert", put);
  }, []);
  const muted = guild?.members.find((m) => m.user.id === s.me)?.communication_disabled_until;
  const timedOut = !!muted && Date.parse(muted) > Date.now();
  if (channel.thread_metadata?.locked && !(BigInt(channel.permissions) & P.MANAGE_THREADS)) {
    return <div className="composer off">This thread is locked.</div>;
  }
  if (guild?.members.find((m) => m.user.id === s.me)?.pending) {
    return <RulesGate g={guild} />;
  }
  if (guild && !(BigInt(channel.permissions) & P.SEND_MESSAGES)) {
    return (
      <div className="composer off">
        {timedOut
          ? `You are in timeout. It ends ${time(Date.parse(muted!), "R")}.`
          : "You do not have permission to send messages in this channel."}
      </div>
    );
  }

  const insert = (value: string, from: number, to: number) => {
    setText(text.slice(0, from) + value + text.slice(to));
    setTimeout(() => {
      area.current?.focus();
      area.current?.setSelectionRange(from + value.length, from + value.length);
      setCaret(from + value.length);
    });
  };
  const take = (h: Hint) => insert(`${h.text} `, caret - word!.length, caret);
  const use = (x: Slash) => {
    setSlash(x);
    setText("");
  };
  const wait = (seconds: number) =>
    set({ slow: { ...get().slow, [`${s.me}:${channel.id}`]: Date.now() + seconds * 1000 } });
  const send = async () => {
    if (!text.trim() && !files.length) {
      return;
    }
    const before = { text, files, reply: get().reply };
    setText("");
    setFiles([]);
    set({ reply: null });
    try {
      await as(
        "POST",
        `/channels/${channel.id}/messages`,
        {
          content: withOwnEmoji(before.text.trim()),
          ...(before.reply
            ? {
                message_reference: { message_id: before.reply.id },
                allowed_mentions: { parse: ["users", "roles", "everyone"], replied_user: ping },
              }
            : {}),
        },
        { files: before.files, self: true },
      );
      typed.current = 0;
      if (channel.rate_limit_per_user && !can(channel.permissions, P.BYPASS_SLOWMODE)) {
        wait(channel.rate_limit_per_user);
      }
    } catch (e) {
      if ((e as any).body?.code === 20016) {
        wait((e as any).body.retry_after);
      }
      drafts.set(key, before);
      setText(before.text);
      setFiles(before.files);
      set({ reply: before.reply });
    }
  };
  const keys = (e: KeyboardEvent) => {
    if (size && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setPick((pick + (e.key === "ArrowDown" ? 1 : size - 1)) % size);
      return;
    }
    if (size && (e.key === "Tab" || e.key === "Enter")) {
      e.preventDefault();
      if (commands.length) {
        use(commands[pick]!);
      } else {
        take(list[pick]!);
      }
      return;
    }
    if (e.key === "Escape") {
      set({ reply: null });
    }
    if (e.key === "ArrowUp" && !text) {
      const last = s.messages.findLast(
        (m) => m.author.id === s.me && (m.type === 0 || m.type === 19),
      );
      if (last) {
        e.preventDefault();
        set({ editing: last.id });
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };
  const change = (v: string) => {
    // A space after the whole name starts the command, as Enter does.
    const whole =
      v.startsWith("/") &&
      v.endsWith(" ") &&
      findSlashes(s.commands, v).filter((x) => `/${x.name} ` === v);
    if (whole && whole.length === 1) {
      return use(whole[0]!);
    }
    setText(v);
    if (v && Date.now() - typed.current > 8000) {
      typed.current = Date.now();
      void as("POST", `/channels/${channel.id}/typing`, undefined, {
        self: true,
        quiet: true,
      }).catch(() => {});
    }
  };
  const add = (more: Iterable<File>) => setFiles([...files, ...more].slice(0, 10));
  if (slash) {
    return (
      <div className="composer">
        <CommandBar
          key={slash.name + slash.command.id}
          slash={slash}
          close={(back = "") => {
            setSlash(null);
            setText(back);
            setTimeout(() => {
              area.current?.focus();
              area.current?.setSelectionRange(back.length, back.length);
            });
          }}
        />
        <Typing guild={guild} channel={channel} />
      </div>
    );
  }
  return (
    <div
      className="composer"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        add(e.dataTransfer.files);
      }}
    >
      {commands.length > 0 && (
        <CommandList list={commands} text={text} pick={pick} setPick={setPick} take={use} />
      )}
      {list.length > 0 && (
        <ul className="hints" role="listbox">
          {list.map((h, i) => (
            <li
              key={h.text}
              role="option"
              aria-selected={i === pick}
              onMouseEnter={() => setPick(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                take(h);
              }}
            >
              {h.label}
              {h.note && <small>{h.note}</small>}
            </li>
          ))}
        </ul>
      )}
      {s.reply && (
        <div className="replybar">
          Replying to <b>{nameOf(s.reply.author, guild)}</b>
          <span className="space" />
          <button
            className={ping ? "plain on" : "plain"}
            aria-pressed={ping}
            onClick={() => setPing(!ping)}
          >
            @ {ping ? "ON" : "OFF"}
          </button>
          <button className="icon" aria-label="Stop the reply" onClick={() => set({ reply: null })}>
            <X size={16} />
          </button>
        </div>
      )}
      {files.length > 0 && (
        <div className="uploads">
          {files.map((f, i) => (
            <figure key={i}>
              {f.type.startsWith("image/") ? (
                <img src={URL.createObjectURL(f)} alt="" />
              ) : (
                <FileIcon size={48} />
              )}
              <figcaption>{f.name}</figcaption>
              <button
                className="icon red"
                aria-label={`Remove ${f.name}`}
                onClick={() => setFiles(files.filter((x) => x !== f))}
              >
                <Trash2 size={16} />
              </button>
            </figure>
          ))}
        </div>
      )}
      <div className="write">
        <button
          className="icon"
          aria-label="More"
          title="More"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const list: MenuItem[] = [
              {
                label: "Upload a File",
                icon: <Upload size={18} />,
                onClick: () => file.current?.click(),
              },
              ...(channel.type === 0 || channel.type === 5
                ? [
                    {
                      label: "Create Thread",
                      icon: <MessagesSquare size={18} />,
                      onClick: () => newThread(channel),
                    },
                  ]
                : []),
              {
                label: "Create Poll",
                icon: <PollIcon size={18} />,
                onClick: () => newPoll(channel),
              },
              {
                label: "Use Apps",
                icon: <Grid size={18} />,
                onClick: () => {
                  setText("/");
                  setTimeout(() => {
                    area.current?.focus();
                    setCaret(1);
                  }, 50);
                },
              },
            ];
            openMenu(
              {
                preventDefault() {},
                stopPropagation() {},
                clientX: r.left - 8,
                clientY: r.top - list.length * 36 - 26,
              },
              list,
            );
          }}
        >
          <Plus size={22} />
        </button>
        <input
          ref={file}
          type="file"
          tabIndex={-1}
          multiple
          aria-label="Add a file"
          onChange={(e) => {
            add(e.target.files ?? []);
            e.target.value = "";
          }}
        />
        <Rich
          ref={area}
          label="Message"
          placeholder={`Message ${channel.type === 1 ? "@" : isThread(channel) || channel.type === 3 ? "" : "#"}${titleOf(channel)}`}
          value={text}
          onKeyDown={keys}
          onChange={change}
          onCaret={setCaret}
          onFiles={add}
        />
        {(["stickers", "emoji"] as const).map((tab) => (
          <button
            key={tab}
            className="icon"
            aria-label={tab === "emoji" ? "Emoji" : "Stickers"}
            title={tab === "emoji" ? "Emoji" : "Stickers"}
            onClick={(e) => {
              const r = e.currentTarget.parentElement!.getBoundingClientRect();
              setPicker(picker?.tab === tab ? null : { x: r.right, y: r.top - 8, tab });
            }}
          >
            {tab === "emoji" ? <Smile size={22} /> : <StickerIcon size={22} />}
          </button>
        ))}
      </div>
      {picker && (
        <EmojiPicker
          key={picker.tab}
          at={picker}
          first={picker.tab}
          close={() => setPicker(null)}
          pick={(x, own) => {
            setPicker(null);
            if (!own) {
              used(x);
            }
            insert(own ? `<${own.animated ? "a" : ""}:${x}>` : x, caret, caret);
          }}
          sticker={(x) => {
            setPicker(null);
            void as(
              "POST",
              `/channels/${channel.id}/messages`,
              { sticker_ids: [x.id] },
              { self: true },
            ).catch(() => {});
          }}
        />
      )}
      <Typing guild={guild} channel={channel} />
    </div>
  );
}

const clock = (n: number) =>
  `${n >= 3600 ? `${Math.floor(n / 3600)}:` : ""}${String(Math.floor((n % 3600) / 60)).padStart(n >= 3600 ? 2 : 1, "0")}:${String(n % 60).padStart(2, "0")}`;
/** The words under the message box while slow mode is on. */
export const SlowNote = ({
  seconds,
  free,
  left,
}: {
  seconds: number;
  free: boolean;
  left: number;
}) => (
  <span
    className="slow"
    title={
      free ? "You can skip slow mode." : `Members can send one message every ${clock(seconds)}.`
    }
  >
    {!free && left > 0
      ? clock(Math.ceil(left))
      : `Slowmode is enabled${free ? ", but you are immune" : ""}.`}{" "}
    <Clock size={14} />
  </span>
);
function Typing({ guild, channel }: { guild?: Guild; channel: Channel }) {
  const s = useStore();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const names = Object.entries(s.typing)
    .filter(([, end]) => end > Date.now())
    .map(([id]) => s.server!.users.find((u) => u.id === id))
    .filter((u) => !!u)
    .map((u) => nameOf(u, guild));
  return (
    <p className="typing" aria-live="polite">
      {names.length > 0 && (
        <>
          <i />
          <i />
          <i /> <b>{names.length > 3 ? "Several people" : names.join(", ")}</b>{" "}
          {names.length === 1 ? "is" : "are"} typing…
        </>
      )}
      {!!channel.rate_limit_per_user && (
        <SlowNote
          seconds={channel.rate_limit_per_user}
          free={can(channel.permissions, P.BYPASS_SLOWMODE)}
          left={((s.slow[`${s.me}:${channel.id}`] ?? 0) - Date.now()) / 1000}
        />
      )}
    </p>
  );
}
