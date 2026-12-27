import { Bot, CircleAlert, Clock, CloudOff,  Ellipsis, FileText, Gavel, MessageSquare, Plus, Repeat, Server as ServerIcon, Timer, Unplug, UserMinus, UserPlus, UsersRound, Volume2, Zap } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { control, read } from "./api.ts";
import { Choice, Combo, options } from "./controls.tsx";
import { fill, join, newGuild } from "./discord.tsx";
import { clock, type Entry, isBad, LiveLog, Name, Result, useLog } from "./log.tsx";
import { copy } from "./members.tsx";
import { CopyField, Field } from "./portal.tsx";
import { ADMIN, Box, Card, DataTable, day, Frame, Line, made, NavGroups, Nothing, Setting, Sheet, State, useRoute } from "./shell.tsx";
import { isText, type Server, set, toast, type User, useStore } from "./store.ts";
import { ask, Avatar, confirm, GuildIcon, Tag } from "./ui.tsx";

export function Admin() {
  const { server } = useStore(), [id, , go] = useRoute("overview"), page = ADMIN.find((p) => p.id === id) ?? ADMIN[0]!;
  if (!server) return <div className="loading">Loading…</div>;
  const action = page.id === "servers" ? <Button onClick={newGuild}><Plus /> Create Server</Button> : page.id === "people" ? <Button onClick={newPerson}><Plus /> New Person</Button> : page.id === "overview" ? <Button onClick={() => go("simulate")}><Zap /> Simulate an Event</Button> : undefined;
  return (
    <Frame admin wide={page.id !== "settings"} here={page.id} title={page.name} about={page.about} action={action} nav={<NavGroups list={ADMIN} here={page.id} href={(x) => `#${x}`} />}>
      {page.id === "overview" ? <Overview server={server} /> : page.id === "simulate" ? <Simulate server={server} /> : page.id === "log" ? <Sheet><LiveLog kinds={["event", "rest", "gateway"]} /></Sheet>
        : page.id === "servers" ? <Servers server={server} /> : page.id === "people" ? <People server={server} /> : <Settings server={server} />}
    </Frame>
  );
}
const Who = ({ user, note, status }: { user: User; note?: ReactNode; status?: string }) => <span className="flex min-w-0 items-center gap-3"><Avatar user={user} size={32} status={status} /><span className="min-w-0 leading-tight"><span className="flex items-center font-medium">{user.global_name || user.username}<Tag user={user} /></span>{note && <small className="text-xs text-muted-foreground">{note}</small>}</span></span>;
const Crest = ({ g }: { g: Server["guilds"][number] }) => <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-primary text-xs font-medium text-white"><GuildIcon guild={g} size={36} /></span>;

