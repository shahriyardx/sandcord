import { AtSign, Bell, CornerUpLeft, Eye, File as FileIcon, Hash, Megaphone, Pencil, Pin, Plus, Reply, Smile, Trash2, UserPlus, Users, Volume2, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { P } from "@fakecord/server/src/permissions.ts";
import { as, loadOlder } from "./api.ts";
import { EMOJI, withEmoji } from "./emoji.ts";
import { appItems, CommandBar, Components, dismiss, type Slash, slashes } from "./interact.tsx";
import { Markdown, time } from "./markdown.tsx";
import { copy, memberMenu, showProfile } from "./members.tsx";
import { can, type Channel, channelOf, colorOf, get, type Guild, guildOf, hex, type Message, nameOf, set, useStore } from "./store.ts";
import { Avatar, confirm, mediaUrl, openMenu, Tag } from "./ui.tsx";

export const ChannelIcon = ({ type, size = 20 }: { type: number; size?: number }) => type === 2 ? <Volume2 size={size} /> : type === 5 ? <Megaphone size={size} /> : type === 1 ? <AtSign size={size} /> : <Hash size={size} />;
const titleOf = (c: Channel) => (c.type === 1 ? nameOf(c.recipients![0]!) : c.name);

export function Chat() {
  const s = useStore(), channel = channelOf(s), guild = guildOf(s), [pins, setPins] = useState<Message[] | null>(null);
  useEffect(() => setPins(null), [channel?.id]);
  if (!channel) return <main className="chat empty"><p>{s.guildId === "home" ? "Choose a person on the left to write to them." : "You cannot see a text channel in this server."}</p></main>;
  return (
    <main className="chat">
      <header className="bar">
        <ChannelIcon type={channel.type} size={24} /><h1>{titleOf(channel)}</h1>
        {channel.topic && <span className="topic" title={channel.topic}><Markdown text={channel.topic} small /></span>}
        <span className="space" />
        <button className="icon" aria-label="Pinned messages" title="Pinned messages" onClick={async () => setPins(pins ? null : (await as("GET", `/channels/${channel.id}/messages/pins`)).items.map((x: any) => x.message))}><Pin size={22} /></button>
        {guild && <button className={s.showMembers ? "icon on" : "icon"} aria-label="Member list" aria-pressed={s.showMembers} title="Member list" onClick={() => set({ showMembers: !s.showMembers })}><Users size={22} /></button>}
        {pins && (
          <section className="pins" aria-label="Pinned messages">
            <h2>Pinned messages <button className="icon" aria-label="Close" onClick={() => setPins(null)}><X size={18} /></button></h2>
            {pins.length ? pins.map((m) => <div key={m.id}><Row m={m} first guild={guild} channel={channel} still />
              <button className="plain" onClick={async () => { await as("DELETE", `/channels/${channel.id}/messages/pins/${m.id}`); setPins(pins.filter((x) => x !== m)); }}>Unpin</button></div>)
              : <p>This channel has no pinned messages.</p>}
          </section>
        )}
      </header>
      <Messages key={channel.id} channel={channel} guild={guild} />
      <Composer key={`c${channel.id}${s.me}`} channel={channel} guild={guild} />
    </main>
  );
}

function Messages({ channel, guild }: { channel: Channel; guild?: Guild }) {
  const { messages, hasMore } = useStore(), box = useRef<HTMLDivElement>(null), stick = useRef(true), height = useRef(0), loading = useRef(false), last = useRef(0);
  // Pictures and the command bar change the height later. The list stays at its end then.
  useEffect(() => {
    const el = box.current!, watch = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight; });
    watch.observe(el); watch.observe(el.querySelector("ol")!);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = box.current!;
    if (stick.current) el.scrollTop = el.scrollHeight;
    else if (loading.current) { el.scrollTop += el.scrollHeight - height.current; loading.current = false; }
    height.current = el.scrollHeight;
  }, [messages]);
  const scroll = () => {
    const el = box.current!;
    // Only a person who scrolls up leaves the end.
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (atEnd || el.scrollTop < last.current) stick.current = atEnd;
    last.current = el.scrollTop;
    if (el.scrollTop < 100 && hasMore && !loading.current) { loading.current = true; height.current = el.scrollHeight; void loadOlder(); }
  };
  return (
    <div className="messages" ref={box} onScroll={scroll}>
      {!hasMore && (
        <div className="start"><span><ChannelIcon type={channel.type} size={40} /></span>
          <h2>{channel.type === 1 ? titleOf(channel) : `Welcome to #${channel.name}!`}</h2>
          <p>{channel.type === 1 ? `This is the start of your direct messages with ${titleOf(channel)}.` : `This is the start of the #${channel.name} channel.`}</p></div>
      )}
      <ol>
        {messages.map((m, i) => {
          const before = messages[i - 1], day = new Date(m.timestamp).toDateString(), newDay = !before || new Date(before.timestamp).toDateString() !== day;
          const first = newDay || before.author.id !== m.author.id || Date.parse(m.timestamp) - Date.parse(before.timestamp) > 420_000 || m.type !== 0 || !NORMAL.includes(before.type) || m.flags & 64 || before.flags & 64;
          return <li key={m.id}>{newDay && <div className="day"><span>{time(Date.parse(m.timestamp), "D")}</span></div>}<Row m={m} first={!!first} guild={guild} channel={channel} /></li>;
        })}
      </ol>
    </div>
  );
}

