import { ArrowDown, ArrowUp, Check, Plus, Slash, Trash2, X } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { P } from "@fakecord/server/src/permissions.ts";
import { as, onLive } from "./api.ts";
import { LinkRule } from "./apps.tsx";
import { time } from "./markdown.tsx";
import { memberMenu } from "./members.tsx";
import { ForumTags, Invites, moreTabs, Webhooks } from "./server.tsx";
import { can, colorOf, type Guild, guildOf, hex, isForum, nameOf, type Overwrite, type Role, set, useStore } from "./store.ts";
import { Avatar, closeModal, confirm, Dialog, type Field, GuildIcon, Input, openMenu, Tag } from "./ui.tsx";

const words = (k: string) => k.toLowerCase().replaceAll("_", " ").replace(/^./, (x) => x.toUpperCase()).replace("guild", "server");
const GROUPS: [string, (keyof typeof P)[]][] = [
  ["Server", ["VIEW_CHANNEL", "MANAGE_CHANNELS", "MANAGE_ROLES", "CREATE_GUILD_EXPRESSIONS", "MANAGE_GUILD_EXPRESSIONS", "VIEW_AUDIT_LOG", "VIEW_GUILD_INSIGHTS", "MANAGE_WEBHOOKS", "MANAGE_GUILD"]],
  ["Members", ["CREATE_INSTANT_INVITE", "CHANGE_NICKNAME", "MANAGE_NICKNAMES", "KICK_MEMBERS", "BAN_MEMBERS", "MODERATE_MEMBERS"]],
  ["Text channels", ["SEND_MESSAGES", "SEND_MESSAGES_IN_THREADS", "CREATE_PUBLIC_THREADS", "CREATE_PRIVATE_THREADS", "EMBED_LINKS", "ATTACH_FILES", "ADD_REACTIONS", "USE_EXTERNAL_EMOJIS", "USE_EXTERNAL_STICKERS", "MENTION_EVERYONE", "MANAGE_MESSAGES", "PIN_MESSAGES", "BYPASS_SLOWMODE", "MANAGE_THREADS", "READ_MESSAGE_HISTORY", "SEND_TTS_MESSAGES", "SEND_VOICE_MESSAGES", "SEND_POLLS"]],
  ["Voice channels", ["CONNECT", "SPEAK", "STREAM", "USE_SOUNDBOARD", "USE_EXTERNAL_SOUNDS", "USE_VAD", "PRIORITY_SPEAKER", "MUTE_MEMBERS", "DEAFEN_MEMBERS", "MOVE_MEMBERS", "REQUEST_TO_SPEAK"]],
  ["Apps and events", ["USE_APPLICATION_COMMANDS", "USE_EMBEDDED_ACTIVITIES", "USE_EXTERNAL_APPS", "CREATE_EVENTS", "MANAGE_EVENTS"]],
  ["Advanced", ["ADMINISTRATOR"]],
];
const CHANNEL_GROUPS = GROUPS.map(([g, keys]): [string, (keyof typeof P)[]] => [g, g === "Server" ? ["VIEW_CHANNEL", "MANAGE_CHANNELS", "MANAGE_ROLES", "MANAGE_WEBHOOKS"] : g === "Members" ? ["CREATE_INSTANT_INVITE"] : g === "Advanced" ? [] : keys]);

function Full({ title, tabs }: { title: string; tabs: [string, () => ReactNode][] }) {
  // A tab can go away while it is open, for example when the person loses a role.
  const [open, setTab] = useState(0), tab = tabs[open] ? open : 0;
  return (
    <Dialog className="full" label={title}>
      <nav><h2>{title}</h2>{tabs.map(([name], i) => <button key={name} className={i === tab ? "on" : ""} aria-current={i === tab} onClick={() => setTab(i)}>{name}</button>)}</nav>
      <section key={tab}><h1>{tabs[tab]![0]}</h1>{tabs[tab]![1]()}</section>
      <button className="close" onClick={closeModal}><X size={20} /><small>ESC</small></button>
    </Dialog>
  );
}