// ---- Overview ----
const MINUTES = 30;
/** How much happened in each of the last 30 minutes. */
function Chart({ log }: { log: Entry[] }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const bars = useMemo(() => {
    const end = Math.floor(Math.max(now, Date.now()) / 60_000), all = Array.from({ length: MINUTES }, (_, i) => ({ at: (end - MINUTES + 1 + i) * 60_000, events: 0, calls: 0, bad: 0 }));
    for (const e of log) { const b = all[Math.floor(Date.parse(e.at) / 60_000) - end + MINUTES - 1]; if (b) { if (e.kind === "event") b.events++; else if (e.kind === "rest") { if (isBad(e)) b.bad++; else b.calls++; } } }
    return all;
  }, [log, now]);
  const most = Math.max(4, ...bars.map((b) => b.events + b.calls + b.bad)), top = most <= 4 ? 4 : Math.ceil(most / 10) * 10, time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <figure className="m-0">
      <div className="relative h-52 pl-9" role="img" aria-label={`Activity of the last ${MINUTES} minutes`}>
        {[1, .5, 0].map((f) => <div key={f} className="absolute right-0 left-9 border-t border-border" style={{ bottom: `${f * 100}%` }}><span className="absolute -top-2 -left-9 w-7 text-right text-[11px] text-muted-foreground tabular-nums">{Math.round(top * f)}</span></div>)}
        <div className="absolute inset-0 left-9 flex items-end gap-[3px]">{bars.map((b) => <div key={b.at} title={`${time(b.at)}: ${b.events} events, ${b.calls} calls, ${b.bad} errors`} className="flex h-full flex-1 flex-col justify-end hover:bg-white/5">
          {([["bad", "var(--chart-4)"], ["calls", "var(--chart-2)"], ["events", "var(--chart-1)"]] as const).map(([k, color]) => b[k] > 0 && <i key={k} className="mt-[2px] rounded-[2px]" style={{ height: `${(b[k] / top) * 100}%`, minHeight: 2, background: color }} />)}</div>)}</div>
      </div>
      <figcaption className="mt-2 flex items-center gap-4 pl-9 text-xs text-muted-foreground"><span>{time(bars[0]!.at)}</span><span className="flex flex-1 justify-center gap-4">{[["Events", "--chart-1"], ["API calls", "--chart-2"], ["Errors", "--chart-4"]].map(([n, c]) => <span key={n} className="flex items-center gap-1.5"><i className="size-2 rounded-[2px]" style={{ background: `var(${c})` }} />{n}</span>)}</span><span>now</span></figcaption>
    </figure>
  );
}
const Stat = ({ label, value, note, icon, color }: { label: string; value: ReactNode; note: ReactNode; icon: ReactNode; color: string }) => <section className="flex items-center gap-4 rounded-lg border border-border bg-card p-4"><span className="grid size-11 shrink-0 place-items-center rounded-lg [&_svg]:size-5" style={{ background: `${color}26`, color }}>{icon}</span><span className="min-w-0"><small className="block text-[13px] text-muted-foreground">{label}</small><b className="text-xl font-semibold text-white tabular-nums">{value}</b> <small className="text-xs whitespace-nowrap text-muted-foreground">{note}</small></span></section>;
function Overview({ server }: { server: Server }) {
  const [log] = useLog(), people = server.users.filter((u) => !u.bot).length, online = server.bots.filter((b) => b.online).length, calls = log.filter((e) => e.kind === "rest"), bad = calls.filter(isBad), events = log.filter((e) => e.kind === "event");
  const seen = (id: string) => log.find((e) => e.app_id === id && e.kind !== "event");
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Servers" value={server.guilds.length} note={`${server.guilds.reduce((n, g) => n + g.channels.length, 0)} channels`} icon={<ServerIcon />} color="#5865f2" />
        <Stat label="People" value={people} note={`${server.bots.length} ${server.bots.length === 1 ? "bot" : "bots"} not counted`} icon={<UsersRound />} color="#45a366" />
        <Stat label="Bots online" value={`${online} / ${server.bots.length}`} note={`${events.length} events in the log`} icon={<Bot />} color="#f0b232" />
        <Stat label="API errors" value={calls.length ? `${Math.round((bad.length / calls.length) * 100)}%` : "0%"} note={`${bad.length} of ${calls.length} calls`} icon={<CircleAlert />} color="#f0545a" />
      </div>
      <Card title="Activity" about={`Events and API calls in the last ${MINUTES} minutes`}><Chart log={log} /></Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card flush title="Bots" action={<Button asChild variant="ghost" size="sm"><a href="/developers#bots">View all</a></Button>}>
          <DataTable rows={server.bots} id={(b) => b.id} open={(b) => { location.href = `/developers#bots/${b.id}`; }} size={6} empty={<Nothing title="No bot yet">Connect your bot, or create one in the Developer Portal.</Nothing>} columns={[
            { name: "Bot", cell: (b) => <Who user={server.users.find((u) => u.id === b.id)!} /> }, { name: "Status", cell: (b) => <State on={b.online}>{b.online ? "Online" : "Offline"}</State> },
            { name: "Servers", cell: (b) => server.guilds.filter((g) => g.members.some((m) => m.user.id === b.id)).length }, { name: "Last call", cell: (b) => <span className="text-muted-foreground">{seen(b.id) ? clock(seen(b.id)!.at) : "–"}</span> }]} />
        </Card>
        <Card flush title="Last errors" action={<Button asChild variant="ghost" size="sm"><a href="/admin#log">Open the log</a></Button>}>
          {bad.length ? <ul>{bad.slice(0, 6).map((e) => <li key={e.n} className="flex items-center gap-3 border-b border-border px-5 py-2.5 last:border-0"><span className="text-xs text-muted-foreground tabular-nums">{clock(e.at)}</span><span className="min-w-0 flex-1 truncate"><Name e={e} /></span><small className="max-w-40 truncate text-xs text-muted-foreground">{(e.response as any)?.message}</small><Result e={e} /></li>)}</ul>
            : <Nothing title="No errors">All API calls of your bots worked.</Nothing>}
        </Card>
      </div>
    </div>
  );
}

