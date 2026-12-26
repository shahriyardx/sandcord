// Emoji, stickers, polls, forwards, invites and events: the smaller things in and around messages.
import { Button } from "@/components/ui/button";
import { CalendarDays, Forward, MapPin, Volume2, X } from "./icons.tsx";
import { type ReactNode, useEffect, useState } from "react";
import { P } from "@sandcord/server/src/permissions.ts";
import { as, control, openGuild, useLoad } from "./api.ts";
import { withEmoji } from "./emoji.ts";
import { time } from "./markdown.tsx";
import { copy } from "./members.tsx";
import { can, type Channel, type Emoji, get, type Guild, guildOf, hex, isText, type Message, nameOf, set, type Sticker, toast, type User, useStore } from "./store.ts";
import { ask, Avatar, CloseButton, confirm, Dialog, GuildIcon, openModal } from "./ui.tsx";

// ---- Emoji and stickers ----
interface AnyEmoji { id?: string | null; name?: string | null; animated?: boolean }
export const EmojiImg = ({ e, size = 20 }: { e: AnyEmoji; size?: number }) => e.id
  ? <img className="emoji" src={`/cdn/emojis/${e.id}.${e.animated ? "gif" : "png"}`} alt={`:${e.name}:`} title={`:${e.name}:`} width={size} height={size} />
  : <>{e.name}</>;
/** The form that a reaction has in an address. */
export const emojiKey = (e: AnyEmoji) => (e.id ? `${e.name}:${e.id}` : e.name!);
export const allEmoji = (): Emoji[] => get().view?.guilds.flatMap((g) => g.emojis) ?? [];
/** Changes :party: into the text form of a server emoji. */
export const withOwnEmoji = (text: string) => withEmoji(text).replace(/(?<!<a?):(\w{2,32}):(?!\d+>)/g, (all, name) => { const e = allEmoji().find((x) => x.name === name); return e ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : all; });
/** Reads an emoji that a person typed: the emoji itself, or :its_name:. */
export function parseEmoji(text: string | undefined): { id: string | null; name: string } | null {
  const t = withOwnEmoji((text ?? "").trim()), own = /^<a?:(\w+):(\d+)>$/.exec(t);
  return own ? { id: own[2]!, name: own[1]! } : t ? { id: null, name: t } : null;
}
export const emojiText = (e?: AnyEmoji | null) => (e?.id ? `:${e.name}:` : e?.name ?? "");
export const stickerUrl = (id: string, format = 1) => `/cdn/stickers/${id}.${format === 4 ? "gif" : "png"}`;
export const StickerImg = ({ s, size = 160 }: { s: Pick<Sticker, "id" | "name" | "format_type">; size?: number }) => s.format_type === 3
  ? <span className="sticker" title={s.name}>{s.name} (moving picture)</span> : <img className="sticker" src={stickerUrl(s.id, s.format_type)} alt={s.name} title={s.name} width={size} height={size} />;

/** A small window with a list of people, for reactions and polls. */
export function showPeople(title: string, load: () => Promise<User[]>): void { openModal(<People title={title} load={load} />); }
function People({ title, load }: { title: string; load: () => Promise<User[]> }) {
  const g = guildOf(useStore()), [list, setList] = useState<User[] | null>(null);
  useEffect(() => { load().then(setList, () => setList([])); }, []);
  return <Dialog label={title}><header><h2>{title}</h2></header><div className="fields"><div className="people">{list?.map((u) => <div key={u.id} className="person"><Avatar user={u} /><span><b>{nameOf(u, g)}</b><small>{u.username}</small></span></div>)}{list && !list.length && <p>Nobody.</p>}</div></div></Dialog>;
}

