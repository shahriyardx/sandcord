import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ArrowDown, ArrowUp, Bell, BellOff, CalendarDays, ChevronDown, ChevronRight, CodeXml, FolderPlus, Headphones, HeadphoneOff, IdCard, Link2, Megaphone, LogOut, MessageCircle, Mic, MicOff, Plus, PlusCircle, Settings, Shield, ShieldCheck, Trash2, UserPlus, UserRound, UserRoundCog, UsersRound, Wrench, X } from "./icons.tsx";
import { useState } from "react";
import { P } from "@fakecord/server/src/permissions.ts";
import { as, become, control, openChannel, openDm, openGuild, useLoad } from "./api.ts";
import { ChannelIcon, Chat } from "./chat.tsx";
import { linkedRoles } from "./apps.tsx";
import { joinByInvite, newInvite, showEvents } from "./extras.tsx";
import { copy, leave, memberMenu, showProfile } from "./members.tsx";
import { ChannelSettings, GuildSettings } from "./settings.tsx";
import { can, type Channel, get, type Guild, guildOf, isForum, isMuted, isText, mute, type MenuItem, nameOf, set, useStore } from "./store.ts";
import { threadMenu, threadsOf } from "./threads.tsx";
import { Audience, HandUp, isVoice, stageMenu, VoicePanel, VoiceRoom } from "./voice.tsx";
import { ask, Avatar, CloseButton, confirm, Dialog, GuildIcon, openMenu, openModal, Tag } from "./ui.tsx";

export function Discord() {
  const s = useStore(), guild = guildOf(s);
  if (!s.view || !s.server) return <div className="loading">Loading…</div>;
  return (
    <div className="discord">
      <header className="top">
        <span className="here">{guild ? <><i className="crumbicon"><GuildIcon guild={guild} size={18} /></i>{guild.name}</> : <><MessageCircle size={16} />Direct messages</>}</span>
        <a className="icon" href="/admin" title="Admin panel" aria-label="Admin panel"><Wrench size={18} /></a>
        <a className="icon" href="/developers" title="Developer dashboard" aria-label="Developer dashboard"><CodeXml size={18} /></a>
      </header>
      <div className="left">
        <Rail />
        <nav className="sidebar" aria-label="Channels">{guild ? <Channels guild={guild} /> : <Home />}</nav>
        <UserPanel />
      </div>
      {s.room && guild?.channels.some((c) => c.id === s.room) ? <VoiceRoom g={guild} id={s.room} /> : <Chat />}
    </div>
  );
}

// ---- Servers ----
const people = () => get().server!.users.filter((u) => !u.bot);
export const newGuild = () => ask("Create a server", [{ name: "name", label: "Server name", required: true, max: 100, value: `${get().view?.me.global_name ?? get().view?.me.username}'s server` }, { name: "count", label: "Fill it with members", type: "number", value: 0, min: 0, max: 5000, hint: "New fake members, from 0 to 5000." }], "Create", async (v) => {
  const g = await control("guild", { name: v.name, owner_id: get().me });
  if (v.count) await control("populate", { guild_id: g.id, count: v.count });
  await openGuild(g.id);
});
const fromTemplate = () => ask("Create a server from a template", [{ name: "template", label: "Template code", required: true }, { name: "name", label: "Server name", required: true, max: 100 }], "Create", async (v) => { const g = await control("guild", { template: v.template.trim().split("/").pop(), name: v.name, owner_id: get().me }); await openGuild(g.id); }, false, "Make a template in the settings of a server.");
const useAnInvite = () => ask("Join a server", [{ name: "code", label: "Invite link or code", required: true }], "Join", (v) => joinByInvite(v.code.trim().split("/").pop()!));
export const fill = (g: { id: string }) => ask("Fill the server with members", [{ name: "count", label: "How many", type: "number", value: 50, min: 1, max: 5000, required: true }], "Add members", (v) => control("populate", { guild_id: g.id, count: v.count }), false, "They look as if they were always here, so bots get no join events. Bots connect again to read the new list.");
export function join(g: Pick<Guild, "id" | "members">): void {
  const here = new Set(g.members.map((m) => m.user.id));
  ask("Someone joins", [
    { name: "user", label: "Who", type: "select", value: "", options: [["", "A new person"], ...get().server!.users.filter((u) => !here.has(u.id)).map((u): [string, string] => [u.id, u.username + (u.bot ? " (bot)" : "")])] },
    { name: "username", label: "Name of the new person", placeholder: "Leave empty for a random name", max: 32 },
    { name: "invite", label: "With invite code", placeholder: "Optional. The use of the invite counts." },
  ], "Join", (v) => control("join", { ...(v.invite ? { invite: v.invite.trim().split("/").pop() } : { guild_id: g.id }), ...(v.user ? { user_id: v.user } : { username: v.username || undefined }) }), false, "Bots get the same event as for a real join.");
}