// ---- Simulate ----
function Simulate({ server }: { server: Server }) {
  const [gid, setGid] = useState(""), g = server.guilds.find((x) => x.id === gid) ?? server.guilds[0], people = g?.members.filter((m) => !m.user.bot) ?? [], texts = g?.channels.filter(isText) ?? [];
  const [uid, setUid] = useState(""), [cid, setCid] = useState(""), [text, setText] = useState("!ping"), [many, setMany] = useState(10), [log] = useLog();
  const rooms = g?.channels.filter((c) => c.type === 2 || c.type === 13) ?? [], [rid, setRid] = useState(""), room = rooms.find((c) => c.id === rid) ?? rooms[0], [jump, setJump] = useState("1440");
  if (!g) return <Card title="No server"><Nothing title="There is no server">Make one first. <Button className="mt-3" onClick={newGuild}>Create server</Button></Nothing></Card>;
  const user = (people.find((m) => m.user.id === uid) ?? people.find((m) => m.user.id !== g.owner_id) ?? people[0])?.user, channel = texts.find((c) => c.id === cid) ?? texts.find((c) => c.id === g.system_channel_id) ?? texts[0];
  const base = { guild_id: g.id, user_id: user?.id, channel_id: channel?.id }, who = user?.username ?? "somebody";
  const run = (path: string, more: object = {}, done = "Done.") => () => control(path, { ...base, ...more }).then(() => toast(done), () => {});
  const say = async (n: number) => { for (let i = 1; i <= n; i++) await control("message", { ...base, content: n === 1 ? text : `${text} ${i}` }); toast(n === 1 ? "Sent." : `${n} messages sent.`); };
  const pick = (label: string, node: ReactNode) => <div className="grid gap-1.5"><b className="text-[13px] font-semibold">{label}</b>{node}</div>;
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
      <div className="min-w-0">
        <Box><div className="grid gap-4 md:grid-cols-3">
          {pick("Server", <Choice label="Server" value={g.id} onChange={setGid} list={server.guilds.map((x) => ({ value: x.id, label: x.name }))} />)}
          {pick("Person", <Combo label="Person" value={user ? [user.id] : []} onChange={(v) => setUid(v[0]!)} list={people.map((m) => ({ value: m.user.id, label: m.nick || m.user.username, icon: <Avatar user={m.user} size={20} /> }))} />)}
          {pick("Channel", <Choice label="Channel" value={channel?.id ?? ""} onChange={setCid} list={texts.map((c) => ({ value: c.id, label: `#${c.name}` }))} />)}</div></Box>
        <Section title="Members">
          <Tile icon={<UserPlus />} color="#45a366" title="Someone joins" about="A new person comes in. Use it to test welcome messages." event="GUILD_MEMBER_ADD"><Button size="sm" onClick={run("join", { user_id: undefined }, "Someone joined.")}>Run</Button><Button size="sm" variant="secondary" onClick={() => join(g as any)}>Choose who…</Button></Tile>
          <Tile icon={<UsersRound />} color="#5865f2" title="Fill the server" about="Many members at one time, with no join events."><Button size="sm" onClick={run("populate", { count: 25 }, "25 members added.")}>Add 25</Button><Button size="sm" variant="secondary" onClick={() => fill(g)}>Choose how many…</Button></Tile>
          <Tile icon={<UserMinus />} color="#94949c" title="Leave" about={`${who} leaves the server.`} event="GUILD_MEMBER_REMOVE"><Button size="sm" variant="secondary" disabled={!user} onClick={run("leave")}>Run</Button></Tile>
          <Tile icon={<Gavel />} color="#f0545a" title="Kick or ban" about={`A moderator removes ${who}. It is in the audit log.`} event="GUILD_BAN_ADD"><Button size="sm" variant="destructive" disabled={!user} onClick={run("kick")}>Kick</Button><Button size="sm" variant="destructive" disabled={!user} onClick={run("ban")}>Ban</Button></Tile></Section>
        <Section title="Messages">
          <Tile icon={<MessageSquare />} color="#5865f2" title="Send a message" about={`${who} writes in #${channel?.name ?? "?"}.`} event="MESSAGE_CREATE"><Input className="h-8 min-w-32 flex-1" aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} /><Button size="sm" className="h-8" disabled={!text} onClick={() => say(1).catch(() => {})}>Send</Button></Tile>
          <Tile icon={<Repeat />} color="#f0b232" title="Send it many times" about="A spam test. It sends the text again and again."><Input type="number" className="h-8 w-20" aria-label="How many" min={2} max={200} value={many} onChange={(e) => setMany(Number(e.target.value))} /><Button size="sm" className="h-8" variant="secondary" disabled={!text} onClick={() => say(Math.min(200, many)).catch(() => {})}>Send all</Button></Tile>
          <Tile icon={<Ellipsis />} color="#94949c" title="Start to type" about={`Shows that ${who} types.`} event="TYPING_START"><Button size="sm" variant="secondary" onClick={run("typing")}>Run</Button></Tile></Section>
        <Section title="Voice and time">
          <Tile icon={<Volume2 />} color="#45a366" title="Voice channel" about={rooms.length ? `${who} goes into the channel, or leaves it.` : "This server has no voice channel."} event="VOICE_STATE_UPDATE">{rooms.length > 0 && <><Choice className="h-8! min-w-32 flex-1" label="Voice channel" value={room!.id} onChange={setRid} list={rooms.map((c) => ({ value: c.id, label: c.name }))} /><Button size="sm" className="h-8" onClick={run("voice", { channel_id: room!.id })}>Join</Button><Button size="sm" className="h-8" variant="secondary" onClick={run("voice", { channel_id: null })}>Leave</Button></>}</Tile>
          <Tile icon={<Clock />} color="#f0b232" title="Let the clock jump" about="Polls, invites, plans, threads and events that end in this time end now."><Choice className="h-8! w-32" label="How far" value={jump} onChange={setJump} list={options([["60", "1 hour"], ["1440", "1 day"], ["10080", "1 week"], ["43200", "30 days"]])} /><Button size="sm" className="h-8" onClick={() => control("tick", { minutes: Number(jump) }).then(() => toast("The clock jumped."), () => {})}>Jump</Button></Tile></Section>
        <Failures server={server} g={g} />
        <h2 className="mb-3 text-base font-semibold text-white">Connection</h2>
        <Box>{!server.bots.length && <Nothing title="No bot yet">Connect your bot first.</Nothing>}{server.bots.map((b) => <Setting key={b.id} title={<Who user={server.users.find((u) => u.id === b.id)!} status={b.online ? "online" : "offline"} note={b.online ? "Online" : "Offline"} />}><Button size="sm" variant="secondary" disabled={!b.online} onClick={() => control("disconnect", { app_id: b.id })}>Drop, can resume</Button><Button size="sm" variant="secondary" disabled={!b.online} onClick={() => control("disconnect", { app_id: b.id, resumable: false })}>Drop, new session</Button></Setting>)}</Box>
      </div>
      <Card flush title="What your bots get" about="The newest is on top." className="xl:sticky xl:top-6">
        <ul className="max-h-[calc(100vh-240px)] overflow-y-auto">{log.slice(0, 40).map((e) => <li key={e.n} className="flex items-center gap-2.5 border-b border-border px-4 py-2 last:border-0"><span className="min-w-0 flex-1 truncate [&_span]:text-xs"><Name e={e} /></span><Result e={e} /></li>)}{!log.length && <Nothing title="Nothing yet">Run an action.</Nothing>}</ul></Card>
    </div>
  );
}
/** The requests that bots make most. */
const REQUESTS: [string, string][] = [["", "Every request"], ["POST /channels/*/messages", "Send a message"], ["PATCH /channels/*/messages/*", "Edit a message"], ["DELETE /channels/*/messages/*", "Delete a message"], ["POST /interactions/*/*/callback", "Answer a command or a button"],
  ["PUT /guilds/*/members/*/roles/*", "Give a role"], ["PATCH /guilds/*/members/*", "Change a member"], ["PUT /guilds/*/bans/*", "Ban a member"], ["other", "Another one…"]];