/** Normal, reply, slash command, command on a person or message. All other types are notices. */
const NORMAL = [0, 19, 20, 23], ALONE = [19, 20, 23];
const JOINED = ["%s joined the party.", "%s is here.", "Welcome, %s. We hope you brought pizza.", "A wild %s appeared.", "%s just landed.", "%s just slid into the server.", "Glad you're here, %s."];
const when = (iso: string) => { const d = new Date(iso), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400_000); return days === 0 ? time(+d, "t") : days === 1 ? `Yesterday at ${time(+d, "t")}` : `${time(+d, "d")}, ${time(+d, "t")}`; };

function Row({ m, first, guild, channel, still = false }: { m: Message; first: boolean; guild?: Guild; channel: Channel; still?: boolean }) {
  const s = useStore(), mine = m.author.id === s.me, [picking, setPicking] = useState<{ x: number; y: number } | null>(null);
  const path = `/channels/${channel.id}/messages/${m.id}`, may = (p: bigint) => !guild || can(channel.permissions, p);
  const myRoles = guild?.members.find((x) => x.user.id === s.me)?.roles ?? [];
  const pinged = m.mention_everyone || m.mentions.some((u) => u.id === s.me) || m.mention_roles.some((r) => myRoles.includes(r));
  const react = (emoji: string, on = true) => as(on ? "PUT" : "DELETE", `${path}/reactions/${encodeURIComponent(emoji)}/@me`, undefined, { self: true }).catch(() => {});
  const remove = () => confirm("Delete message", "Do you want to delete this message?", "Delete", () => as("DELETE", path, undefined, { self: mine }));
  const canDelete = mine || (guild && may(P.MANAGE_MESSAGES)), system = !NORMAL.includes(m.type), secret = !!(m.flags & 64), top = first || ALONE.includes(m.type);
  const menu = (e: React.MouseEvent) => still || openMenu(e, secret ? [{ label: "Copy text", onClick: () => copy(m.content) }, { label: "Dismiss message", onClick: () => dismiss(m) }, { label: "Copy message ID", onClick: () => copy(m.id) }] : [
    { label: "Add reaction", children: ["👍", "❤️", "😂", "🎉", "👀", "🔥"].map((x) => ({ label: x, onClick: () => react(x) })) }, "-",
    ...(system ? [] : [{ label: "Reply", onClick: () => set({ reply: m }) }]),
    ...(mine && !system ? [{ label: "Edit message", onClick: () => set({ editing: m.id }) }] : []),
    ...(may(P.PIN_MESSAGES) || may(P.MANAGE_MESSAGES) ? [{ label: m.pinned ? "Unpin message" : "Pin message", onClick: () => as(m.pinned ? "DELETE" : "PUT", `/channels/${channel.id}/messages/pins/${m.id}`) }] : []),
    { label: "Copy text", onClick: () => copy(m.content) }, "-", ...appItems(3, m.id),
    ...(guild && m.reactions.length && may(P.MANAGE_MESSAGES) ? [{ label: "Remove all reactions", danger: true, onClick: () => as("DELETE", `${path}/reactions`) }] : []),
    ...(canDelete ? [{ label: "Delete message", danger: true, onClick: remove }] : []), "-",
    { label: "Copy message ID", onClick: () => copy(m.id) },
  ]);
  const person = { onClick: (e: React.MouseEvent) => showProfile(m.author, e), onContextMenu: (e: React.MouseEvent) => openMenu(e, memberMenu(m.author, guild)) };
  if (system) return (
    <article className="message system" onContextMenu={menu}>
      {m.type === 7 ? <UserPlus size={18} color="#23a55a" /> : m.type === 6 ? <Pin size={18} /> : <Bell size={18} />}
      <p>{m.type === 7 ? (() => { const [a, b] = JOINED[Number(BigInt(m.id) >> 22n) % JOINED.length]!.split("%s"); return <>{a}<button className="name" {...person}>{nameOf(m.author, guild)}</button>{b}</>; })()
        : m.type === 6 ? <><button className="name" {...person}>{nameOf(m.author, guild)}</button> pinned a message to this channel.</> : m.content} <time>{when(m.timestamp)}</time></p>
      <Reactions m={m} react={react} />
    </article>
  );
  return (
    <article className={`message${top ? " first" : ""}${secret ? " secret" : ""}${pinged ? " pinged" : ""}${s.reply?.id === m.id ? " replying" : ""}`} onContextMenu={menu}>
      {m.type === 19 && <div className="reply">{m.referenced_message
        ? <><Avatar user={m.referenced_message.author} size={16} /><b style={{ color: colorOf(m.referenced_message.author.id, guild) }}>{nameOf(m.referenced_message.author, guild)}</b><span>{m.referenced_message.content ? <Markdown text={m.referenced_message.content.split("\n")[0]!.replace(/^[#>-]+ /, "")} small /> : <em>Open the message to see it</em>}</span></>
        : <><CornerUpLeft size={12} /><em>The first message was deleted</em></>}</div>}
      {(m.type === 20 || m.type === 23) && m.interaction_metadata && <div className="reply"><Avatar user={m.interaction_metadata.user} size={16} /><b style={{ color: colorOf(m.interaction_metadata.user.id, guild) }}>{nameOf(m.interaction_metadata.user, guild)}</b><span>used <span className="mention">{m.type === 20 ? "/" : ""}{m.interaction_metadata.name}</span></span></div>}
      {top
        ? <><button className="face" aria-label={`Profile of ${m.author.username}`} {...person}><Avatar user={m.author} size={40} /></button>
          <h3><button className="name" style={{ color: colorOf(m.author.id, guild) }} {...person}>{nameOf(m.author, guild)}</button><Tag user={m.author} /><time title={time(Date.parse(m.timestamp), "F")}>{when(m.timestamp)}</time></h3></>
        : <time className="clock">{time(Date.parse(m.timestamp), "t")}</time>}
      {s.editing === m.id && !still ? <Editor m={m} path={path} /> : m.content && <div className="content"><Markdown text={m.content} />{m.edited_timestamp && <small className="edited" title={time(Date.parse(m.edited_timestamp), "F")}> (edited)</small>}</div>}
      {!!(m.flags & 128) && <p className="thinking"><i /><i /><i /> {nameOf(m.author, guild)} is thinking…</p>}
      {!(m.flags & 32768) && m.attachments.filter((a) => !JSON.stringify(m.embeds).includes(a.url)).map((a) => <Attachment key={a.id} a={a} />)}
      {!(m.flags & 4) && m.embeds.map((e, i) => <Embed key={i} e={e} />)}
      {m.components.length > 0 && <Components m={m} />}
      {secret && <p className="only"><Eye size={14} /> Only you can see this • <button onClick={() => dismiss(m)}>Dismiss message</button></p>}
      <Reactions m={m} react={react} />
      {!still && !secret && (
        <div className="tools">
          {may(P.ADD_REACTIONS) && <button className="icon" aria-label="Add reaction" title="Add reaction" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPicking(picking ? null : { x: r.right, y: r.top }); }}><Smile size={18} /></button>}
          {mine && <button className="icon" aria-label="Edit" title="Edit" onClick={() => set({ editing: m.id })}><Pencil size={18} /></button>}
          <button className="icon" aria-label="Reply" title="Reply" onClick={() => set({ reply: m })}><Reply size={18} /></button>
          {canDelete && <button className="icon red" aria-label="Delete" title="Delete. Hold Shift to skip the question." onClick={(e) => (e.shiftKey ? as("DELETE", path, undefined, { self: mine }) : remove())}><Trash2 size={18} /></button>}
        </div>
      )}
      {picking && <EmojiPicker at={picking} close={() => setPicking(null)} pick={(x) => { setPicking(null); void react(x); }} />}
    </article>
  );
}

function Reactions({ m, react }: { m: Message; react: (emoji: string, on?: boolean) => unknown }) {
  if (!m.reactions.length) return null;
  return <div className="reactions">{m.reactions.map((r) => <button key={r.emoji.name} className={r.me ? "me" : ""} aria-pressed={r.me} onClick={() => react(r.emoji.name, !r.me)}>{r.emoji.name} <b>{r.count}</b></button>)}</div>;
}

function Editor({ m, path }: { m: Message; path: string }) {
  const [text, setText] = useState(m.content), stop = () => set({ editing: null });
  const save = async () => {
    if (!text.trim() && !m.attachments.length) return confirm("Delete message", "Do you want to delete this message?", "Delete", () => as("DELETE", path, undefined, { self: true }));
    if (text !== m.content) await as("PATCH", path, { content: withEmoji(text) }, { self: true });
    stop();
  };
  return (
    <div className="editor">
      <textarea autoFocus aria-label="Edit message" rows={Math.min(12, text.split("\n").length)} value={text} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.setSelectionRange(text.length, text.length)}
        onKeyDown={(e) => { if (e.key === "Escape") stop(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void save().catch(() => {}); } }} />
      <small>escape to <button onClick={stop}>cancel</button> • enter to <button onClick={() => void save()}>save</button></small>
    </div>
  );
}

const size = (n: number) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
function Attachment({ a }: { a: any }) {
  const url = mediaUrl(a.url), [open, setOpen] = useState(!a.filename.startsWith("SPOILER_"));
  if (/^image\//.test(a.content_type)) return <a className={open ? "image" : "image hidden"} href={url} target="_blank" rel="noreferrer" onClick={(e) => { if (!open) { e.preventDefault(); setOpen(true); } }}><img src={url} alt={a.description ?? a.filename} width={a.width} height={a.height} /></a>;
  if (/^video\//.test(a.content_type)) return <video className="image" src={url} controls />;
  return (
    <div className="file"><FileIcon size={32} /><p><a href={url} target="_blank" rel="noreferrer">{a.filename}</a><small>{size(a.size)}</small></p>
      {/^audio\//.test(a.content_type) && <audio src={url} controls />}</div>
  );
}

function Embed({ e }: { e: any }) {
  const text = (t: string) => <Markdown text={t} small />;
  return (
    <div className="embed" style={{ borderColor: e.color != null ? hex(e.color) : "#1e1f22" }}>
      <div>
        {e.author && <p className="author">{e.author.icon_url && <img src={mediaUrl(e.author.icon_url)} alt="" />}{e.author.url ? <a href={e.author.url} target="_blank" rel="noreferrer">{e.author.name}</a> : e.author.name}</p>}
        {e.title && <h4>{e.url ? <a href={e.url} target="_blank" rel="noreferrer">{text(e.title)}</a> : text(e.title)}</h4>}
        {e.description && <div className="content">{text(e.description)}</div>}
        {e.fields?.length > 0 && <dl>{e.fields.map((f: any, i: number) => <div key={i} className={f.inline ? "inline" : ""}><dt>{text(f.name)}</dt><dd>{text(f.value)}</dd></div>)}</dl>}
      </div>
      {e.thumbnail && <img className="thumb" src={mediaUrl(e.thumbnail.url)} alt="" />}
      {e.image && <img className="big" src={mediaUrl(e.image.url)} alt="" />}
      {(e.footer || e.timestamp) && <footer>{e.footer?.icon_url && <img src={mediaUrl(e.footer.icon_url)} alt="" />}{e.footer?.text}{e.footer?.text && e.timestamp && " • "}{e.timestamp && when(e.timestamp)}</footer>}
    </div>
  );
}

export function EmojiPicker({ at, pick, close }: { at: { x: number; y: number }; pick: (emoji: string) => void; close: () => void }) {
  const [q, setQ] = useState(""), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    setTimeout(() => addEventListener("mousedown", out)); return () => removeEventListener("mousedown", out);
  }, [close]);
  return (
    <div className="picker" ref={ref} role="dialog" aria-label="Emoji" style={{ left: Math.max(8, Math.min(at.x - 340, innerWidth - 348)), top: Math.max(8, Math.min(at.y - 330, innerHeight - 340)) }} onKeyDown={(e) => e.key === "Escape" && close()}>
      <input autoFocus placeholder="Find an emoji, or paste one" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && q && !EMOJI.some(([n]) => n.includes(q))) pick(q); }} />
      <div>{EMOJI.filter(([n]) => n.includes(q.toLowerCase())).map(([n, x]) => <button key={n} title={`:${n}:`} aria-label={n} onClick={() => pick(x)}>{x}</button>)}</div>
    </div>
  );
}