// ---- Polls ----
export const newPoll = (channel: Channel) => ask("Create a poll", [
  { name: "question", label: "Question", required: true, max: 300 },
  { name: "answers", label: "Answers", type: "textarea", required: true, placeholder: "One answer on each line", hint: "Up to 10. Start a line with an emoji to show it." },
  { name: "duration", label: "Ends after", type: "select", value: "24", options: [["1", "1 hour"], ["4", "4 hours"], ["8", "8 hours"], ["24", "24 hours"], ["72", "3 days"], ["168", "1 week"], ["336", "2 weeks"]] },
  { name: "many", label: "People can choose more than one answer", type: "checkbox" },
], "Post", (v) => as("POST", `/channels/${channel.id}/messages`, { poll: {
  question: { text: v.question }, duration: Number(v.duration), allow_multiselect: !!v.many,
  answers: String(v.answers).split("\n").map((x) => x.trim()).filter(Boolean).map((line) => {
    const m = /^(\p{Extended_Pictographic}\S*|:\w+:)\s+(.+)$/u.exec(line), emoji = m && parseEmoji(m[1]);
    return { poll_media: { text: m && emoji ? m[2] : line, ...(emoji ? { emoji } : {}) } };
  }),
} }, { self: true }));

export function Poll({ m, channel }: { m: Message; channel: Channel }) {
  const s = useStore(), p = m.poll, done = p.results.is_finalized, count = (id: number) => p.results.answer_counts.find((c: any) => c.id === id), total: number = p.results.answer_counts.reduce((n: number, c: any) => n + c.count, 0);
  const mine: number[] = p.results.answer_counts.filter((c: any) => c.me_voted).map((c: any) => c.id), [pick, setPick] = useState<number[]>([]), [peek, setPeek] = useState(false), open = !done && !mine.length && !peek;
  const vote = (answer_ids: number[]) => control("poll/vote", { user_id: s.me, channel_id: channel.id, message_id: m.id, answer_ids }).then(() => setPick([]), () => {});
  return (
    <section className="poll" aria-label="Poll">
      <h4>{p.question.text}</h4><p>{done ? "The poll is closed." : p.allow_multiselect ? "Select one or more answers" : "Select one answer"}</p>
      {p.answers.map((a: any) => { const c = count(a.answer_id), share = total ? Math.round(((c?.count ?? 0) / total) * 100) : 0, on = open ? pick.includes(a.answer_id) : !!c?.me_voted; return (
        <button key={a.answer_id} className={on ? "answer on" : "answer"} aria-pressed={on} onClick={() => open ? setPick(p.allow_multiselect ? (on ? pick.filter((x) => x !== a.answer_id) : [...pick, a.answer_id]) : [a.answer_id])
          : showPeople(`Votes for “${a.poll_media.text}”`, async () => (await as("GET", `/channels/${channel.id}/polls/${m.id}/answers/${a.answer_id}`)).users)}>
          {!open && <i style={{ width: `${share}%` }} />}{a.poll_media.emoji && <EmojiImg e={a.poll_media.emoji} />}<span>{a.poll_media.text}</span>{!open && <b>{c?.count ?? 0} ({share}%)</b>}</button>); })}
      <footer><span>{total} {total === 1 ? "vote" : "votes"} • {done ? "closed" : `ends ${time(Date.parse(p.expiry), "R")}`}</span><span className="space" />
        {!done && (open ? <><button className="plain" onClick={() => setPeek(true)}>Show results</button><Button disabled={!pick.length} onClick={() => vote(pick)}>Vote</Button></>
          : mine.length ? <button className="plain" onClick={() => vote([])}>Remove vote</button> : <button className="plain" onClick={() => setPeek(false)}>Back to vote</button>)}</footer>
    </section>
  );
}

// ---- Forwards ----
export const forward = (m: Message) => {
  const places: [string, string][] = get().view!.guilds.flatMap((g) => [...g.channels, ...g.threads].filter((c) => isText(c) && BigInt(c.permissions) & P.SEND_MESSAGES).map((c): [string, string] => [c.id, `${g.name} / #${c.name}`])).concat(get().view!.dms.map((c): [string, string] => [c.id, `@${nameOf(c.recipients![0]!)}`]));
  ask("Forward message", [{ name: "to", label: "To", type: "select", value: places[0]?.[0], options: places }, { name: "text", label: "Your message", placeholder: "Optional", max: 2000 }], "Send", async (v) => {
    await as("POST", `/channels/${v.to}/messages`, { message_reference: { type: 1, channel_id: m.channel_id, message_id: m.id } }, { self: true });
    if (v.text) await as("POST", `/channels/${v.to}/messages`, { content: withOwnEmoji(v.text) }, { self: true });
    toast("Message sent.");
  });
};
export const Forwarded = ({ children }: { children: ReactNode }) => <div className="forwarded"><small><Forward size={14} /> Forwarded</small>{children}</div>;