/** A form that shows a "save" bar only when something is different. */
function Form({ fields, save }: { fields: Field[]; save: (changed: Record<string, any>) => Promise<unknown> }) {
  const start = Object.fromEntries(fields.map((f) => [f.name, f.value ?? ""])), [v, setV] = useState<Record<string, any>>({}), [busy, setBusy] = useState(false), changed = Object.keys(v).filter((k) => v[k] !== start[k]);
  return (
    <form className="fields" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await save(Object.fromEntries(changed.map((k) => [k, v[k]]))).then(() => setV({}), () => {}); setBusy(false); }}>
      {fields.map((f) => <Input key={f.name} field={f} value={v[f.name] ?? start[f.name]} onChange={(x) => setV({ ...v, [f.name]: x })} />)}
      {changed.length > 0 && <div className="save"><span>You have changes that are not saved.</span><button type="button" className="plain" onClick={() => setV({})}>Reset</button><button className="button green" disabled={busy}>Save changes</button></div>}
    </form>
  );
}
const orNull = (v: Record<string, any>, ...keys: string[]) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, keys.includes(k) ? x || null : x]));

export function GuildSettings({ id }: { id: string }) {
  const s = useStore(), g = s.view?.guilds.find((x) => x.id === id);
  if (!g) return null;
  const may = (p: bigint) => can(g.permissions, p), texts: [string, string][] = [["", "None"], ...g.channels.filter((c) => c.type === 0 || c.type === 5).map((c): [string, string] => [c.id, `#${c.name}`])];
  const tabs: [string, () => ReactNode][] = [];
  if (may(P.MANAGE_GUILD)) tabs.push(["Overview", () => <>
    <div className="crest"><GuildIcon guild={g} size={80} /></div>
    <Form fields={[
      { name: "name", label: "Server name", value: g.name, required: true, max: 100 }, { name: "icon", label: "Icon", type: "file" }, { name: "description", label: "Description", type: "textarea", value: g.description ?? "", max: 300 },
      { name: "system_channel_id", label: "System messages channel", type: "select", value: g.system_channel_id ?? "", options: texts },
      { name: "welcome", label: "Send a message when someone joins", type: "checkbox", value: !(g.system_channel_flags & 1) },
      { name: "verification_level", label: "Verification level", type: "select", value: String(g.verification_level), options: ["None", "Low", "Medium", "High", "Highest"].map((x, i) => [String(i), x]) },
      { name: "afk_channel_id", label: "Inactive voice channel", type: "select", value: g.afk_channel_id ?? "", options: [["", "None"], ...g.channels.filter((c) => c.type === 2).map((c): [string, string] => [c.id, c.name])] },
      ...(g.owner_id === s.me || s.power ? [{ name: "owner_id", label: "Owner", type: "select" as const, value: g.owner_id, options: g.members.filter((m) => !m.user.bot).map((m): [string, string] => [m.user.id, m.user.username]) }] : []),
    ]} save={({ welcome, verification_level, ...v }) => as("PATCH", `/guilds/${id}`, {
      ...orNull(v, "system_channel_id", "afk_channel_id", "description"), ...(verification_level !== undefined ? { verification_level: Number(verification_level) } : {}),
      ...(welcome !== undefined ? { system_channel_flags: welcome ? g.system_channel_flags & ~1 : g.system_channel_flags | 1 } : {}),
    })} /></>]);
  if (may(P.MANAGE_ROLES)) tabs.push(["Roles", () => <Roles g={g} />]);
  tabs.push(["Members", () => <Members g={g} />]);
  if (may(P.MANAGE_GUILD) && may(P.MANAGE_ROLES)) tabs.push(["Apps", () => <Apps g={g} />]);
  tabs.push(...moreTabs(g, may));
  if (may(P.BAN_MEMBERS)) tabs.push(["Bans", () => <Bans g={g} />]);
  if (may(P.VIEW_AUDIT_LOG)) tabs.push(["Audit log", () => <Audit g={g} />]);
  return <Full title={g.name} tabs={tabs} />;
}