function guildMenu(g: Guild): MenuItem[] {
  const may = (p: bigint) => can(g.permissions, p);
  return [
    ...(may(P.CREATE_INSTANT_INVITE) ? [{ label: "Invite People…", icon: <UserPlus size={18} />, onClick: () => { const c = g.channels.find((x) => x.id === g.system_channel_id) ?? g.channels.find(isText); if (c) newInvite(c, g); } }] : []), { label: "Events", icon: <CalendarDays size={18} />, onClick: () => showEvents(g.id) }, ...(g.roles.some((r) => r.links) ? [{ label: "Linked Roles", icon: <Link2 size={18} />, onClick: () => linkedRoles(g) }] : []), "-",
    { label: "Someone Joins…", icon: <UserRound size={18} />, onClick: () => join(g) }, { label: "Fill with Members…", icon: <UsersRound size={18} />, onClick: () => fill(g) }, "-",
    ...(may(P.MANAGE_GUILD) || may(P.MANAGE_ROLES) || may(P.BAN_MEMBERS) || may(P.VIEW_AUDIT_LOG) ? [{ label: "Server Settings", icon: <Settings size={18} />, onClick: () => openModal(<GuildSettings id={g.id} />) }] : []),
    ...(may(P.MANAGE_CHANNELS) ? [{ label: "Create Channel", icon: <PlusCircle size={18} />, onClick: () => newChannel(g, null) }, { label: "Create Category", icon: <FolderPlus size={18} />, onClick: () => newChannel(g, null, 4) }] : []), "-",
    ...(g.owner_id === get().me || get().power ? [{ label: "Delete Server", icon: <Trash2 size={18} />, danger: true, onClick: () => confirm(`Delete ${g.name}`, "This deletes the server and all its messages. You cannot undo it.", "Delete server", () => control("guild/delete", { guild_id: g.id, ...(get().power ? {} : { user_id: get().me }) })) }]
      : [{ label: "Leave Server", icon: <LogOut size={18} />, danger: true, onClick: () => leave(g, get().view!.me) }]), "-",
    { label: "Copy Server ID", icon: <IdCard size={18} />, onClick: () => copy(g.id) },
  ];
}

function Rail() {
  const s = useStore(), badge = (ids: string[]) => ids.reduce((n, id) => n + (s.unread[id] ?? 0), 0);
  const item = (id: string, name: string, ids: string[], body: React.ReactNode, menu?: MenuItem[]) => {
    const n = badge(ids), fresh = ids.some((x) => x in s.unread);
    return (
      <li key={id} className={`${s.guildId === id ? "on" : ""}${fresh ? " fresh" : ""}`}>
        <button className="server" aria-label={name} aria-current={s.guildId === id} title={name} onClick={() => void openGuild(id)} onContextMenu={menu && ((e) => openMenu(e, menu))}>{body}</button>
        {n > 0 && <b className="badge">{n > 99 ? "99+" : n}</b>}
      </li>
    );
  };
  return (
    <nav className="rail" aria-label="Servers"><ul>
      {item("home", "Direct messages", s.view!.dms.map((c) => c.id), <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden><path d="M10 25V8h13M10 16h10" stroke="currentColor" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>)}
      <hr />
      {s.view!.guilds.map((g) => item(g.id, g.name, g.channels.map((c) => c.id), <GuildIcon guild={g} />, guildMenu(g)))}
      <li><button className="server add" aria-label="Add a server" title="Add a server" onClick={(e) => openMenu(e, [{ label: "Create a Server…", onClick: newGuild }, { label: "Create from a Template…", onClick: fromTemplate }, { label: "Join with an Invite…", onClick: useAnInvite }])}><Plus size={24} /></button></li>
    </ul></nav>
  );
}

