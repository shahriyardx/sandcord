import { useState } from "react";
import { control } from "./api.ts";
import { fill, join, newGuild } from "./discord.tsx";
import { LiveLog } from "./log.tsx";
import { copy } from "./members.tsx";
import { Card, Shell } from "./shell.tsx";
import { isText, type Server, set, toast, useStore } from "./store.ts";
import { ask, Avatar, confirm, GuildIcon, Tag } from "./ui.tsx";

export function Admin() {
  const { server } = useStore(), [tab, setTab] = useState("Simulate");
  if (!server) return <div className="loading">Loading…</div>;
  return (
    <Shell here="/admin" tabs={["Simulate", "Live log", "Servers", "People", "Settings"]} tab={tab} setTab={setTab}>
      {tab === "Simulate" ? <Simulate server={server} /> : tab === "Live log" ? <LiveLog kinds={["event", "rest", "gateway"]} /> : tab === "Servers" ? <Servers server={server} /> : tab === "People" ? <People server={server} /> : <Settings server={server} />}
    </Shell>
  );
}

function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return <label className="field"><b>{label}</b><select value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}

function Simulate({ server }: { server: Server }) {
  const [gid, setGid] = useState(""), g = server.guilds.find((x) => x.id === gid) ?? server.guilds[0], people = g?.members.filter((m) => !m.user.bot) ?? [], texts = g?.channels.filter(isText) ?? [];
  const [uid, setUid] = useState(""), [cid, setCid] = useState(""), [text, setText] = useState("!ping"), [many, setMany] = useState(10);
  if (!g) return <button className="button" onClick={newGuild}>Create a server</button>;
  const user = (people.find((m) => m.user.id === uid) ?? people.find((m) => m.user.id !== g.owner_id) ?? people[0])?.user, channel = texts.find((c) => c.id === cid) ?? texts.find((c) => c.id === g.system_channel_id) ?? texts[0];
  const base = { guild_id: g.id, user_id: user?.id, channel_id: channel?.id };
  const run = (path: string, more: object = {}, done = "Done.") => () => control(path, { ...base, ...more }).then(() => toast(done), () => {});
  const say = async (n: number) => { for (let i = 1; i <= n; i++) await control("message", { ...base, content: n === 1 ? text : `${text} ${i}` }); toast(n === 1 ? "Sent." : `${n} messages sent.`); };
  return (
    <div className="cards">
      <Card title="Who and where">
        <Pick label="Server" value={g.id} onChange={setGid} options={server.guilds.map((x) => [x.id, x.name])} />
        <Pick label="Person" value={user?.id ?? ""} onChange={setUid} options={people.map((m) => [m.user.id, m.nick || m.user.username])} />
        <Pick label="Channel" value={channel?.id ?? ""} onChange={setCid} options={texts.map((c) => [c.id, `#${c.name}`])} />
      </Card>
      <Card title="Members">
        <div className="row">
          <button className="button" onClick={run("join", { user_id: undefined }, "Someone joined.")}>Member joins</button><button className="button gray" onClick={() => join(g as any)}>Choose who joins…</button>
          <button className="button gray" onClick={run("leave")}>Leaves</button><button className="button red" onClick={run("kick")}>Kick</button><button className="button red" onClick={run("ban")}>Ban</button><button className="button gray" onClick={() => fill(g)}>Fill with members…</button></div>
      </Card>
      <Card title="Messages">
        <label className="field"><b>Text</b><input value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="row"><button className="button" onClick={() => say(1).catch(() => {})}>Send</button><button className="button gray" onClick={run("typing")}>Start typing</button>
          <input type="number" aria-label="How many" min={2} max={200} value={many} onChange={(e) => setMany(Number(e.target.value))} style={{ width: 80 }} /><button className="button gray" onClick={() => say(Math.min(200, many)).catch(() => {})}>Send many (spam test)</button></div>
      </Card>
      <Card title="Voice">
        <div className="row">{g.channels.filter((c) => c.type === 2 || c.type === 13).map((c) => <button key={c.id} className="button gray" onClick={run("voice", { channel_id: c.id })}>Join {c.name}</button>)}<button className="button gray" onClick={run("voice", { channel_id: null })}>Leave voice</button></div>
      </Card>
      <Card title="Clock">
        <p>Polls, invites, threads and events end by the clock. Let the clock jump, so you do not wait. The time shown on messages stays the same.</p>
        <div className="row">{([["1 hour", 60], ["1 day", 1440], ["1 week", 10080]] as const).map(([label, minutes]) => <button key={label} className="button gray" onClick={() => control("tick", { minutes }).then(() => toast(`All that ends in the next ${label} has ended.`), () => {})}>Jump {label}</button>)}</div>
      </Card>
      <Card title="Bot connection">
        {server.bots.length === 0 && <p>No bot has connected yet.</p>}
        {server.bots.map((b) => { const u = server.users.find((x) => x.id === b.id)!; return (
          <div key={b.id} className="person"><Avatar user={u} status={b.online ? "online" : "offline"} /><span><b>{u.username}</b><small>{b.online ? "online" : "offline"}</small></span>
            <button className="button gray" disabled={!b.online} onClick={() => control("disconnect", { app_id: b.id })}>Drop, can continue</button><button className="button gray" disabled={!b.online} onClick={() => control("disconnect", { app_id: b.id, resumable: false })}>Drop, new session</button></div>); })}
        <p>Use this to test how your bot connects again.</p>
      </Card>
      <Card title="Last events"><LiveLog kinds={["event", "gateway"]} /></Card>
    </div>
  );
}