function Roles({ g }: { g: Guild }) {
  const roles = [...g.roles].sort((a, b) => b.position - a.position), [id, setId] = useState(roles[0]!.id), r = roles.find((x) => x.id === id) ?? roles[0]!, everyone = r.id === g.id;
  const move = (by: number) => as("PATCH", `/guilds/${g.id}/roles`, [{ id: r.id, position: r.position + by }]);
  return (
    <div className="split">
      <div className="side"><button className="button" onClick={async () => setId((await as("POST", `/guilds/${g.id}/roles`, { name: "new role" })).id)}><Plus size={16} /> Create role</button>
        {roles.map((x) => <button key={x.id} className={x.id === r.id ? "on" : ""} onClick={() => setId(x.id)}><i className="dot" style={{ background: x.color ? hex(x.color) : "#99aab5" }} />{x.name}<small>{x.id === g.id ? "" : g.members.filter((m) => m.roles.includes(x.id)).length}</small></button>)}</div>
      <div key={r.id}>
        {!everyone && <div className="row"><button className="button gray" onClick={() => move(1)}><ArrowUp size={16} /> Higher</button><button className="button gray" onClick={() => move(-1)} disabled={r.position <= 1}><ArrowDown size={16} /> Lower</button>
          {!r.managed && <button className="button red" onClick={() => as("DELETE", `/guilds/${g.id}/roles/${r.id}`)}><Trash2 size={16} /> Delete</button>}</div>}
        {!everyone && <Form fields={[{ name: "name", label: "Role name", value: r.name, required: true, max: 100 }, { name: "color", label: "Color", type: "color", value: r.color ? hex(r.color) : "#99aab5" }, { name: "hoist", label: "Show members of this role in their own group", type: "checkbox", value: r.hoist }, { name: "mentionable", label: "Anyone can mention this role", type: "checkbox", value: r.mentionable }]}
          save={({ color, ...v }) => as("PATCH", `/guilds/${g.id}/roles/${r.id}`, { ...v, ...(color ? { color: parseInt(color.slice(1), 16) } : {}) })} />}
        {!everyone && !r.managed && <LinkRule g={g} role={r} />}
        <Switches r={r} g={g} />
      </div>
    </div>
  );
}
function Switches({ r, g }: { r: Role; g: Guild }) {
  const [bits, setBits] = useState(BigInt(r.permissions)), changed = bits !== BigInt(r.permissions);
  return <>
    {GROUPS.map(([name, keys]) => <fieldset key={name}><legend>{name}</legend>{keys.map((k) => <label key={k} className="check"><input type="checkbox" checked={!!(bits & P[k])} onChange={() => setBits(bits ^ P[k])} /><span>{words(k)}</span></label>)}</fieldset>)}
    {changed && <div className="save"><span>You have changes that are not saved.</span><button className="plain" onClick={() => setBits(BigInt(r.permissions))}>Reset</button><button className="button green" onClick={() => as("PATCH", `/guilds/${g.id}/roles/${r.id}`, { permissions: String(bits) }).catch(() => {})}>Save changes</button></div>}
  </>;
}

function Members({ g }: { g: Guild }) {
  const [q, setQ] = useState(""), list = g.members.filter((m) => `${m.nick} ${m.user.username}`.toLowerCase().includes(q.toLowerCase()));
  return <><input placeholder="Find a member" aria-label="Find a member" value={q} onChange={(e) => setQ(e.target.value)} /><p>{g.members.length} members. Right-click a person, or press More.</p>
    <div className="people">{list.slice(0, 200).map((m) => <div key={m.user.id} className="person" onContextMenu={(e) => openMenu(e, memberMenu(m.user, g))}><Avatar user={m.user} status={m.status} /><span><b style={{ color: colorOf(m.user.id, g) }}>{nameOf(m.user, g)}</b><Tag user={m.user} /><small>{m.roles.map((r) => g.roles.find((x) => x.id === r)?.name).join(", ") || "No roles"}</small></span><button className="button gray" onClick={(e) => openMenu(e, memberMenu(m.user, g))}>More</button></div>)}</div></>;
}
function Bans({ g }: { g: Guild }) {
  const [list, setList] = useState<any[] | null>(null), load = () => { void as("GET", `/guilds/${g.id}/bans`).then(setList); };
  useEffect(load, [g.id]);
  if (!list) return <p>Loading…</p>;
  return list.length ? <div className="people">{list.map((b) => <div key={b.user.id} className="person"><Avatar user={b.user} /><span><b>{b.user.username}</b><small>{b.reason ?? "No reason"}</small></span><button className="button gray" onClick={() => as("DELETE", `/guilds/${g.id}/bans/${b.user.id}`).then(load)}>Remove ban</button></div>)}</div> : <p>Nobody is banned.</p>;
}