// ---- Channels ----
function newChannel(g: Guild, parent: string | null, type?: number): void {
  ask(type === 4 ? "Create category" : "Create channel", [
    ...(type === 4 ? [] : [{ name: "type", label: "Channel type", type: "cards" as const, value: String(type ?? 0), options: [["0", "Text"], ["2", "Voice"], ["15", "Forum"], ["5", "Announcement"], ["13", "Stage"]] as [string, string][],
      about: Object.fromEntries([[0, "Send messages, pictures, emoji and polls"], [2, "Talk together, or listen to a bot"], [15, "A place for posts and answers"], [5, "News that other servers can follow"], [13, "A few people speak, the others listen"]].map(([t, text]) => [t, [<ChannelIcon type={t as number} size={22} />, text] as [React.ReactNode, string]])) }]),
    { name: "name", label: type === 4 ? "Category name" : "Channel name", required: true, max: 100, placeholder: type === 4 ? "New category" : "new-channel" },
    { name: "secret", label: "Private", type: "checkbox" as const, hint: "Only members with the right to manage, or the ones you choose later, can see it." },
  ], "Create", async (v) => {
    const c = await as("POST", `/guilds/${g.id}/channels`, { name: v.name, type: type ?? Number(v.type), parent_id: parent, ...(v.secret ? { permission_overwrites: [{ id: g.id, type: 0, allow: "0", deny: String(P.VIEW_CHANNEL) }] } : {}) });
    if (isText(c) || isForum(c)) setTimeout(() => void openChannel(c.id), 150);
  });
}
function channelMenu(g: Guild, c: Channel): MenuItem[] {
  const may = can(c.permissions, P.MANAGE_CHANNELS);
  return [
    ...(c.type !== 4 && can(c.permissions, P.CREATE_INSTANT_INVITE) ? [{ label: "Invite People…", icon: <UserPlus size={18} />, onClick: () => newInvite(c, g) }] : []),
    { label: isMuted(get(), { id: c.id, parent_id: null }) ? c.type === 4 ? "Unmute Category" : "Unmute Channel" : c.type === 4 ? "Mute Category" : "Mute Channel", icon: isMuted(get(), { id: c.id, parent_id: null }) ? <Bell size={18} /> : <BellOff size={18} />, onClick: () => mute(c.id, !isMuted(get(), { id: c.id, parent_id: null })) },
    ...stageMenu(g, c),
    ...(c.type === 5 ? [{ label: "Follow…", icon: <Megaphone size={18} />, onClick: () => { const to = get().view!.guilds.flatMap((x) => x.channels.filter((y) => y.type === 0 && can(y.permissions, P.MANAGE_WEBHOOKS)).map((y): [string, string] => [y.id, `${x.name} / #${y.name}`])); ask(`Follow #${c.name}`, [{ name: "to", label: "Show its news in", type: "select", value: to[0]?.[0], options: to }], "Follow", (v) => as("POST", `/channels/${c.id}/followers`, { webhook_channel_id: v.to }), false, "Each message that someone publishes goes there."); } }] : []),
    ...(may ? [{ label: c.type === 4 ? "Edit Category" : "Edit Channel", icon: <Settings size={18} />, onClick: () => openModal(<ChannelSettings id={c.id} />) }, ...(c.type === 4 ? [{ label: "Create Channel", icon: <PlusCircle size={18} />, onClick: () => newChannel(g, c.id) }] : [])] : []),
    ...(may ? [{ label: "Move Up", icon: <ArrowUp size={18} />, onClick: () => move(g, c, -1) }, { label: "Move Down", icon: <ArrowDown size={18} />, onClick: () => move(g, c, 1) }, "-" as const, { label: c.type === 4 ? "Delete Category" : "Delete Channel", icon: <Trash2 size={18} />, danger: true, onClick: () => confirm(`Delete ${c.name}`, "You cannot undo this.", "Delete", () => as("DELETE", `/channels/${c.id}`)) }] : []), "-",
    { label: "Copy Channel ID", icon: <IdCard size={18} />, onClick: () => copy(c.id) },
  ];
}
const order = (a: Channel, b: Channel) => Number(isVoice(a)) - Number(isVoice(b)) || a.position - b.position || a.id.localeCompare(b.id);
async function move(g: Guild, c: Channel, by: number) {
  const list = g.channels.filter((x) => (c.type === 4 ? x.type === 4 : x.type !== 4 && x.parent_id === c.parent_id)).sort(order), i = list.findIndex((x) => x.id === c.id);
  if (!list[i + by]) return;
  [list[i], list[i + by]] = [list[i + by]!, list[i]!];
  await as("PATCH", `/guilds/${g.id}/channels`, list.map((x, position) => ({ id: x.id, position })));
}