// ---- Writing ----
interface Hint { text: string; label: ReactNode; note?: string; slash?: Slash }
function hints(word: string, guild?: Guild): Hint[] {
  const q = word.slice(1).toLowerCase(), has = (n: string | null | undefined) => !!n?.toLowerCase().includes(q);
  if (word[0] === "@" && guild) return [
    ...guild.members.filter((m) => has(m.nick) || has(m.user.username) || has(m.user.global_name)).slice(0, 8).map((m) => ({ text: `<@${m.user.id}>`, label: <><Avatar user={m.user} size={24} status={m.status} />{nameOf(m.user, guild)}</>, note: m.user.username })),
    ...guild.roles.filter((r) => r.id !== guild.id && has(r.name)).slice(0, 5).map((r) => ({ text: `<@&${r.id}>`, label: <span style={{ color: r.color ? hex(r.color) : undefined }}>@{r.name}</span>, note: "role" })),
    ...["everyone", "here"].filter((x) => x.startsWith(q)).map((x) => ({ text: `@${x}`, label: `@${x}`, note: "all members" })),
  ];
  if (word[0] === "#" && guild) return guild.channels.filter((c) => c.type !== 4 && has(c.name)).slice(0, 10).map((c) => ({ text: `<#${c.id}>`, label: <><ChannelIcon type={c.type} />{c.name}</> }));
  if (word[0] === ":" && q.length > 1) return EMOJI.filter(([n]) => n.includes(q)).slice(0, 10).map(([n, x]) => ({ text: x, label: <>{x} :{n}:</> }));
  return [];
}

