// More tabs of the server settings: emoji, stickers, apps and webhooks, invites, automod, community, onboarding, template and requests.
import { Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { P } from "@fakecord/server/src/permissions.ts";
import { as, control, useLoad } from "./api.ts";
import { EmojiImg, emojiText, inviteLink, newInvite, parseEmoji, StickerImg } from "./extras.tsx";
import { time } from "./markdown.tsx";
import { copy } from "./members.tsx";
import { type Channel, get, type Guild, isText, nameOf, type Sound, toast } from "./store.ts";
import { ask, Avatar, avatarUrl, confirm, type Field } from "./ui.tsx";

const quiet = (p: Promise<unknown>) => { p.catch(() => {}); };
const lines = (v: unknown) => String(v ?? "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
const texts = (g: Guild): [string, string][] => g.channels.filter((c) => c.type === 0 || c.type === 5).map((c) => [c.id, `#${c.name}`]);
const roles = (g: Guild): [string, string][] => g.roles.filter((r) => r.id !== g.id && !r.managed).map((r) => [r.id, r.name]);
const people = (g: Guild): [string, string][] => g.members.filter((m) => !m.user.bot).map((m) => [m.user.id, nameOf(m.user, g)]);
const Item = ({ icon, title, note, children }: { icon?: ReactNode; title: ReactNode; note?: ReactNode; children?: ReactNode }) => <div className="person">{icon}<span><b>{title}</b>{note && <small>{note}</small>}</span>{children}</div>;
const Button = ({ onClick, children, red }: { onClick: () => void; children: ReactNode; red?: boolean }) => <button className={red ? "button red" : "button gray"} onClick={onClick}>{children}</button>;

// ---- Emoji and stickers ----
export function Emojis({ g }: { g: Guild }) {
  const base = `/guilds/${g.id}/emojis`;
  return <>
    <p>Use an emoji in a message as :name:. A bot sees it as &lt;:name:id&gt;.</p>
    <button className="button" onClick={() => ask("Add emoji", [{ name: "name", label: "Name", required: true, max: 32, hint: "Letters, numbers and _" }, { name: "image", label: "Picture, 256 KB or less", type: "file" }, { name: "roles", label: "Only for these roles", type: "multi", options: roles(g) }], "Add", (v) => as("POST", base, { ...v, roles: v.roles || [] }))}><Plus size={16} /> Add emoji</button>
    <div className="people">{g.emojis.map((e) => <Item key={e.id} icon={<EmojiImg e={e} size={32} />} title={`:${e.name}:`} note={e.animated ? "moves" : undefined}>
      <Button onClick={() => copy(`<${e.animated ? "a" : ""}:${e.name}:${e.id}>`)}>Copy for bot</Button><Button onClick={() => ask("Rename", [{ name: "name", label: "Name", required: true, value: e.name, max: 32 }], "Save", (v) => as("PATCH", `${base}/${e.id}`, v))}>Rename</Button><Button red onClick={() => quiet(as("DELETE", `${base}/${e.id}`))}>Delete</Button></Item>)}</div>
    {!g.emojis.length && <p>This server has no emoji of its own.</p>}</>;
}
export function Stickers({ g }: { g: Guild }) {
  const base = `/guilds/${g.id}/stickers`;
  return <>
    <p>PNG or GIF, 512 KB or less.</p>
    <button className="button" onClick={() => ask("Add sticker", [{ name: "name", label: "Name", required: true, max: 30 }, { name: "file", label: "Picture", type: "file" }, { name: "tags", label: "Emoji that fits", required: true, value: "🙂" }, { name: "description", label: "Description", max: 100 }], "Add", async ({ file, ...v }) => {
      // The page may not fetch data: addresses, so it reads the text itself.
      const [head, data] = String(file).split(","), bytes = Uint8Array.from(atob(data ?? ""), (x) => x.charCodeAt(0));
      await as("POST", base, v, { files: data ? [new File([bytes], "sticker.png", { type: /data:([^;]+)/.exec(head!)?.[1] })] : [] });
    })}><Plus size={16} /> Add sticker</button>
    <div className="people">{g.stickers.map((x) => <Item key={x.id} icon={<StickerImg s={x} size={64} />} title={x.name} note={x.description}><Button onClick={() => copy(x.id)}>Copy ID</Button><Button onClick={() => ask("Edit sticker", [{ name: "name", label: "Name", value: x.name, required: true, max: 30 }, { name: "tags", label: "Emoji that fits", value: x.tags, required: true }, { name: "description", label: "Description", value: x.description ?? "", max: 100 }], "Save", (v) => as("PATCH", `${base}/${x.id}`, v))}>Edit</Button><Button red onClick={() => quiet(as("DELETE", `${base}/${x.id}`))}>Delete</Button></Item>)}</div>
    {!g.stickers.length && <p>This server has no stickers of its own. All people can use the pack “fakecord basics”.</p>}</>;
}

export function Sounds({ g }: { g: Guild }) {
  const base = `/guilds/${g.id}/soundboard-sounds`;
  const fields = (x?: Sound): Field[] => [{ name: "name", label: "Name", required: true, max: 32, value: x?.name }, { name: "volume", label: "Volume, 0 to 100", type: "number", min: 0, max: 100, value: Math.round((x?.volume ?? 1) * 100) }, { name: "emoji", label: "Emoji", value: x?.emoji_id ? `:${g.emojis.find((e) => e.id === x.emoji_id)?.name}:` : x?.emoji_name ?? "" }];
  const body = ({ volume, emoji, ...v }: Record<string, any>) => { const e = parseEmoji(emoji); return { ...v, volume: volume === "" ? 1 : volume / 100, emoji_id: e?.id ?? null, emoji_name: e && !e.id ? e.name : null }; };
  return <>
    <p>MP3 or Ogg, 512 KB or less. A server can have 8 sounds.</p>
    <button className="button" onClick={() => ask("Add sound", [{ name: "sound", label: "File", type: "file", accept: "audio/mpeg,audio/ogg,.mp3,.ogg" }, ...fields()], "Add", (v) => as("POST", base, body(v)))}><Plus size={16} /> Add sound</button>
    <div className="people">{g.soundboard_sounds.map((x) => <Item key={x.sound_id} icon={x.emoji_id || x.emoji_name ? <EmojiImg e={{ id: x.emoji_id, name: x.emoji_name ?? "" }} size={24} /> : undefined} title={x.name} note={`volume ${Math.round(x.volume * 100)}`}>
      <Button onClick={() => { const a = new Audio(`/cdn/soundboard-sounds/${x.sound_id}`); a.volume = x.volume; a.play().catch((e) => toast(e.message, true)); }}>Listen</Button><Button onClick={() => copy(x.sound_id)}>Copy ID</Button>
      <Button onClick={() => ask("Edit sound", fields(x), "Save", (v) => as("PATCH", `${base}/${x.sound_id}`, body(v)))}>Edit</Button><Button red onClick={() => quiet(as("DELETE", `${base}/${x.sound_id}`))}>Delete</Button></Item>)}</div>
    {!g.soundboard_sounds.length && <p>This server has no sounds of its own. All people can use the fakecord sounds.</p>}</>;
}

// ---- Webhooks and bots ----
export function Webhooks({ g, channel }: { g: Guild; channel?: Channel }) {
  const [list, again] = useLoad<any[]>(channel ? `/channels/${channel.id}/webhooks` : `/guilds/${g.id}/webhooks`, /^WEBHOOKS_UPDATE/, []), rooms = g.channels.filter((c) => [0, 2, 5, 13, 15].includes(c.type)).map((c): [string, string] => [c.id, `#${c.name}`]);
  return <>
    <p>A webhook is an address. A program that sends text to it writes in the channel, with no bot.</p>
    <button className="button" onClick={() => ask("New webhook", [{ name: "name", label: "Name", value: "Captain Hook", required: true, max: 80 }, ...(channel ? [] : [{ name: "channel", label: "Channel", type: "select" as const, value: rooms[0]?.[0], options: rooms }]), { name: "avatar", label: "Picture", type: "file" }], "Create", (v) => as("POST", `/channels/${channel?.id ?? v.channel}/webhooks`, { name: v.name, ...(v.avatar ? { avatar: v.avatar } : {}) }).then(again))}><Plus size={16} /> New webhook</button>
    <div className="people">{list?.map((h) => <Item key={h.id} icon={<img className="round" src={avatarUrl({ id: h.id, avatar: h.avatar } as any)} alt="" width={32} height={32} />} title={h.name} note={h.type === 2 ? `follows ${h.source_guild?.name ?? "a deleted channel"}` : `#${g.channels.find((c) => c.id === h.channel_id)?.name} • made by ${h.user?.username ?? "?"}`}>
      {h.url && <><Button onClick={() => copy(h.url)}>Copy address</Button><Button onClick={() => ask("Send with this webhook", [{ name: "content", label: "Message", type: "textarea", required: true, max: 2000, value: "Hello from a webhook" }, { name: "username", label: "Other name", max: 80 }], "Send", (v) => as("POST", `/webhooks/${h.id}/${h.token}?wait=true`, { content: v.content, ...(v.username ? { username: v.username } : {}) }))}>Test</Button></>}
      <Button onClick={() => ask("Edit webhook", [{ name: "name", label: "Name", value: h.name, required: true, max: 80 }, { name: "channel_id", label: "Channel", type: "select", value: h.channel_id, options: rooms }, { name: "avatar", label: "Picture", type: "file" }], "Save", ({ avatar, ...v }) => as("PATCH", `/webhooks/${h.id}`, { ...v, ...(avatar ? { avatar } : {}) }))}>Edit</Button>
      <Button red onClick={() => quiet(as("DELETE", `/webhooks/${h.id}`))}>Delete</Button></Item>)}</div>
    {list && !list.length && <p>There are no webhooks.</p>}</>;
}
export function Integrations({ g }: { g: Guild }) {
  const [list] = useLoad<any[]>(`/guilds/${g.id}/integrations`, /^(INTEGRATION_|GUILD_INTEGRATIONS)/, []);
  return <><h3 className="label">Bots</h3><div className="people">{list?.map((x) => <Item key={x.id} icon={<Avatar user={x.application.bot} />} title={x.name} note="bot, slash commands"><Button red onClick={() => confirm(`Remove ${x.name}`, "The bot leaves the server.", "Remove", () => as("DELETE", `/guilds/${g.id}/integrations/${x.id}`))}>Remove</Button></Item>)}</div>{list && !list.length && <p>There are no bots.</p>}
    <h3 className="label">Webhooks</h3><Webhooks g={g} /></>;
}

// ---- Invites ----
export function Invites({ g, channel }: { g: Guild; channel?: Channel }) {
  const [list] = useLoad<any[]>(channel ? `/channels/${channel.id}/invites` : `/guilds/${g.id}/invites`, /^(INVITE_|GUILD_MEMBER_ADD)/, []), first = channel ?? g.channels.find(isText), [vanity, again] = useLoad<any>(channel ? null : `/guilds/${g.id}/vanity-url`);
  return <>
    {first && <button className="button" onClick={() => newInvite(first, g)}><Plus size={16} /> New invite</button>}
    <div className="people">{list?.map((i) => <Item key={i.code} title={i.code} note={`#${i.channel?.name} • ${i.uses}${i.max_uses ? ` of ${i.max_uses}` : ""} uses • by ${i.inviter?.username ?? "?"} • ${i.expires_at ? `stops ${time(Date.parse(i.expires_at), "R")}` : "never stops"}${i.temporary ? " • temporary" : ""}`}>
      <Button onClick={() => copy(inviteLink(i.code))}>Copy link</Button><Button onClick={() => ask("Someone uses this invite", [{ name: "username", label: "Name", placeholder: "Leave empty for a random name", max: 32 }], "Join", (v) => control("join", { invite: i.code, username: v.username || undefined }))}>Someone uses it</Button><Button red onClick={() => quiet(as("DELETE", `/invites/${i.code}`))}>Delete</Button></Item>)}</div>
    {list && !list.length && <p>There are no invites.</p>}
    {!channel && <><h3 className="label">Own link of the server</h3><Item title={vanity?.code ? inviteLink(vanity.code) : "None"} note={vanity?.code ? `${vanity.uses} uses` : "Discord calls this a vanity URL."}><Button onClick={() => ask("Own link", [{ name: "code", label: "Word", value: vanity?.code ?? "", placeholder: "Leave empty to remove it", max: 25 }], "Save", (v) => control("vanity", { guild_id: g.id, code: v.code || null }).then(again))}>Change</Button></Item></>}</>;
}

// ---- Automod ----
const KINDS: Record<number, string> = { 1: "Words", 3: "Spam", 4: "Ready word lists", 5: "Too many mentions", 6: "Words in names" }, LISTS: [string, string][] = [["1", "Bad language"], ["2", "Sexual words"], ["3", "Insults"]];
function editRule(g: Guild, kind: number, r?: any): void {
  const t = r?.trigger_metadata ?? {}, act = (type: number) => r?.actions.find((a: any) => a.type === type), f: Field[] = [{ name: "name", label: "Name of the rule", required: true, max: 100, value: r?.name ?? KINDS[kind] }];
  if (kind === 1 || kind === 6) f.push({ name: "keyword_filter", label: "Words", type: "textarea", value: t.keyword_filter?.join("\n") ?? "", hint: "One on each line. *word* also finds it inside other words." }, { name: "regex_patterns", label: "Patterns (regex)", type: "textarea", value: t.regex_patterns?.join("\n") ?? "" });
  if (kind === 4) f.push({ name: "presets", label: "Lists", type: "multi", options: LISTS, value: (t.presets ?? [1]).map(String), hint: "Our lists have a few words only, for tests." });
  if (kind === 1 || kind === 4 || kind === 6) f.push({ name: "allow_list", label: "Words that are always allowed", type: "textarea", value: t.allow_list?.join("\n") ?? "" });
  if (kind === 5) f.push({ name: "mention_total_limit", label: "Most mentions in one message", type: "number", min: 1, max: 50, value: t.mention_total_limit ?? 5 });
  if (kind === 6) f.push({ name: "hold", label: "Stop the member from writing until the name changes", type: "checkbox", value: r ? !!act(4) : true });
  else f.push({ name: "block", label: "Block the message", type: "checkbox", value: r ? !!act(1) : true }, { name: "custom", label: "Text for the person who wrote it", max: 150, value: act(1)?.metadata.custom_message ?? "" });
  f.push({ name: "alert", label: "Send an alert to", type: "select", value: act(2)?.metadata.channel_id ?? "", options: [["", "Nobody"], ...texts(g)] });
  if (kind === 1 || kind === 5) f.push({ name: "timeout", label: "Timeout", type: "select", value: String(act(3)?.metadata.duration_seconds ?? 0), options: [["0", "No"], ["60", "60 seconds"], ["300", "5 minutes"], ["600", "10 minutes"], ["3600", "1 hour"], ["86400", "1 day"], ["604800", "1 week"]] });
  f.push({ name: "exempt_roles", label: "Not for these roles", type: "multi", options: roles(g), value: r?.exempt_roles ?? [] }, { name: "exempt_channels", label: "Not in these channels", type: "multi", options: texts(g), value: r?.exempt_channels ?? [] });
  ask(r ? "Edit rule" : `New rule: ${KINDS[kind]}`, f, "Save", (v) => as(r ? "PATCH" : "POST", `/guilds/${g.id}/auto-moderation/rules${r ? `/${r.id}` : ""}`, {
    name: v.name, event_type: kind === 6 ? 2 : 1, ...(r ? {} : { trigger_type: kind, enabled: true }), exempt_roles: v.exempt_roles || [], exempt_channels: v.exempt_channels || [],
    trigger_metadata: kind === 3 ? {} : kind === 4 ? { presets: (v.presets || []).map(Number), allow_list: lines(v.allow_list) } : kind === 5 ? { mention_total_limit: Number(v.mention_total_limit) } : { keyword_filter: lines(v.keyword_filter), regex_patterns: String(v.regex_patterns).split("\n").filter(Boolean), allow_list: lines(v.allow_list) },
    actions: [...(v.block ? [{ type: 1, metadata: v.custom ? { custom_message: v.custom } : {} }] : []), ...(v.alert ? [{ type: 2, metadata: { channel_id: v.alert } }] : []), ...(Number(v.timeout) ? [{ type: 3, metadata: { duration_seconds: Number(v.timeout) } }] : []), ...(v.hold ? [{ type: 4, metadata: {} }] : [])],
  }), false, "Owners, administrators and people who can manage the server are never blocked.");
}
export function Automod({ g }: { g: Guild }) {
  const base = `/guilds/${g.id}/auto-moderation/rules`, [list] = useLoad<any[]>(base, /^AUTO_MODERATION_RULE/, []);
  return <><p>These rules check each message before it shows.</p>
    <div className="row">{Object.entries(KINDS).map(([k, name]) => <button key={k} className="button gray" onClick={() => editRule(g, Number(k))}><Plus size={16} /> {name}</button>)}</div>
    <div className="people">{list?.map((r) => <Item key={r.id} title={r.name} note={`${KINDS[r.trigger_type]} • ${r.actions.map((a: any) => ["", "block", "alert", "timeout", "hold"][a.type]).join(", ")}${r.trigger_metadata.keyword_filter?.length ? ` • ${r.trigger_metadata.keyword_filter.slice(0, 5).join(", ")}` : ""}`}>
      <label className="check"><input type="checkbox" checked={r.enabled} onChange={() => quiet(as("PATCH", `${base}/${r.id}`, { enabled: !r.enabled }))} /><span>On</span></label><Button onClick={() => editRule(g, r.trigger_type, r)}>Edit</Button><Button red onClick={() => quiet(as("DELETE", `${base}/${r.id}`))}>Delete</Button></Item>)}</div>
    {list && !list.length && <p>There are no rules.</p>}</>;
}

// ---- Community, welcome screen, widget, safety ----
export function Community({ g }: { g: Guild }) {
  const base = `/guilds/${g.id}`, on = (f: string) => g.features.includes(f), SWITCH = ["COMMUNITY", "INVITES_DISABLED", "DISCOVERABLE", "RAID_ALERTS_DISABLED"], flip = (f: string, more = {}) => as("PATCH", base, { ...more, features: SWITCH.filter((x) => (x === f ? !on(x) : on(x))) });
  const [welcome] = useLoad<any>(`${base}/welcome-screen`, /^GUILD_UPDATE/, { description: null, welcome_channels: [] }), [widget] = useLoad<any>(`${base}/widget`, /^GUILD_UPDATE/), now = (g as any).incidents_data, paused = (x?: string | null) => !!x && Date.parse(x) > Date.now();
  const save = (b: object) => quiet(as("PATCH", `${base}/welcome-screen`, b)), rooms = texts(g), pause = (key: string, off: boolean) => quiet(as("PUT", `${base}/incident-actions`, { [key]: off ? null : new Date(Date.now() + 3600_000).toISOString() }));
  return <>
    <fieldset><legend>Community</legend><label className="check"><input type="checkbox" checked={on("COMMUNITY")} onChange={() => on("COMMUNITY") ? quiet(flip("COMMUNITY")) : ask("Turn on Community", [{ name: "rules_channel_id", label: "Rules channel", type: "select", value: g.rules_channel_id ?? rooms[0]?.[0], options: rooms }, { name: "public_updates_channel_id", label: "News for moderators", type: "select", value: g.public_updates_channel_id ?? rooms[0]?.[0], options: rooms }], "Turn on", (v) => flip("COMMUNITY", v))} /><span>This is a Community server<small>Bots see COMMUNITY in the list of features.</small></span></label></fieldset>
    <fieldset><legend>Welcome screen</legend><label className="check"><input type="checkbox" checked={on("WELCOME_SCREEN_ENABLED")} onChange={() => save({ enabled: !on("WELCOME_SCREEN_ENABLED") })} /><span>Show it to new members</span></label>
      <Item title={welcome?.description || "No text yet"}><Button onClick={() => ask("Welcome text", [{ name: "description", label: "Text", max: 140, value: welcome?.description ?? "" }], "Save", async (v) => save({ description: v.description || null }))}>Change</Button></Item>
      {welcome?.welcome_channels.map((c: any) => <Item key={c.channel_id} icon={<EmojiImg e={{ id: c.emoji_id, name: c.emoji_name }} />} title={c.description} note={`#${g.channels.find((x) => x.id === c.channel_id)?.name}`}><Button red onClick={() => save({ welcome_channels: welcome.welcome_channels.filter((x: any) => x !== c) })}>Remove</Button></Item>)}
      {(welcome?.welcome_channels.length ?? 0) < 5 && <Button onClick={() => ask("Add a channel", [{ name: "channel_id", label: "Channel", type: "select", value: rooms[0]?.[0], options: rooms }, { name: "description", label: "What people do there", required: true, max: 50 }, { name: "emoji", label: "Emoji", value: "👋" }], "Add", async ({ emoji, ...v }) => { const e = parseEmoji(emoji); save({ welcome_channels: [...(welcome?.welcome_channels ?? []), { ...v, emoji_id: e?.id ?? null, emoji_name: e?.name ?? null }] }); })}>Add a channel</Button>}</fieldset>
    <fieldset><legend>Widget</legend><label className="check"><input type="checkbox" checked={!!widget?.enabled} onChange={() => quiet(as("PATCH", `${base}/widget`, { enabled: !widget?.enabled }))} /><span>Everyone can read a small card about this server<small>For websites. No login is needed.</small></span></label>
      <label className="field"><b>Invite channel</b><select value={widget?.channel_id ?? ""} onChange={(e) => quiet(as("PATCH", `${base}/widget`, { channel_id: e.target.value || null }))}>{[["", "No invite"], ...rooms].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      {widget?.enabled && <Button onClick={() => copy(`${location.origin}/api/v10/guilds/${g.id}/widget.json`)}>Copy address</Button>}</fieldset>
    <fieldset><legend>Safety</legend><label className="check"><input type="checkbox" checked={on("INVITES_DISABLED")} onChange={() => quiet(flip("INVITES_DISABLED"))} /><span>Stop all invites</span></label>
      {([["invites_disabled_until", "Stop invites for one hour"], ["dms_disabled_until", "Stop private messages between members for one hour"]] as const).map(([key, label]) => <label key={key} className="check"><input type="checkbox" checked={paused(now?.[key])} onChange={() => pause(key, paused(now?.[key]))} /><span>{label}</span></label>)}</fieldset></>;
}

// ---- Onboarding ----
export function Onboarding({ g }: { g: Guild }) {
  const path = `/guilds/${g.id}/onboarding`, [o] = useLoad<any>(path, /^GUILD_UPDATE/);
  if (!o) return <p>Loading…</p>;
  const save = (b: object) => as("PUT", path, b), rooms = g.channels.filter((c) => c.type !== 4).map((c): [string, string] => [c.id, `#${c.name}`]);
  const question = (p?: any) => ask(p ? "Edit question" : "New question", [{ name: "title", label: "Question", required: true, max: 100, value: p?.title }, { name: "single_select", label: "One answer only", type: "checkbox", value: p?.single_select ?? true }, { name: "required", label: "People must answer", type: "checkbox", value: !!p?.required }, { name: "in_onboarding", label: "Ask before they join", type: "checkbox", value: p?.in_onboarding ?? true },
    ...(p ? [] : [{ name: "first", label: "First answer", required: true, max: 50 }])], "Save", ({ first, ...v }) => save({ prompts: p ? o.prompts.map((x: any) => (x === p ? { ...p, ...v } : x)) : [...o.prompts, { id: "0", type: 0, ...v, options: [{ title: first, role_ids: [], channel_ids: [] }] }] }));
  const answer = (p: any, a?: any) => ask(a ? "Edit answer" : "New answer", [{ name: "title", label: "Answer", required: true, max: 50, value: a?.title }, { name: "description", label: "Description", max: 100, value: a?.description ?? "" }, { name: "emoji", label: "Emoji", value: emojiText(a?.emoji) }, { name: "role_ids", label: "Gives these roles", type: "multi", options: roles(g), value: a?.role_ids ?? [] }, { name: "channel_ids", label: "Shows these channels", type: "multi", options: rooms, value: a?.channel_ids ?? [] }], "Save", ({ emoji, ...v }) => {
    const next = { ...(a ? { id: a.id } : {}), ...v, role_ids: v.role_ids || [], channel_ids: v.channel_ids || [], emoji: parseEmoji(emoji) };
    return save({ prompts: o.prompts.map((x: any) => (x === p ? { ...p, options: a ? p.options.map((y: any) => (y === a ? next : y)) : [...p.options, next] } : x)) });
  });
  return <>
    <p>New members answer questions, and their answers give them roles.</p>
    <div className="row"><label className="check"><input type="checkbox" checked={o.enabled} onChange={() => quiet(save({ enabled: !o.enabled }))} /><span>On</span></label><span className="space" /><button className="button" onClick={() => question()}><Plus size={16} /> New question</button>
      {o.enabled && o.prompts.length > 0 && <Button onClick={() => ask("Someone answers", [{ name: "user_id", label: "Who", type: "select", value: get().me!, options: people(g) }, ...o.prompts.map((p: any): Field => ({ name: p.id, label: p.title, type: "multi", required: p.required, options: p.options.map((a: any) => [a.id, `${a.emoji?.id ? "" : a.emoji?.name ?? ""} ${a.title}`.trim()]) }))], "Send answers", (v) => control("onboarding", { guild_id: g.id, user_id: v.user_id, option_ids: o.prompts.flatMap((p: any) => v[p.id] || []) }).then(() => toast("Answers sent.")))}>Someone answers…</Button>}</div>
    <div className="cards">{o.prompts.map((p: any) => <section key={p.id} className="card"><div className="row"><h2>{p.title}</h2><span className="space" /><Button onClick={() => question(p)}>Edit</Button><Button onClick={() => answer(p)}>Add answer</Button><Button red onClick={() => quiet(save({ prompts: o.prompts.filter((x: any) => x !== p) }))}>Delete</Button></div>
      {p.options.map((a: any) => <Item key={a.id} icon={<EmojiImg e={a.emoji} />} title={a.title} note={[...a.role_ids.map((id: string) => `@${g.roles.find((r) => r.id === id)?.name}`), ...a.channel_ids.map((id: string) => `#${g.channels.find((c) => c.id === id)?.name}`)].join(", ") || "Gives nothing"}><Button onClick={() => answer(p, a)}>Edit</Button>{p.options.length > 1 && <Button red onClick={() => quiet(save({ prompts: o.prompts.map((x: any) => (x === p ? { ...p, options: p.options.filter((y: any) => y !== a) } : x)) }))}>Delete</Button>}</Item>)}</section>)}</div></>;
}

// ---- Template ----
export function Templates({ g }: { g: Guild }) {
  const base = `/guilds/${g.id}/templates`, [list, again] = useLoad<any[]>(base, undefined, []), t = list?.[0], form = (x?: any): Field[] => [{ name: "name", label: "Name", required: true, max: 100, value: x?.name ?? g.name }, { name: "description", label: "Description", max: 120, value: x?.description ?? "" }];
  if (!list) return <p>Loading…</p>;
  return <><p>A template copies the channels, roles and settings of this server, but not its messages or members. Use the code with the + button to make a new server.</p>
    {t ? <><Item title={t.name} note={`Code: ${t.code} • used ${t.usage_count} times${t.is_dirty ? " • the server has changed since" : ""}`} /><div className="row"><Button onClick={() => copy(t.code)}>Copy code</Button><Button onClick={() => quiet(as("PUT", `${base}/${t.code}`).then(again))}>Update from server</Button><Button onClick={() => ask("Edit template", form(t), "Save", (v) => as("PATCH", `${base}/${t.code}`, v).then(again))}>Edit</Button><Button red onClick={() => quiet(as("DELETE", `${base}/${t.code}`).then(again))}>Delete</Button></div></>
      : <button className="button" onClick={() => ask("New template", form(), "Create", (v) => as("POST", base, v).then(again))}><Plus size={16} /> Make a template</button>}</>;
}

// ---- Requests to join ----
export function Requests({ g }: { g: Guild }) {
  const path = `/guilds/${g.id}/requests`, [list, again] = useLoad<any>(path, /^GUILD_JOIN_REQUEST/, { guild_join_requests: [] }), decide = (id: string, b: object) => as("PATCH", `${path}/${id}`, b).then(again);
  return <><p>Some servers let people in only after a moderator says yes.</p>
    <button className="button" onClick={() => ask("Someone asks to join", [{ name: "username", label: "Name", required: true, max: 32 }, { name: "why", label: "Why do you want to join?", type: "textarea", value: "I like your server." }], "Ask", (v) => control("join-request", { guild_id: g.id, username: v.username, answers: { "Why do you want to join?": v.why } }).then(again))}><Plus size={16} /> Someone asks to join</button>
    <div className="people">{list?.guild_join_requests.map((q: any) => <Item key={q.id} icon={q.user && <Avatar user={q.user} />} title={q.user?.username ?? q.user_id} note={<>{q.form_responses.map((f: any) => f.response).join(" • ")} — {q.application_status.toLowerCase()}{q.rejection_reason && `: ${q.rejection_reason}`}</>}>
      {q.application_status === "SUBMITTED" && <><button className="button green" onClick={() => quiet(decide(q.id, { action: "APPROVED" }))}>Let in</button><Button red onClick={() => ask("Say no", [{ name: "r", label: "Reason", max: 160 }], "Say no", (v) => decide(q.id, { action: "REJECTED", rejection_reason: v.r || null }), true)}>Say no</Button></>}</Item>)}</div>
    {list && !list.guild_join_requests.length && <p>Nobody has asked.</p>}</>;
}

// ---- Forum tags ----
export function ForumTags({ c }: { c: Channel }) {
  const tags = c.available_tags ?? [], save = (available_tags: object[]) => as("PATCH", `/channels/${c.id}`, { available_tags }), form = (t?: any): Field[] => [{ name: "name", label: "Name", required: true, max: 50, value: t?.name }, { name: "emoji", label: "Emoji", value: emojiText(t && { id: t.emoji_id, name: t.emoji_name }) }, { name: "moderated", label: "Only moderators can use it", type: "checkbox", value: !!t?.moderated }];
  const made = ({ emoji, ...v }: Record<string, any>) => { const e = parseEmoji(emoji); return { ...v, emoji_id: e?.id ?? null, emoji_name: e?.id ? null : e?.name ?? null }; };
  return <><label className="check"><input type="checkbox" checked={!!((c.flags ?? 0) & 16)} onChange={() => quiet(as("PATCH", `/channels/${c.id}`, { flags: (c.flags ?? 0) ^ 16 }))} /><span>Each post must have a tag</span></label>
    <div className="people">{tags.map((t) => <Item key={t.id} icon={(t.emoji_id || t.emoji_name) && <EmojiImg e={{ id: t.emoji_id, name: t.emoji_name }} />} title={t.name} note={t.moderated ? "moderators only" : undefined}><Button onClick={() => ask("Edit tag", form(t), "Save", (v) => save(tags.map((x) => (x === t ? { id: t.id, ...made(v) } : x))))}>Edit</Button><Button red onClick={() => quiet(save(tags.filter((x) => x !== t)))}>Delete</Button></Item>)}</div>
    {tags.length < 20 && <button className="button" onClick={() => ask("New tag", form(), "Create", (v) => save([...tags, made(v)]))}><Plus size={16} /> New tag</button>}</>;
}

/** All tabs that this person can open, in Discord's order. */
export function moreTabs(g: Guild, may: (p: bigint) => boolean): [string, () => ReactNode][] {
  const all: [bigint, string, (p: { g: Guild }) => ReactNode][] = [
    [P.CREATE_GUILD_EXPRESSIONS, "Emoji", Emojis], [P.CREATE_GUILD_EXPRESSIONS, "Stickers", Stickers], [P.CREATE_GUILD_EXPRESSIONS, "Soundboard", Sounds], [P.MANAGE_GUILD, "Integrations", Integrations], [P.MANAGE_GUILD, "Invites", Invites], [P.MANAGE_GUILD, "AutoMod", Automod],
    [P.MANAGE_GUILD, "Community", Community], [P.MANAGE_GUILD | P.MANAGE_ROLES, "Onboarding", Onboarding], [P.MANAGE_GUILD, "Template", Templates], [P.KICK_MEMBERS, "Requests to join", Requests],
  ];
  return all.filter(([p, name]) => may(p) || (/Emoji|Stickers|Soundboard/.test(name) && may(P.MANAGE_GUILD_EXPRESSIONS))).map(([, name, Tab]) => [name, () => <Tab g={g} />]);
}