function Channels({ guild: g }: { guild: Guild }) {
  const [shut, setShut] = useState<Set<string>>(new Set()), s = useStore(), [events] = useLoad<any[]>(`/guilds/${g.id}/scheduled-events`, /^GUILD_SCHEDULED_EVENT_(C|D|UPDATE)/, []);
  const row = (c: Channel) => {
    const inside = g.voice_states.filter((v) => v.channel_id === c.id), manage = can(c.permissions, P.MANAGE_CHANNELS);
    return (
      <li key={c.id} className={`${(s.room ?? s.channelId) === c.id ? "on" : ""}${c.id in s.unread ? " fresh" : ""}${isMuted(s, c) ? " muted" : ""}`}>
        <div className="channel" onContextMenu={(e) => openMenu(e, channelMenu(g, c))}>
          <button onClick={() => void (isVoice(c) ? enter(g, c) : openChannel(c.id))}><ChannelIcon type={c.type} /><span>{c.name}</span>{!!c.user_limit && <small>{inside.length}/{c.user_limit}</small>}</button>
          {(s.unread[c.id] ?? 0) > 0 && <b className="badge">{s.unread[c.id]}</b>}
          {can(c.permissions, P.CREATE_INSTANT_INVITE) && <button className="icon gear" aria-label={`Invite people to ${c.name}`} title="Create invite" onClick={() => newInvite(c, g)}><UserPlus size={16} /></button>}
          {manage && <button className="icon gear" title="Edit channel" aria-label={`Edit ${c.name}`} onClick={() => openModal(<ChannelSettings id={c.id} />)}><Settings size={16} /></button>}
        </div>
        {threadsOf(g, c.id).filter((t) => t.id === s.channelId || (t.member && !t.thread_metadata!.archived)).map((t) => <div key={t.id} className={`channel thread${t.id === s.channelId ? " here" : ""}${t.id in s.unread ? " new" : ""}`} onContextMenu={(e) => openMenu(e, threadMenu(g, t))}><button onClick={() => void openChannel(t.id)}><span>{t.name}</span></button>{(s.unread[t.id] ?? 0) > 0 && <b className="badge">{s.unread[t.id]}</b>}</div>)}
        {g.stage_instances.filter((x) => x.channel_id === c.id).map((x) => <p key="stage" className="stage"><b>Live</b> {x.topic}</p>)}
        {inside.length > 0 && <ul className="inside">{inside.map((v) => {
          const u = g.members.find((m) => m.user.id === v.user_id)?.user;
          return u && <li key={u.id}><button onClick={(e) => showProfile(u, e)} onContextMenu={(e) => openMenu(e, memberMenu(u, g))}><span className={s.speaking[u.id] ? "ring on" : "ring"}><Avatar user={u} size={24} /></span><span>{nameOf(u, g)}</span>
            {v.request_to_speak ? <HandUp /> : v.suppress && <Audience />}
            {(v.mute || v.self_mute) && <MicOff size={14} color={v.mute ? "#f23f43" : undefined} />}{(v.deaf || v.self_deaf) && <HeadphoneOff size={14} color={v.deaf ? "#f23f43" : undefined} />}</button></li>;
        })}</ul>}
      </li>
    );
  };
  const shown = (c: Channel) => !s.hideMuted || !isMuted(s, c) || c.id === s.channelId || c.id in s.unread;
  const invite = g.channels.find((x) => x.id === g.system_channel_id) ?? g.channels.find(isText);
  /** The menu of the empty space, as in Discord. */
  const empty = (): MenuItem[] => [
    { label: "Hide Muted Channels", checked: s.hideMuted, onClick: () => set({ hideMuted: !s.hideMuted }) }, "-",
    ...(can(g.permissions, P.MANAGE_CHANNELS) ? [{ label: "Create Channel", onClick: () => newChannel(g, null) }, { label: "Create Category", onClick: () => newChannel(g, null, 4) }] : []),
    ...(invite && can(g.permissions, P.CREATE_INSTANT_INVITE) ? [{ label: "Invite to Server", onClick: () => newInvite(invite, g) }] : []),
  ];
  const inside = (id: string | null) => g.channels.filter((c) => c.type !== 4 && (c.parent_id === id || (id === null && c.parent_id && !g.channels.some((x) => x.id === c.parent_id)))).sort(order);
  return (
    <>
      <div className="title"><button onClick={(e) => openMenu({ preventDefault() {}, stopPropagation() {}, clientX: e.currentTarget.getBoundingClientRect().left + 10, clientY: e.currentTarget.getBoundingClientRect().bottom + 6 }, guildMenu(g))} onContextMenu={(e) => openMenu(e, guildMenu(g))}><span>{g.name}</span><ChevronDown size={14} /></button>
        {invite && can(g.permissions, P.CREATE_INSTANT_INVITE) && <button className="icon" aria-label="Invite people" title="Invite people" onClick={() => newInvite(invite, g)}><UserPlus size={20} /></button>}</div>
      <div className="list" onContextMenu={(e) => openMenu(e, empty())}>
        <ul><li><div className="channel"><button onClick={() => showEvents(g.id)}><CalendarDays size={20} /><span>Events</span></button>{!!events?.length && <b className={events.some((e) => e.status === 2) ? "count live" : "count"}>{events.some((e) => e.status === 2) ? "Now" : events.length}</b>}</div></li></ul><hr />
        <ul>{inside(null).filter(shown).map(row)}</ul>
        {g.channels.filter((c) => c.type === 4 && (!s.hideMuted || !inside(c.id).length || inside(c.id).some(shown))).sort(order).map((c) => (
          <section key={c.id}>
            <div className="category" onContextMenu={(e) => openMenu(e, channelMenu(g, c))}>
              <button aria-expanded={!shut.has(c.id)} onClick={() => { const next = new Set(shut); if (!next.delete(c.id)) next.add(c.id); setShut(next); }}><span>{c.name}</span>{shut.has(c.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</button>
              {can(c.permissions, P.MANAGE_CHANNELS) && <button className="icon" aria-label={`Create a channel in ${c.name}`} onClick={() => newChannel(g, c.id)}><Plus size={18} /></button>}
            </div>
            <ul>{inside(c.id).filter(shown).filter((x) => !shut.has(c.id) || x.id === s.channelId || x.id in s.unread).map(row)}</ul>
          </section>
        ))}
      </div>
    </>
  );
}
const enter = (g: Guild, c: Channel) => { set({ room: c.id }); if (!g.voice_states.some((v) => v.user_id === get().me && v.channel_id === c.id)) void control("voice", { user_id: get().me, guild_id: g.id, channel_id: c.id }); };

function Home() {
  const statusOf = (id: string) => { for (const g of s.view!.guilds) { const m = g.members.find((x) => x.user.id === id); if (m) return m.status; } return "offline"; };
  const s = useStore(), dms = [...s.view!.dms].sort((a, b) => Number(BigInt(b.last_message_id ?? b.id) - BigInt(a.last_message_id ?? a.id) > 0n) * 2 - 1);
  return (
    <>
      <div className="title"><span>Direct messages</span></div>
      <div className="list">
        <ul>{dms.map((c) => { const u = c.recipients![0]!; return (
          <li key={c.id} className={`${s.channelId === c.id ? "on" : ""}${c.id in s.unread ? " fresh" : ""}`}><div className="channel"><button onClick={() => void openChannel(c.id)} onContextMenu={(e) => openMenu(e, memberMenu(u))}><Avatar user={u} status={statusOf(u.id)} /><span>{nameOf(u)}</span><Tag user={u} /></button>{(s.unread[c.id] ?? 0) > 0 && <b className="badge">{s.unread[c.id]}</b>}</div></li>); })}</ul>
        <h2 className="label">Everyone</h2>
        <ul>{s.server!.users.filter((u) => u.id !== s.me && !dms.some((c) => c.recipients![0]!.id === u.id)).slice(0, 100).map((u) => <li key={u.id}><div className="channel"><button onClick={() => void openDm(u.id)} onContextMenu={(e) => openMenu(e, memberMenu(u))}><Avatar user={u} status={statusOf(u.id)} /><span>{nameOf(u)}</span><Tag user={u} /></button></div></li>)}</ul>
      </div>
    </>
  );
}

// ---- You ----
function UserPanel() {
  const s = useStore(), me = s.view!.me, g = s.view!.guilds.find((x) => x.voice_states.some((v) => v.user_id === me.id)), v = g?.voice_states.find((x) => x.user_id === me.id);
  const voice = (body: object) => control("voice", { user_id: me.id, guild_id: g!.id, ...body });
  const status = (x: string): MenuItem => ({ label: { online: "Online", idle: "Idle", dnd: "Do not disturb", offline: "Invisible" }[x]!, checked: s.view!.presence.status === x, onClick: () => control("presence", { user_id: me.id, status: x }) });
  return (
    <div className="you">
      {v && <VoicePanel g={g!} v={v} talking={s.talking} />}
      <div className="me">
        <button className="who" title="Switch person" onClick={() => openModal(<Switcher />)} onContextMenu={(e) => openMenu(e, [status("online"), status("idle"), status("dnd"), status("offline"), "-", { label: "Set Activity…", onClick: () => ask("Activity", [{ name: "type", label: "Type", type: "select", value: "0", options: [["0", "Playing"], ["2", "Listening to"], ["3", "Watching"], ["5", "Competing in"]] }, { name: "name", label: "Name", placeholder: "Leave empty to clear" }], "Save", (x) => control("presence", { user_id: me.id, activities: x.name ? [{ type: Number(x.type), name: x.name }] : [] })) }, { label: "Edit Profile…", onClick: editMe }])}>
          <Avatar user={me} status={s.view!.presence.status} /><span><b>{nameOf(me)}</b><small>Switch person</small></span></button>
        <button className={v?.self_mute ? "icon red" : "icon"} aria-label="Mute" title={v ? "Mute" : "Join a voice channel first"} disabled={!v} aria-pressed={!!v?.self_mute} onClick={() => voice({ self_mute: !v!.self_mute })}>{v?.self_mute ? <MicOff size={18} /> : <Mic size={18} />}</button>
        <button className={v?.self_deaf ? "icon red" : "icon"} aria-label="Deafen" title={v ? "Deafen" : "Join a voice channel first"} disabled={!v} aria-pressed={!!v?.self_deaf} onClick={() => voice({ self_deaf: !v!.self_deaf })}>{v?.self_deaf ? <HeadphoneOff size={18} /> : <Headphones size={18} />}</button>
        <button className={s.power ? "icon power" : "icon"} aria-label="Admin power" aria-pressed={s.power} title={s.power ? "Admin power is ON: you can do everything" : "Admin power is OFF: you have the rights of this person"} onClick={() => set({ power: !s.power })}>{s.power ? <ShieldCheck size={18} /> : <Shield size={18} />}</button>
        <button className="icon" aria-label="Edit profile" title="Edit profile" onClick={editMe}><UserRoundCog size={18} /></button>
      </div>
    </div>
  );
}
function editMe(): void {
  const { view, server } = get(), me = view!.me, full = server!.users.find((u) => u.id === me.id)!;
  ask("Edit profile", [
    { name: "username", label: "Username", value: me.username, required: true, max: 32 }, { name: "global_name", label: "Display name", value: me.global_name ?? "", max: 32 },
    { name: "avatar", label: "Picture", type: "file" }, { name: "dms_open", label: "Allow direct messages", type: "checkbox", value: full.dms_open !== false, hint: "Turn this off to test bots that write to people with closed messages (error 50007)." },
  ], "Save", (v) => control("user", { user_id: me.id, username: v.username, global_name: v.global_name || null, dms_open: v.dms_open, ...(v.avatar ? { avatar: v.avatar } : {}) }));
}

function Switcher() {
  const s = useStore(), [q, setQ] = useState(""), list = people().filter((u) => `${u.username} ${u.global_name}`.toLowerCase().includes(q.toLowerCase()));
  const role = (id: string) => s.view!.guilds.flatMap((g) => (g.owner_id === id ? [`Owner of ${g.name}`] : [g.roles.filter((r) => r.id !== g.id && g.members.find((m) => m.user.id === id)?.roles.includes(r.id)).sort((a, b) => b.position - a.position)[0]?.name].filter(Boolean)))[0];
  return (
    <Dialog label="Switch person">
      <header><h2>Who do you want to be?</h2><CloseButton /></header>
      <div className="fields"><Input autoFocus placeholder="Find a person" aria-label="Find a person" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && list[0]) { set({ modal: null }); void become(list[0].id); } }} />
        <div className="people">{list.slice(0, 100).map((u) => <button key={u.id} className={u.id === s.me ? "person on" : "person"} onClick={() => { set({ modal: null }); void become(u.id); }}><Avatar user={u} /><span><b>{nameOf(u)}</b><small>{u.username}{role(u.id) && ` • ${role(u.id)}`}</small></span></button>)}</div></div>
      <footer><Button onClick={() => ask("New person", [{ name: "username", label: "Username", required: true, max: 32 }], "Create", async (v) => { const u = await control("user", { username: v.username }); if (get().guildId !== "home") await control("join", { guild_id: get().guildId, user_id: u.id }); set({ modal: null }); await become(u.id); })}><UserRound size={16} /> New person</Button></footer>
    </Dialog>
  );
}