const ERRORS: [string, string][] = [["500", "500 Server error"], ["503", "503 Not available"], ["429", "429 Too fast"], ["403", "403 No permission"], ["404", "404 Not found"], ["400", "400 Wrong data"], ["401", "401 Wrong token"]];
type Failing = { faults: { id: string; text: string }[]; outages: { guild_id: string; until: number | null }[] };
/** Errors, slow answers and outages that the bots get on purpose. */
function Failures({ server, g }: { server: Server; g: Server["guilds"][number] }) {
  const [now, setNow] = useState<Failing>({ faults: [], outages: [] }), [bot, setBot] = useState(""), [what, setWhat] = useState(""), [other, setOther] = useState(""), [times, setTimes] = useState("1"), [status, setStatus] = useState("500"), [delay, setDelay] = useState("5"), [down, setDown] = useState("10");
  const load = () => read("faults").then(setNow, () => {});
  // A failure also ends by itself, and the terminal can change it, so the list looks again each second.
  useEffect(() => { void load(); const t = setInterval(load, 1000); return () => clearInterval(t); }, []);
  const go = (path: string, body: object, done: string) => () => control(path, body).then(() => { toast(done); void load(); }, () => {});
  const [, method, path] = /^(?:([a-z]+)\s+)?(\/\S*)?$/i.exec((what === "other" ? other : what).trim()) ?? [], name = (id: string) => server.guilds.find((x) => x.id === id)?.name;
  const fail = (more: object, done: string) => go("fault", { ...more, method, path, app_id: bot || undefined, times: times === "all" ? null : Number(times) }, done), isDown = now.outages.some((o) => o.guild_id === g.id), missing = what === "other" && !path;
  const pick = (label: string, node: ReactNode) => <div className="grid min-w-0 content-start gap-1.5"><b className="text-[13px] font-semibold">{label}</b>{node}</div>;
  return <>
    <h2 className="mb-3 text-base font-semibold text-white">Make Discord fail</h2>
    <Box><div className="grid gap-4 md:grid-cols-3">
      {pick("Which request", <><Choice label="Which request" value={what} onChange={setWhat} list={options(REQUESTS)} />{what === "other" && <Input aria-label="Method and path" placeholder="PATCH /guilds/*" value={other} onChange={(e) => setOther(e.target.value)} />}</>)}
      {pick("How often", <Choice label="How often" value={times} onChange={setTimes} list={options([["1", "The next one"], ["3", "The next 3"], ["10", "The next 10"], ["all", "Until I stop it"]])} />)}
      {pick("Which bot", <Choice label="Which bot" value={bot} onChange={setBot} list={options([["", "Every bot"], ...server.bots.map((b): [string, string] => [b.id, server.users.find((u) => u.id === b.id)?.username ?? b.id])])} />)}</div></Box>
    <div className="mb-6 grid gap-3 md:grid-cols-2">
      <Tile icon={<CircleAlert />} color="#f0545a" title="Give an error" about="Discord does nothing and answers with this error."><Choice className="h-8! min-w-32 flex-1" label="Error" value={status} onChange={setStatus} list={options(ERRORS)} /><Button size="sm" className="h-8" disabled={missing} onClick={fail({ status: Number(status), ...(status === "429" ? { retry_after: 5 } : {}) }, `The bot will get ${status}.`)}>Run</Button></Tile>
      <Tile icon={<Timer />} color="#f0b232" title="Answer slowly" about="The request works, but the answer comes late. A command must get its answer in 3 seconds."><Choice className="h-8! min-w-32 flex-1" label="How slow" value={delay} onChange={setDelay} list={options([["1", "1 second"], ["5", "5 seconds"], ["15", "15 seconds"], ["60", "60 seconds"]])} /><Button size="sm" className="h-8" disabled={missing} onClick={fail({ delay: Number(delay) }, "The answer will be slow.")}>Run</Button></Tile>
      <Tile icon={<Unplug />} color="#94949c" title="Lose the answer" about="Discord does it, but the bot hears nothing. Does your bot send it two times?"><Button size="sm" disabled={missing} onClick={fail({ lost: true }, "The answer will be lost.")}>Run</Button></Tile>
      <Tile icon={<CloudOff />} color="#f0545a" title="Server not available" about={`${g.name} is down for all bots, as in a Discord outage.`} event="GUILD_DELETE">{isDown ? <Button size="sm" className="h-8" onClick={go("outage", { guild_id: g.id, on: false }, `${g.name} is back.`)}>Bring it back</Button> : <><Choice className="h-8! min-w-32 flex-1" label="How long" value={down} onChange={setDown} list={options([["10", "10 seconds"], ["60", "1 minute"], ["", "Until I stop it"]])} /><Button size="sm" className="h-8" onClick={go("outage", { guild_id: g.id, seconds: down ? Number(down) : undefined }, `${g.name} is down.`)}>Run</Button></>}</Tile></div>
    {now.faults.length + now.outages.length > 0 && <Box title="Fails now">
      {now.faults.map((f) => <Setting key={f.id} title={<span className="text-sm">{f.text[0]!.toUpperCase() + f.text.slice(1)}</span>}><Button size="sm" variant="secondary" onClick={go("fault/clear", { id: f.id }, "Stopped.")}>Stop</Button></Setting>)}
      {now.outages.map((o) => <Setting key={o.guild_id} title={<span className="text-sm">{name(o.guild_id)} is down{o.until ? ` for ${Math.max(0, Math.ceil((o.until - Date.now()) / 1000))} seconds` : ""}</span>}><Button size="sm" variant="secondary" onClick={go("outage", { guild_id: o.guild_id, on: false }, "It is back.")}>Stop</Button></Setting>)}</Box>}
  </>;
}
const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="mb-6"><h2 className="mb-3 text-base font-semibold text-white">{title}</h2><div className="grid gap-3 md:grid-cols-2">{children}</div></section>;
/** One thing that can happen. */
const Tile = ({ icon, color, title, about, event, children }: { icon: ReactNode; color: string; title: string; about: string; event?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"><div className="flex gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg [&_svg]:size-4.5" style={{ background: `${color}26`, color }}>{icon}</span><div className="min-w-0"><h3 className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-white">{title}{event && <code className="bg-transparent p-0 text-[11px] font-normal text-muted-foreground">{event}</code>}</h3><p className="mt-0.5 text-[13px] text-muted-foreground">{about}</p></div></div><div className="mt-auto flex flex-wrap items-center gap-2">{children}</div></div>
);

// ---- Servers and people ----
function Servers({ server }: { server: Server }) {
  type G = Server["guilds"][number];
  const owner = (g: G) => server.users.find((u) => u.id === g.owner_id), enter = (g: G) => { set({ guildId: g.id }); location.href = "/"; };
  return <Sheet><DataTable rows={server.guilds} id={(g) => g.id} find={(g) => `${g.name} ${g.id}`} placeholder="Search by name or ID" open={enter} empty={<Nothing title="No server">Create one with the button above.</Nothing>}
    columns={[
      { name: "Server", sort: (g) => g.name.toLowerCase(), cell: (g) => <span className="flex items-center gap-3"><Crest g={g} /><span className="leading-tight"><b className="font-medium">{g.name}</b><small className="block font-mono text-xs text-muted-foreground">{g.id}</small></span></span> },
      { name: "Owner", sort: (g) => owner(g)?.username ?? "", cell: (g) => owner(g) ? <span className="flex items-center gap-2"><Avatar user={owner(g)!} size={20} />{owner(g)!.username}</span> : "–" },
      { name: "Members", sort: (g) => g.members.length, cell: (g) => g.members.length.toLocaleString() }, { name: "Channels", sort: (g) => g.channels.length, cell: (g) => g.channels.length }, { name: "Roles", sort: (g) => g.roles.length, cell: (g) => g.roles.length },
      { name: "Bots", cell: (g) => g.members.filter((m) => m.user.bot).length }, { name: "Created", sort: (g) => made(g.id), cell: (g) => <span className="text-muted-foreground">{day(made(g.id))}</span> }]}
    menu={(g) => [{ label: "Open", onClick: () => enter(g) }, { label: "Fill with members…", onClick: () => fill(g) }, { label: "Someone joins…", onClick: () => join(g as any) }, "-", { label: "Copy server ID", onClick: () => copy(g.id) }, "-", { label: "Delete server", danger: true, onClick: () => confirm(`Delete ${g.name}`, "This deletes the server and all its messages. You cannot undo it.", "Delete", () => control("guild/delete", { guild_id: g.id })) }]} /></Sheet>;
}
const newPerson = () => ask("New person", [{ name: "username", label: "Username", required: true, max: 32 }], "Create", (v) => control("user", { username: v.username }));
function People({ server }: { server: Server }) {
  const [kind, setKind] = useState(""), rows = useMemo(() => server.users.filter((u) => !kind || !!u.bot === (kind === "bot")), [server, kind]), be = (u: User) => { set({ me: u.id }); location.href = "/"; };
  const inside = useMemo(() => { const all = new Map<string, string[]>(); for (const g of server.guilds) for (const m of g.members) all.set(m.user.id, [...(all.get(m.user.id) ?? []), g.name]); return all; }, [server]);
  return <Sheet><DataTable rows={rows} id={(u) => u.id} find={(u) => `${u.username} ${u.global_name ?? ""} ${u.id}`} placeholder="Search by name or ID" empty={<Nothing title="Nobody" />}
    tools={<Choice className="h-9! w-36" label="Type" value={kind} onChange={setKind} list={options([["", "Everybody"], ["person", "People"], ["bot", "Bots"]])} />}
    columns={[
      { name: "Name", sort: (u) => u.username.toLowerCase(), cell: (u) => <Who user={u} note={u.username} /> }, { name: "ID", cell: (u) => <span className="font-mono text-xs text-muted-foreground">{u.id}</span>, className: "max-lg:hidden" },
      { name: "Servers", sort: (u) => inside.get(u.id)?.length ?? 0, cell: (u) => { const list = inside.get(u.id) ?? []; return <span className="flex flex-wrap gap-1">{list.slice(0, 2).map((n, i) => <Badge key={i} variant="secondary">{n}</Badge>)}{list.length > 2 && <Badge variant="outline">+{list.length - 2}</Badge>}{!list.length && <span className="text-muted-foreground">None</span>}</span>; } },
      { name: "Created", sort: (u) => made(u.id), cell: (u) => <span className="text-muted-foreground">{day(made(u.id))}</span>, className: "max-md:hidden" }]}
    menu={(u) => [...(u.bot ? [{ label: "Open bot", onClick: () => { location.href = `/developers#bots/${u.id}`; } }] : [{ label: "Act as this person", onClick: () => be(u) }, { label: "New random look", onClick: () => control("look", { user_id: u.id }) }]), "-", { label: "Copy user ID", onClick: () => copy(u.id) }]} /></Sheet>;
}

function Settings({ server }: { server: Server }) {
  const address = location.origin.replace("localhost", "127.0.0.1");
  return <>
    <Box title="API"><Line title="Real rate limits" about="Answer with 429 errors when a bot is too fast: 50 requests in a second in total, 5 messages in 5 seconds for each channel, 2 new channel names in 10 minutes, and 120 gateway payloads in a minute. Use it to test how your bot waits. It turns off when the server restarts."><Switch aria-label="Real rate limits" checked={server.rate_limits} onCheckedChange={(on) => control("rate-limits", { on })} /></Line></Box>
    <Box title="Server"><Field label="Address for bots" about="Use this in your library. The page Connect a Bot has the lines."><CopyField label="Address for bots" value={address} /></Field><Button asChild variant="secondary" className="mt-4"><a href="/developers#connect" className="text-foreground hover:no-underline"><FileText /> Connect a Bot</a></Button></Box>
    <Box title="Danger Zone"><Line title="Delete everything" about="Deletes all servers, people and messages, and makes the first test server again. Your bots stay."><Button variant="destructive" onClick={() => confirm("Delete everything", "You cannot undo this.", "Delete everything", () => control("reset"))}>Delete Everything</Button></Line></Box></>;
}