/** Who can use which command of each bot. */
function Apps({ g }: { g: Guild }) {
  const s = useStore(), bots = s.server!.bots.filter((b) => g.members.some((m) => m.user.id === b.id)), [pick, setPick] = useState(""), [rules, setRules] = useState<{ id: string; type: number; permission: boolean }[] | null>(null);
  const [app, id] = (pick || (bots[0] ? `${bots[0].id}:${bots[0].id}` : ":")).split(":") as [string, string], path = `/applications/${app}/guilds/${g.id}/commands/${id}/permissions`;
  const all = (BigInt(g.id) - 1n).toString();
  useEffect(() => { setRules(null); if (app) as("GET", path, undefined, { quiet: true }).then((r) => setRules(r.permissions), () => setRules([])); }, [path]);
  if (!bots.length) return <p>No bot is in this server.</p>;
  const save = (next: NonNullable<typeof rules>) => as("PUT", path, { permissions: next }).then(() => setRules(next), () => {});
  const name = (r: { id: string; type: number }) => r.type === 1 ? `@${r.id === g.id ? "everyone" : g.roles.find((x) => x.id === r.id)?.name ?? r.id}` : r.type === 2 ? g.members.find((m) => m.user.id === r.id)?.user.username ?? r.id : r.id === all ? "All channels" : `#${g.channels.find((c) => c.id === r.id)?.name ?? r.id}`;
  const free = (type: number, x: string) => !rules?.some((r) => r.type === type && r.id === x);
  return (
    <div className="split">
      <div className="side">{bots.map((b) => <Fragment key={b.id}><button className={id === b.id ? "on" : ""} onClick={() => setPick(`${b.id}:${b.id}`)}><b>{s.server!.users.find((u) => u.id === b.id)?.username}</b><small>all</small></button>
        {b.commands.filter((c) => !c.guild_id || c.guild_id === g.id).map((c) => <button key={c.id} className={id === c.id ? "on" : ""} onClick={() => setPick(`${b.id}:${c.id}`)}>{c.type === 1 ? "/" : ""}{c.name}</button>)}</Fragment>)}</div>
      <div>
        <p>{app === id ? "These rules are for all commands of this bot." : "These rules are for this command only. They replace the rules for all commands."} Administrators can always use all commands.</p>
        <select aria-label="Add a role, a member or a channel" value="" onChange={(e) => { const [type, x] = e.target.value.split(":"); void save([...rules!, { id: x!, type: Number(type), permission: false }]); }}>
          <option value="">Add a rule for…</option>
          <optgroup label="Roles">{g.roles.filter((r) => free(1, r.id)).map((r) => <option key={r.id} value={`1:${r.id}`}>{r.name}</option>)}</optgroup>
          <optgroup label="Members">{g.members.filter((m) => !m.user.bot && free(2, m.user.id)).slice(0, 200).map((m) => <option key={m.user.id} value={`2:${m.user.id}`}>{m.user.username}</option>)}</optgroup>
          <optgroup label="Channels">{free(3, all) && <option value={`3:${all}`}>All channels</option>}{g.channels.filter((c) => c.type !== 4 && free(3, c.id)).map((c) => <option key={c.id} value={`3:${c.id}`}>{c.name}</option>)}</optgroup></select>
        {rules?.map((r) => <div key={`${r.type}${r.id}`} className="tri"><span>{name(r)}</span><span role="radiogroup" aria-label={name(r)}>
          <button role="radio" aria-checked={!r.permission} aria-label="Deny" className={r.permission ? "" : "no"} onClick={() => save(rules.map((x) => (x === r ? { ...r, permission: false } : x)))}><X size={16} /></button><button role="radio" aria-checked={r.permission} aria-label="Allow" className={r.permission ? "yes" : ""} onClick={() => save(rules.map((x) => (x === r ? { ...r, permission: true } : x)))}><Check size={16} /></button><button aria-label="Remove the rule" onClick={() => save(rules.filter((x) => x !== r))}><Trash2 size={14} /></button></span></div>)}
        {rules && !rules.length && <p>No rules. The bot decides who can use its commands.</p>}
      </div>
    </div>
  );
}