// ---- Invites ----
export const inviteLink = (code: string) => `${location.origin}/invite/${code}`;
export const INVITE = /(?:discord\.gg|discord(?:app)?\.com\/invite|(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/invite)\/([\w-]{2,})/g;
export const newInvite = (channel: Pick<Channel, "id" | "name">, g?: Guild) => ask(`Invite people to #${channel.name}`, [
  { name: "max_age", label: "Stops after", type: "select", value: "604800", options: [["1800", "30 minutes"], ["3600", "1 hour"], ["21600", "6 hours"], ["43200", "12 hours"], ["86400", "1 day"], ["604800", "7 days"], ["0", "Never"]] },
  { name: "max_uses", label: "Number of uses", type: "select", value: "0", options: [["0", "No limit"], ...[1, 5, 10, 25, 50, 100].map((n): [string, string] => [String(n), String(n)])] },
  { name: "temporary", label: "Members stay only while they are online", type: "checkbox" },
  ...(g ? [{ name: "role_ids", label: "Give these roles", type: "multi" as const, options: g.roles.filter((r) => r.id !== g.id && !r.managed).map((r): [string, string] => [r.id, r.name]), icon: (id: string) => { const r = g.roles.find((x) => x.id === id); return <i className="dot" style={{ background: r?.color ? hex(r.color) : "#99aab5" }} />; }, placeholder: "No roles" }] : []),
  { name: "only", label: "Only for these people", type: "multi", options: get().server!.users.filter((u) => !u.bot).map((u): [string, string] => [u.id, u.username]), icon: (id) => { const u = get().server!.users.find((x) => x.id === id); return u && <Avatar user={u} size={20} />; }, placeholder: "Everyone", hint: "For all others the invite does not exist." },
], "Create invite", async (v) => {
  const i = await as("POST", `/channels/${channel.id}/invites`, { max_age: Number(v.max_age), max_uses: Number(v.max_uses), temporary: v.temporary, unique: true, ...(v.role_ids?.length ? { role_ids: v.role_ids } : {}) });
  if (v.only?.length) await as("POST", `/invites/${i.code}/target-users/bulk-add`, { user_ids: v.only });
  void copy(inviteLink(i.code));
  ask("Invite created", [{ name: "link", label: "The link is in your clipboard", value: inviteLink(i.code) }], "OK", () => {});
});
export async function joinByInvite(code: string): Promise<void> {
  const m = await as("GET", `/invites/${encodeURIComponent(code)}`);
  if (!get().view!.guilds.some((g) => g.id === m.guild.id)) await control("join", { invite: code, user_id: get().me });
  await openGuild(m.guild.id);
}
/** An invite link in a message shows the server and a button. */
export function InviteCard({ code }: { code: string }) {
  const s = useStore(), [i] = useLoad<any>(`/invites/${code}?with_counts=true`, undefined, { gone: true }), inside = i?.guild && s.view!.guilds.some((g) => g.id === i.guild.id);
  if (!i) return null;
  return (
    <div className="card invite"><small>{i.gone ? "This invite does not work" : inside ? "You are in this server" : "You have an invite to a server"}</small>
      {i.gone ? <p>It is wrong, or it has expired.</p> : <div className="person"><span className="mini"><GuildIcon guild={i.guild} size={40} /></span><span><b>{i.guild.name}</b><small>{i.approximate_presence_count} online • {i.approximate_member_count} members</small></span>
        <Button variant="success" onClick={() => joinByInvite(code).catch(() => {})}>{inside ? "Open" : "Join"}</Button></div>}</div>
  );
}

// ---- Events ----
const local = (ms: number) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
export function editEvent(g: Guild, e?: any): void {
  const places: [string, string][] = [["", "Another place"], ...g.channels.filter((c) => c.type === 2 || c.type === 13).map((c): [string, string] => [c.id, c.name])];
  const hour = Math.ceil(Date.now() / 3600_000) * 3600_000;
  ask(e ? "Edit event" : "Create event", [
    { name: "name", label: "Name", required: true, max: 100, value: e?.name }, { name: "channel", label: "Where", type: "select", value: e?.channel_id ?? "", options: places },
    { name: "location", label: "Place, if it is not a channel", max: 100, value: e?.entity_metadata?.location ?? "Online" },
    { name: "start", label: "Start", type: "datetime-local", required: true, value: local(e ? Date.parse(e.scheduled_start_time) : hour + 3600_000) },
    { name: "end", label: "End", type: "datetime-local", value: e && !e.scheduled_end_time ? "" : local(e ? Date.parse(e.scheduled_end_time) : hour + 7200_000), hint: "Needed for a place that is not a channel." },
    { name: "description", label: "Description", type: "textarea", max: 1000, value: e?.description ?? "" }, { name: "image", label: "Picture", type: "file" },
  ], "Save", (v) => {
    const c = g.channels.find((x) => x.id === v.channel), start = new Date(v.start).toISOString();
    return as(e ? "PATCH" : "POST", `/guilds/${g.id}/scheduled-events${e ? `/${e.id}` : ""}`, {
      name: v.name, description: v.description || null, privacy_level: 2, entity_type: !c ? 3 : c.type === 13 ? 1 : 2, channel_id: c?.id ?? null, ...(c ? {} : { entity_metadata: { location: v.location } }),
      ...(e && start === e.scheduled_start_time.replace(/\.\d+\+00:00$/, ".000Z") ? {} : { scheduled_start_time: start }), ...(v.end ? { scheduled_end_time: new Date(v.end).toISOString() } : {}), ...(v.image ? { image: v.image } : {}),
    });
  });
}
export const showEvents = (id: string) => openModal(<Events id={id} />);
function Events({ id }: { id: string }) {
  const s = useStore(), g = s.view?.guilds.find((x) => x.id === id), [list] = useLoad<any[]>(`/guilds/${id}/scheduled-events?with_user_count=true`, /^GUILD_SCHEDULED_EVENT/, []);
  if (!g) return null;
  return (
    <Dialog label="Events" className="wide"><header><h2>Events</h2><span className="space" />{(can(g.permissions, P.CREATE_EVENTS) || can(g.permissions, P.MANAGE_EVENTS)) && <Button onClick={() => editEvent(g)}>Create event</Button>}<CloseButton /></header>
      <div className="fields">{list?.map((e) => <EventCard key={e.id} e={e} g={g} />)}{list && !list.length && <p>There are no events. An event tells people when something happens.</p>}</div></Dialog>
  );
}
function EventCard({ e, g }: { e: any; g: Guild }) {
  const s = useStore(), path = `/guilds/${g.id}/scheduled-events/${e.id}`, [users] = useLoad<any[]>(`${path}/users?limit=100`, /^GUILD_SCHEDULED_EVENT_USER/, []), on = !!users?.some((u) => u.user.id === s.me);
  const mine = can(g.permissions, P.MANAGE_EVENTS) || e.creator_id === s.me, move = (status: number) => as("PATCH", path, { status }).catch(() => {});
  return (
    <article className="card event">{e.image && <img src={`/cdn/guild-events/${e.id}/${e.image}.png`} alt="" />}
      <small className={e.status === 2 ? "live" : ""}><CalendarDays size={14} /> {e.status === 2 ? "Now" : `${time(Date.parse(e.scheduled_start_time), "F")} (${time(Date.parse(e.scheduled_start_time), "R")})`}</small>
      <h3>{e.name}</h3>{e.description && <p>{e.description}</p>}<p className="row">{e.channel_id ? <Volume2 size={16} /> : <MapPin size={16} />} {e.channel_id ? g.channels.find((c) => c.id === e.channel_id)?.name : e.entity_metadata?.location}</p>
      <div className="row"><button className={on ? "button" : "button gray"} aria-pressed={on} onClick={() => control("event/interest", { user_id: s.me, event_id: e.id, on: !on })}>{on ? "✓ Interested" : "Interested"} ({e.user_count ?? 0})</button>
        {mine && <>{e.status === 1 && <Button variant="success" onClick={() => move(2)}>Start now</Button>}{e.status === 2 && <Button variant="secondary" onClick={() => move(3)}>End</Button>}
          <Button variant="secondary" onClick={() => editEvent(g, e)}>Edit</Button><Button variant="destructive" onClick={() => confirm("Cancel event", `Do you want to delete ${e.name}?`, "Delete event", () => as("DELETE", path))}>Delete</Button></>}</div></article>
  );
}