function Servers({ server }: { server: Server }) {
  return <>
    <div className="row"><button className="button" onClick={newGuild}>Create a server</button></div>
    {server.guilds.map((g) => <div key={g.id} className="person"><span className="mini"><GuildIcon guild={g} size={40} /></span><span><b>{g.name}</b><small>{g.members.length} members, {g.channels.length} channels, {g.roles.length} roles</small></span>
      <button className="button gray" onClick={() => { set({ guildId: g.id }); location.href = "/"; }}>Open</button><button className="button gray" onClick={() => fill(g)}>Fill…</button><button className="button gray" onClick={() => join(g as any)}>Someone joins…</button><button className="button gray" onClick={() => copy(g.id)}>Copy ID</button>
      <button className="button red" onClick={() => confirm(`Delete ${g.name}`, "This deletes the server and all its messages. You cannot undo it.", "Delete", () => control("guild/delete", { guild_id: g.id }))}>Delete</button></div>)}
  </>;
}

function People({ server }: { server: Server }) {
  const [q, setQ] = useState(""), list = server.users.filter((u) => u.username.toLowerCase().includes(q.toLowerCase()));
  return <>
    <div className="row"><input placeholder="Find a person" aria-label="Find a person" value={q} onChange={(e) => setQ(e.target.value)} /><button className="button" onClick={() => ask("New person", [{ name: "username", label: "Username", required: true, max: 32 }], "Create", (v) => control("user", { username: v.username }))}>New person</button></div>
    <p>{list.length} people</p>
    {list.slice(0, 200).map((u) => <div key={u.id} className="person"><Avatar user={u} /><span><b>{u.username}</b><Tag user={u} /><small>{server.guilds.filter((g) => g.members.some((m) => m.user.id === u.id)).map((g) => g.name).join(", ") || "In no server"}</small></span>
      {!u.bot && <button className="button gray" onClick={() => { set({ me: u.id }); location.href = "/"; }}>Act as them</button>}<button className="button gray" onClick={() => copy(u.id)}>Copy ID</button></div>)}
  </>;
}

function Settings({ server }: { server: Server }) {
  return (
    <div className="cards">
      <Card title="Rate limits">
        <label className="check"><input type="checkbox" checked={server.rate_limits} onChange={(e) => control("rate-limits", { on: e.target.checked })} /><span>Answer with real 429 errors<small>5 requests in 2 seconds for each route. Use it to test how your bot waits. It turns off when the server restarts.</small></span></label>
      </Card>
      <Card title="Start again">
        <p>This deletes all servers, people and messages, and makes the first test server again. Your bots stay.</p>
        <button className="button red" onClick={() => confirm("Delete everything", "You cannot undo this.", "Delete everything", () => control("reset"))}>Delete everything</button>
      </Card>
    </div>
  );
}