const ACTIONS: Record<number, string> = { 1: "changed the server", 10: "created a channel", 11: "changed a channel", 12: "deleted a channel", 13: "added channel permissions for", 14: "changed channel permissions for", 15: "removed channel permissions for", 20: "kicked", 21: "removed inactive members", 22: "banned", 23: "removed the ban of", 24: "changed", 25: "changed the roles of", 26: "moved a member in voice", 27: "disconnected a member from voice", 28: "added the bot", 30: "created the role", 31: "changed the role", 32: "deleted the role", 72: "deleted a message of", 73: "deleted many messages", 74: "pinned a message of", 75: "unpinned a message of", 40: "created an invite", 41: "changed an invite", 42: "deleted an invite", 50: "created the webhook", 51: "changed the webhook", 52: "deleted the webhook", 60: "added the emoji", 61: "changed the emoji", 62: "deleted the emoji", 80: "added an integration", 81: "changed an integration", 82: "removed an integration", 83: "started the stage", 84: "changed the stage", 85: "ended the stage", 130: "added the sound", 131: "changed the sound", 132: "deleted the sound", 90: "added the sticker", 91: "changed the sticker", 92: "deleted the sticker", 100: "created the event", 101: "changed the event", 102: "deleted the event", 110: "created the thread", 111: "changed the thread", 112: "deleted the thread", 140: "created the AutoMod rule", 141: "changed the AutoMod rule", 142: "deleted the AutoMod rule", 143: "had a message blocked by AutoMod", 144: "had a message flagged by AutoMod", 145: "got a timeout from AutoMod", 146: "was stopped by AutoMod", 166: "set up onboarding", 167: "changed onboarding", 121: "changed who can use commands" };
function Audit({ g }: { g: Guild }) {
  const [log, setLog] = useState<any>(null);
  useEffect(() => { const load = () => as("GET", `/guilds/${g.id}/audit-logs?limit=100`).then(setLog, () => {}); void load(); return onLive((e) => { if (e.type === "event" && e.t === "GUILD_AUDIT_LOG_ENTRY_CREATE") void load(); }); }, [g.id]);
  if (!log) return <p>Loading…</p>;
  const name = (id: string) => log.users.find((u: any) => u.id === id)?.username ?? g.roles.find((r) => r.id === id)?.name ?? g.channels.find((c) => c.id === id)?.name ?? "";
  return log.audit_log_entries.length ? <div className="audit">{log.audit_log_entries.map((e: any) => (
    <details key={e.id}><summary><b>{name(e.user_id)}</b> {ACTIONS[e.action_type] ?? `did action ${e.action_type}`} <b>{e.action_type === 1 ? "" : name(e.target_id) || e.changes?.find((c: any) => c.key === "name")?.new_value || e.changes?.find((c: any) => c.key === "name")?.old_value}</b><time>{time(Date.parse(new Date(Number(BigInt(e.id) >> 22n) + 1420070400000).toISOString()), "R")}</time></summary>
      {e.reason && <p>Reason: {e.reason}</p>}{e.changes?.map((c: any, i: number) => <p key={i}>{c.key}: {JSON.stringify(c.old_value ?? null)} → {JSON.stringify(c.new_value ?? null)}</p>)}{e.options && <p>{JSON.stringify(e.options)}</p>}</details>))}</div> : <p>Nothing happened yet.</p>;
}

