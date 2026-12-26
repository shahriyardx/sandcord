import { Bot, CircleAlert, Clock, FileText, MessageSquare, Plus, Server as ServerIcon, UserMinus, UserPlus, UsersRound, Volume2 } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { control } from "./api.ts";
import { Choice, Combo, options } from "./controls.tsx";
import { fill, join, newGuild } from "./discord.tsx";
import { clock, type Entry, isBad, LiveLog, Name, Result, useLog } from "./log.tsx";
import { copy } from "./members.tsx";
import { ADMIN, Card, DataTable, day, made, Nothing, Setting, Shell, State, useRoute } from "./shell.tsx";
import { isText, type Server, set, toast, type User, useStore } from "./store.ts";
import { ask, Avatar, confirm, GuildIcon, Tag } from "./ui.tsx";

export function Admin() {
  const { server } = useStore(), [id, , go] = useRoute("overview"), page = ADMIN.find((p) => p.id === id) ?? ADMIN[0]!;
  if (!server) return <div className="loading">Loading…</div>;
  const actions = page.id === "servers" ? <Button onClick={newGuild}><Plus /> Create server</Button> : page.id === "people" ? <Button onClick={newPerson}><Plus /> New person</Button> : page.id === "overview" ? <Button onClick={() => go("simulate")}>Simulate an event</Button> : undefined;
  return (
    <Shell base="/admin" page={page} actions={actions}>
      {page.id === "overview" ? <Overview server={server} /> : page.id === "simulate" ? <Simulate server={server} /> : page.id === "log" ? <Card flush title="Events and calls" about="The last 500. Select one to see its data."><LiveLog kinds={["event", "rest", "gateway"]} /></Card>
        : page.id === "servers" ? <Servers server={server} /> : page.id === "people" ? <People server={server} /> : <Settings server={server} />}
    </Shell>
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
const Stat = ({ label, value, note, icon }: { label: string; value: ReactNode; note: ReactNode; icon: ReactNode }) => <Card title={<span className="text-[13px] font-medium text-muted-foreground">{label}</span>} action={<span className="text-muted-foreground [&_svg]:size-4">{icon}</span>} className="gap-1"><b className="block text-2xl font-semibold text-white tabular-nums">{value}</b><small className="text-xs text-muted-foreground">{note}</small></Card>;
function Overview({ server }: { server: Server }) {
  const [log] = useLog(), people = server.users.filter((u) => !u.bot).length, online = server.bots.filter((b) => b.online).length, calls = log.filter((e) => e.kind === "rest"), bad = calls.filter(isBad), events = log.filter((e) => e.kind === "event");
  const seen = (id: string) => log.find((e) => e.app_id === id && e.kind !== "event");
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Servers" value={server.guilds.length} note={`${server.guilds.reduce((n, g) => n + g.channels.length, 0)} channels`} icon={<ServerIcon />} />
        <Stat label="People" value={people} note={`${server.bots.length} ${server.bots.length === 1 ? "bot" : "bots"} not counted`} icon={<UsersRound />} />
        <Stat label="Bots online" value={`${online} / ${server.bots.length}`} note={`${events.length} events in the log`} icon={<Bot />} />
        <Stat label="API errors" value={calls.length ? `${Math.round((bad.length / calls.length) * 100)}%` : "0%"} note={`${bad.length} of ${calls.length} calls`} icon={<CircleAlert />} />
      </div>
      <Card title="Activity" about={`Events and API calls in the last ${MINUTES} minutes`}><Chart log={log} /></Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card flush title="Bots" action={<Button asChild variant="ghost" size="sm"><a href="/developers#bots">View all</a></Button>}>
          <DataTable rows={server.bots} id={(b) => b.id} open={(b) => { location.href = `/developers#bots/${b.id}`; }} size={6} empty={<Nothing title="No bot yet">Connect your bot, or create one on the Bots page.</Nothing>} columns={[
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
  const Action = ({ title, about, events, children }: { title: string; about: string; events?: string[]; children: ReactNode }) => <Setting title={<>{title} {events?.map((e) => <code key={e} className="ml-1 rounded-md border border-border bg-field px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground max-lg:hidden">{e}</code>)}</>} about={about}>{children}</Setting>;
  const pick = (label: string, node: ReactNode) => <div className="grid gap-1.5"><b className="text-[13px] font-medium text-muted-foreground">{label}</b>{node}</div>;
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="grid gap-4">
        <Card title="Target" about="All actions below use this server, person and channel."><div className="grid gap-4 md:grid-cols-3">
          {pick("Server", <Choice label="Server" value={g.id} onChange={setGid} list={server.guilds.map((x) => ({ value: x.id, label: x.name }))} />)}
          {pick("Person", <Combo label="Person" value={user ? [user.id] : []} onChange={(v) => setUid(v[0]!)} list={people.map((m) => ({ value: m.user.id, label: m.nick || m.user.username, icon: <Avatar user={m.user} size={20} /> }))} />)}
          {pick("Channel", <Choice label="Channel" value={channel?.id ?? ""} onChange={setCid} list={texts.map((c) => ({ value: c.id, label: `#${c.name}` }))} />)}</div></Card>
        <Tabs defaultValue="members" className="gap-4">
          <TabsList><TabsTrigger value="members"><UserPlus /> Members</TabsTrigger><TabsTrigger value="messages"><MessageSquare /> Messages</TabsTrigger><TabsTrigger value="voice"><Volume2 /> Voice</TabsTrigger><TabsTrigger value="time"><Clock /> Time</TabsTrigger><TabsTrigger value="connection"><Bot /> Connection</TabsTrigger></TabsList>
          <TabsContent value="members"><Card title="Members">
            <Action title="A member joins" about="A new person comes in. Use it to test welcome messages." events={["GUILD_MEMBER_ADD"]}><Button variant="secondary" onClick={() => join(g as any)}>Choose who…</Button><Button onClick={run("join", { user_id: undefined }, "Someone joined.")}>Run</Button></Action>
            <Action title="A member leaves" about={`${who} leaves the server.`} events={["GUILD_MEMBER_REMOVE"]}><Button onClick={run("leave")}><UserMinus /> Run</Button></Action>
            <Action title="Kick" about={`A moderator kicks ${who}. It is in the audit log.`} events={["GUILD_MEMBER_REMOVE"]}><Button variant="destructive" onClick={run("kick")}>Kick</Button></Action>
            <Action title="Ban" about={`A moderator bans ${who}.`} events={["GUILD_BAN_ADD"]}><Button variant="destructive" onClick={run("ban")}>Ban</Button></Action>
            <Action title="Fill the server" about="Many members at one time, with no join events."><Button variant="secondary" onClick={() => fill(g)}>Choose how many…</Button></Action></Card></TabsContent>
          <TabsContent value="messages"><Card title="Messages">
            <Action title="Send a message" about={`${who} writes in #${channel?.name ?? "?"}.`} events={["MESSAGE_CREATE"]}><Input className="w-64" aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} /><Button disabled={!text} onClick={() => say(1).catch(() => {})}>Send</Button></Action>
            <Action title="Send many messages" about="A spam test. It sends the text above again and again."><Input type="number" className="w-24" aria-label="How many" min={2} max={200} value={many} onChange={(e) => setMany(Number(e.target.value))} /><Button variant="secondary" disabled={!text} onClick={() => say(Math.min(200, many)).catch(() => {})}>Send all</Button></Action>
            <Action title="Start to type" about={`Shows that ${who} types.`} events={["TYPING_START"]}><Button variant="secondary" onClick={run("typing")}>Run</Button></Action></Card></TabsContent>
          <TabsContent value="voice"><Card title="Voice">
            {rooms.length ? <Action title="Join a voice channel" about={`${who} goes into the channel.`} events={["VOICE_STATE_UPDATE"]}><Choice className="w-48" label="Voice channel" value={room!.id} onChange={setRid} list={rooms.map((c) => ({ value: c.id, label: c.name }))} /><Button onClick={run("voice", { channel_id: room!.id })}>Join</Button></Action> : <Nothing title="No voice channel">This server has none.</Nothing>}
            <Action title="Leave voice" about={`${who} leaves the voice channel.`} events={["VOICE_STATE_UPDATE"]}><Button variant="secondary" onClick={run("voice", { channel_id: null })}>Leave</Button></Action></Card></TabsContent>
          <TabsContent value="time"><Card title="Time">
            <Action title="Let the clock jump" about="Polls, invites, plans, threads and events that end in this time end now. The time on messages stays the same."><Choice className="w-36" label="How far" value={jump} onChange={setJump} list={options([["60", "1 hour"], ["1440", "1 day"], ["10080", "1 week"], ["43200", "30 days"]])} /><Button onClick={() => control("tick", { minutes: Number(jump) }).then(() => toast("The clock jumped."), () => {})}>Jump</Button></Action></Card></TabsContent>
          <TabsContent value="connection"><Card title="Connection" about="Test how your bot connects again.">
            {!server.bots.length && <Nothing title="No bot yet">Connect your bot first.</Nothing>}
            {server.bots.map((b) => <Setting key={b.id} title={<Who user={server.users.find((u) => u.id === b.id)!} status={b.online ? "online" : "offline"} note={b.online ? "Online" : "Offline"} />}><Button variant="secondary" disabled={!b.online} onClick={() => control("disconnect", { app_id: b.id })}>Drop, can resume</Button><Button variant="secondary" disabled={!b.online} onClick={() => control("disconnect", { app_id: b.id, resumable: false })}>Drop, new session</Button></Setting>)}</Card></TabsContent>
        </Tabs>
      </div>
      <Card flush title="What your bots get" about="The newest is on top" className="xl:sticky xl:top-0">
        <ul className="max-h-[560px] overflow-y-auto">{log.slice(0, 40).map((e) => <li key={e.n} className="flex items-center gap-2.5 border-b border-border px-4 py-2 last:border-0"><span className="min-w-0 flex-1 truncate [&_span]:text-xs"><Name e={e} /></span><Result e={e} /></li>)}{!log.length && <Nothing title="Nothing yet">Run an action.</Nothing>}</ul></Card>
    </div>
  );
}

// ---- Servers and people ----
function Servers({ server }: { server: Server }) {
  type G = Server["guilds"][number];
  const owner = (g: G) => server.users.find((u) => u.id === g.owner_id), enter = (g: G) => { set({ guildId: g.id }); location.href = "/"; };
  return <Card flush title="All servers" about="Select one to open it."><DataTable rows={server.guilds} id={(g) => g.id} find={(g) => `${g.name} ${g.id}`} placeholder="Search by name or ID" open={enter} empty={<Nothing title="No server">Create one with the button above.</Nothing>}
    columns={[
      { name: "Server", sort: (g) => g.name.toLowerCase(), cell: (g) => <span className="flex items-center gap-3"><Crest g={g} /><span className="leading-tight"><b className="font-medium">{g.name}</b><small className="block font-mono text-xs text-muted-foreground">{g.id}</small></span></span> },
      { name: "Owner", sort: (g) => owner(g)?.username ?? "", cell: (g) => owner(g) ? <span className="flex items-center gap-2"><Avatar user={owner(g)!} size={20} />{owner(g)!.username}</span> : "–" },
      { name: "Members", sort: (g) => g.members.length, cell: (g) => g.members.length.toLocaleString() }, { name: "Channels", sort: (g) => g.channels.length, cell: (g) => g.channels.length }, { name: "Roles", sort: (g) => g.roles.length, cell: (g) => g.roles.length },
      { name: "Bots", cell: (g) => g.members.filter((m) => m.user.bot).length }, { name: "Created", sort: (g) => made(g.id), cell: (g) => <span className="text-muted-foreground">{day(made(g.id))}</span> }]}
    menu={(g) => [{ label: "Open", onClick: () => enter(g) }, { label: "Fill with members…", onClick: () => fill(g) }, { label: "Someone joins…", onClick: () => join(g as any) }, "-", { label: "Copy server ID", onClick: () => copy(g.id) }, "-", { label: "Delete server", danger: true, onClick: () => confirm(`Delete ${g.name}`, "This deletes the server and all its messages. You cannot undo it.", "Delete", () => control("guild/delete", { guild_id: g.id })) }]} /></Card>;
}
const newPerson = () => ask("New person", [{ name: "username", label: "Username", required: true, max: 32 }], "Create", (v) => control("user", { username: v.username }));
function People({ server }: { server: Server }) {
  const [kind, setKind] = useState(""), rows = useMemo(() => server.users.filter((u) => !kind || !!u.bot === (kind === "bot")), [server, kind]), be = (u: User) => { set({ me: u.id }); location.href = "/"; };
  const inside = useMemo(() => { const all = new Map<string, string[]>(); for (const g of server.guilds) for (const m of g.members) all.set(m.user.id, [...(all.get(m.user.id) ?? []), g.name]); return all; }, [server]);
  return <Card flush title="All people" about="Act as any person to see Discord with their eyes."><DataTable rows={rows} id={(u) => u.id} find={(u) => `${u.username} ${u.global_name ?? ""} ${u.id}`} placeholder="Search by name or ID" empty={<Nothing title="Nobody" />}
    tools={<Choice className="h-9! w-36" label="Type" value={kind} onChange={setKind} list={options([["", "Everybody"], ["person", "People"], ["bot", "Bots"]])} />}
    columns={[
      { name: "Name", sort: (u) => u.username.toLowerCase(), cell: (u) => <Who user={u} note={u.username} /> }, { name: "ID", cell: (u) => <span className="font-mono text-xs text-muted-foreground">{u.id}</span>, className: "max-lg:hidden" },
      { name: "Servers", sort: (u) => inside.get(u.id)?.length ?? 0, cell: (u) => { const list = inside.get(u.id) ?? []; return <span className="flex flex-wrap gap-1">{list.slice(0, 2).map((n, i) => <Badge key={i} variant="secondary">{n}</Badge>)}{list.length > 2 && <Badge variant="outline">+{list.length - 2}</Badge>}{!list.length && <span className="text-muted-foreground">None</span>}</span>; } },
      { name: "Created", sort: (u) => made(u.id), cell: (u) => <span className="text-muted-foreground">{day(made(u.id))}</span>, className: "max-md:hidden" }]}
    menu={(u) => [...(u.bot ? [{ label: "Open bot", onClick: () => { location.href = `/developers#bots/${u.id}`; } }] : [{ label: "Act as this person", onClick: () => be(u) }, { label: "New random look", onClick: () => control("look", { user_id: u.id }) }]), "-", { label: "Copy user ID", onClick: () => copy(u.id) }]} /></Card>;
}

function Settings({ server }: { server: Server }) {
  return (
    <div className="grid max-w-3xl gap-4">
      <Card title="API"><Setting title="Real rate limits" about="Answer with 429 errors when a bot is too fast: 50 requests in a second in total, 5 messages in 5 seconds for each channel, 2 new channel names in 10 minutes, and 120 gateway payloads in a minute. Use it to test how your bot waits. It turns off when the server restarts."><Switch aria-label="Real rate limits" checked={server.rate_limits} onCheckedChange={(on) => control("rate-limits", { on })} /></Setting></Card>
      <Card title="Server"><Setting title="Address for bots" about="Use this in your library. The page Connect a bot has the lines."><code className="rounded-md bg-field px-2 py-1 text-[13px]">{location.origin.replace("localhost", "127.0.0.1")}</code><Button variant="secondary" onClick={() => copy(location.origin.replace("localhost", "127.0.0.1"))}>Copy</Button></Setting>
        <Setting title="Guide" about="How to connect a bot, step by step."><Button asChild variant="secondary"><a href="/developers#connect"><FileText /> Open</a></Button></Setting></Card>
      <Card title="Danger zone" className="ring-destructive/40"><Setting title="Delete everything" about="Deletes all servers, people and messages, and makes the first test server again. Your bots stay."><Button variant="destructive" onClick={() => confirm("Delete everything", "You cannot undo this.", "Delete everything", () => control("reset"))}>Delete everything</Button></Setting></Card>
    </div>
  );
}