function Composer({ channel, guild }: { channel: Channel; guild?: Guild }) {
  const s = useStore(), [text, setText] = useState(""), [files, setFiles] = useState<File[]>([]), [ping, setPing] = useState(true), [picker, setPicker] = useState<{ x: number; y: number } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null), typed = useRef(0), [caret, setCaret] = useState(0), [pick, setPick] = useState(0);
  const [slash, setSlash] = useState<Slash | null>(null);
  const isCommand = text.startsWith("/") && !text.includes("\n"), word = isCommand ? text : /(?:^|\s)([@#:][^\s@#:]*)$/.exec(text.slice(0, caret))?.[1];
  const list: Hint[] = !word ? [] : !isCommand ? hints(word, guild)
    : slashes(s.commands).filter((x) => `/${x.name}`.startsWith(word.trimEnd().toLowerCase())).slice(0, 25).map((x) => ({ text: `/${x.name}${x.command.id}`, label: <><Avatar user={x.command.bot} size={24} /><b>/{x.name}</b> {x.description}</>, note: x.command.bot.username, slash: x }));
  useEffect(() => setPick(0), [word]);
  useEffect(() => { if (s.reply) area.current?.focus(); }, [s.reply]);
  useLayoutEffect(() => { const a = area.current; if (a) { a.style.height = "auto"; a.style.height = `${Math.min(a.scrollHeight, innerHeight / 2)}px`; } }, [text]);
  const muted = guild?.members.find((m) => m.user.id === s.me)?.communication_disabled_until, timedOut = !!muted && Date.parse(muted) > Date.now();
  if (guild && !(BigInt(channel.permissions) & P.SEND_MESSAGES)) return <div className="composer off">{timedOut ? `You are in timeout. It ends ${time(Date.parse(muted!), "R")}.` : "You do not have permission to send messages in this channel."}</div>;

  const insert = (value: string, from: number, to: number) => { setText(text.slice(0, from) + value + text.slice(to)); setTimeout(() => { area.current?.focus(); area.current?.setSelectionRange(from + value.length, from + value.length); setCaret(from + value.length); }); };
  const take = (h: Hint) => h.slash ? (setSlash(h.slash), setText("")) : insert(`${h.text} `, caret - word!.length, caret);
  const send = async () => {
    if (!text.trim() && !files.length) return;
    const before = { text, files, reply: get().reply };
    setText(""); setFiles([]); set({ reply: null });
    try {
      await as("POST", `/channels/${channel.id}/messages`, {
        content: withEmoji(before.text.trim()), ...(before.reply ? { message_reference: { message_id: before.reply.id }, allowed_mentions: { parse: ["users", "roles", "everyone"], replied_user: ping } } : {}),
      }, { files: before.files, self: true });
      typed.current = 0;
    } catch { setText(before.text); setFiles(before.files); set({ reply: before.reply }); }
  };
  const keys = (e: KeyboardEvent) => {
    if (list.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setPick((pick + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length); return; }
    if (list.length && (e.key === "Tab" || e.key === "Enter")) { e.preventDefault(); take(list[pick]!); return; }
    if (e.key === "Escape") set({ reply: null });
    if (e.key === "ArrowUp" && !text) { const last = s.messages.findLast((m) => m.author.id === s.me && (m.type === 0 || m.type === 19)); if (last) { e.preventDefault(); set({ editing: last.id }); } }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
  };
  const change = (v: string) => {
    setText(v);
    if (v && Date.now() - typed.current > 8000) { typed.current = Date.now(); void as("POST", `/channels/${channel.id}/typing`, undefined, { self: true, quiet: true }).catch(() => {}); }
  };
  const add = (more: Iterable<File>) => setFiles([...files, ...more].slice(0, 10));
  if (slash) return <div className="composer"><CommandBar slash={slash} close={() => { setSlash(null); setTimeout(() => area.current?.focus()); }} /><Typing guild={guild} /></div>;
  return (
    <div className="composer" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
      {list.length > 0 && <ul className="hints" role="listbox">{list.map((h, i) => <li key={h.text} role="option" aria-selected={i === pick} onMouseEnter={() => setPick(i)} onMouseDown={(e) => { e.preventDefault(); take(h); }}>{h.label}{h.note && <small>{h.note}</small>}</li>)}</ul>}
      {s.reply && <div className="replybar">Replying to <b>{nameOf(s.reply.author, guild)}</b><span className="space" /><button className={ping ? "plain on" : "plain"} aria-pressed={ping} onClick={() => setPing(!ping)}>@ {ping ? "ON" : "OFF"}</button><button className="icon" aria-label="Stop the reply" onClick={() => set({ reply: null })}><X size={16} /></button></div>}
      {files.length > 0 && <div className="uploads">{files.map((f, i) => <figure key={i}>{f.type.startsWith("image/") ? <img src={URL.createObjectURL(f)} alt="" /> : <FileIcon size={48} />}<figcaption>{f.name}</figcaption><button className="icon red" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x !== f))}><Trash2 size={16} /></button></figure>)}</div>}
      <div className="write">
        <label className="icon" title="Add a file"><Plus size={22} /><input type="file" multiple aria-label="Add a file" onChange={(e) => { add(e.target.files ?? []); e.target.value = ""; }} /></label>
        <textarea ref={area} rows={1} maxLength={2000} aria-label="Message" placeholder={`Message ${channel.type === 1 ? "@" : "#"}${titleOf(channel)}`} value={text} onKeyDown={keys}
          onChange={(e) => { change(e.target.value); setCaret(e.target.selectionStart); }} onSelect={(e) => setCaret(e.currentTarget.selectionStart)} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files); } }} />
        <button className="icon" aria-label="Emoji" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPicker(picker ? null : { x: r.right, y: r.top }); }}><Smile size={22} /></button>
      </div>
      {picker && <EmojiPicker at={picker} close={() => setPicker(null)} pick={(x) => { setPicker(null); insert(x, caret, caret); }} />}
      <Typing guild={guild} />
    </div>
  );
}

function Typing({ guild }: { guild?: Guild }) {
  const s = useStore(), [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const names = Object.entries(s.typing).filter(([, end]) => end > Date.now()).map(([id]) => s.server!.users.find((u) => u.id === id)).filter((u) => !!u).map((u) => nameOf(u, guild));
  return <p className="typing" aria-live="polite">{names.length > 0 && <><i /><i /><i /> <b>{names.length > 3 ? "Several people" : names.join(", ")}</b> {names.length === 1 ? "is" : "are"} typing…</>}</p>;
}