export function ChannelSettings({ id }: { id: string }) {
  const s = useStore(), g = guildOf(s), c = g?.channels.find((x) => x.id === id);
  if (!g || !c) return null;
  const forum = isForum(c), text = c.type === 0 || c.type === 5 || forum;
  const tabs: [string, () => ReactNode][] = [["Overview", () => <>
    <Form fields={[
      { name: "name", label: "Name", value: c.name, required: true, max: 100 },
      ...(text ? [{ name: "topic", label: forum ? "Guidelines for posts" : "Topic", type: "textarea" as const, value: c.topic ?? "", max: forum ? 4096 : 1024 }, { name: "rate_limit_per_user", label: "Slow mode", type: "select" as const, value: String(c.rate_limit_per_user ?? 0), options: ([[0, "Off"], [5, "5 seconds"], [10, "10 seconds"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"], [3600, "1 hour"], [21600, "6 hours"]] as const).map(([n, l]): [string, string] => [String(n), l]) }, { name: "nsfw", label: "Age-restricted channel", type: "checkbox" as const, value: !!c.nsfw }] : []),
      ...(text ? [{ name: "default_auto_archive_duration", label: "Close threads after no messages for", type: "select" as const, value: String(c.default_auto_archive_duration ?? 4320), options: [["60", "1 hour"], ["1440", "24 hours"], ["4320", "3 days"], ["10080", "1 week"]] as [string, string][] }] : []),
      ...(c.type === 0 || c.type === 5 ? [{ name: "type", label: "Type", type: "select" as const, value: String(c.type), options: [["0", "Text"], ["5", "Announcement"]] as [string, string][] }] : []),
      ...(c.type === 2 ? [{ name: "user_limit", label: "User limit", type: "number" as const, value: c.user_limit ?? 0, min: 0, max: 99, hint: "0 means no limit." }] : []),
      ...(c.type !== 4 ? [{ name: "parent_id", label: "Category", type: "select" as const, value: c.parent_id ?? "", options: [["", "None"], ...g.channels.filter((x) => x.type === 4).map((x): [string, string] => [x.id, x.name])] as [string, string][] }] : []),
    ]} save={(v) => as("PATCH", `/channels/${id}`, Object.fromEntries(Object.entries(orNull(v, "topic", "parent_id")).map(([k, x]) => [k, ["rate_limit_per_user", "default_auto_archive_duration", "type"].includes(k) ? Number(x) : x])))} />
    <button className="button red" onClick={() => confirm(`Delete ${c.name}`, "You cannot undo this.", "Delete", async () => { await as("DELETE", `/channels/${id}`); set({ modal: null }); })}><Trash2 size={16} /> Delete</button></>]];
  if (can(c.permissions, P.MANAGE_ROLES)) tabs.push(["Permissions", () => <Overwrites g={g} id={id} />]);
  if (forum && can(c.permissions, P.MANAGE_CHANNELS)) tabs.splice(1, 0, ["Tags", () => <ForumTags c={c} />]);
  if (c.type !== 4 && can(c.permissions, P.MANAGE_CHANNELS)) tabs.push(["Invites", () => <Invites g={g} channel={c} />]);
  if (c.type !== 4 && can(c.permissions, P.MANAGE_WEBHOOKS)) tabs.push(["Webhooks", () => <Webhooks g={g} channel={c} />]);
  return <Full title={`${text ? "#" : ""}${c.name}`} tabs={tabs} />;
}

function Overwrites({ g, id }: { g: Guild; id: string }) {
  const c = g.channels.find((x) => x.id === id)!, list: Overwrite[] = c.permission_overwrites.some((o) => o.id === g.id) ? c.permission_overwrites : [{ id: g.id, type: 0, allow: "0", deny: "0" }, ...c.permission_overwrites];
  const [who, setWho] = useState(g.id), o = list.find((x) => x.id === who) ?? list[0]!, path = `/channels/${id}/permissions/${o.id}`;
  const name = (x: Overwrite) => (x.type === 0 ? g.roles.find((r) => r.id === x.id)?.name : g.members.find((m) => m.user.id === x.id)?.user.username) ?? x.id;
  const put = (bit: bigint, to: number) => { const allow = BigInt(o.allow) & ~bit, deny = BigInt(o.deny) & ~bit; return as("PUT", path, { type: o.type, allow: String(to > 0 ? allow | bit : allow), deny: String(to < 0 ? deny | bit : deny) }).catch(() => {}); };
  return (
    <div className="split">
      <div className="side">
        <select aria-label="Add a role or a member" value="" onChange={async (e) => { const [type, x] = e.target.value.split(":"); await as("PUT", `/channels/${id}/permissions/${x}`, { type: Number(type), allow: "0", deny: "0" }); setWho(x!); }}>
          <option value="">Add role or member…</option><optgroup label="Roles">{g.roles.filter((r) => !list.some((x) => x.id === r.id)).map((r) => <option key={r.id} value={`0:${r.id}`}>{r.name}</option>)}</optgroup>
          <optgroup label="Members">{g.members.filter((m) => !list.some((x) => x.id === m.user.id)).slice(0, 200).map((m) => <option key={m.user.id} value={`1:${m.user.id}`}>{m.user.username}</option>)}</optgroup></select>
        {list.map((x) => <button key={x.id} className={x.id === o.id ? "on" : ""} onClick={() => setWho(x.id)}>{name(x)}</button>)}
      </div>
      <div>
        <div className="row"><b>{name(o)}</b><span className="space" />{c.permission_overwrites.some((x) => x.id === o.id) && <button className="button red" onClick={() => as("DELETE", path).then(() => setWho(g.id))}>Remove</button>}</div>
        {CHANNEL_GROUPS.filter(([, k]) => k.length).map(([title, keys]) => <fieldset key={title}><legend>{title}</legend>{keys.map((k) => { const now = BigInt(o.allow) & P[k] ? 1 : BigInt(o.deny) & P[k] ? -1 : 0; return (
          <div key={k} className="tri"><span>{words(k)}</span><span role="radiogroup" aria-label={words(k)}>
            <button role="radio" aria-checked={now === -1} aria-label="Deny" className={now === -1 ? "no" : ""} onClick={() => put(P[k], -1)}><X size={16} /></button><button role="radio" aria-checked={now === 0} aria-label="Inherit" className={now === 0 ? "mid" : ""} onClick={() => put(P[k], 0)}><Slash size={14} /></button><button role="radio" aria-checked={now === 1} aria-label="Allow" className={now === 1 ? "yes" : ""} onClick={() => put(P[k], 1)}><Check size={16} /></button></span></div>); })}</fieldset>)}
      </div>
    </div>
  );
}
