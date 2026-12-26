// Slash commands, buttons, menus and forms: what a person sees and presses.
import { Check, ChevronDown, ExternalLink, File as FileIcon, MoreHorizontal, X } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { openBuy, showActivity } from "./apps.tsx";
import { control, interact } from "./api.ts";
import { EmojiImg } from "./extras.tsx";
import { Markdown } from "./markdown.tsx";
import { type Channel, channelOf, type Command, get, type Guild, guildOf, hex, type MenuItem, type Message, nameOf, toast, useStore } from "./store.ts";
import { Avatar, closeModal, Dialog, mediaUrl, openMenu, openModal } from "./ui.tsx";

type Any = Record<string, any>;

/** Sends an interaction and shows a form if the bot opens one. Gives a text if it failed. */
async function send(body: Any): Promise<string | null> {
  const s = get();
  try {
    const r = await interact({ user_id: s.me, channel_id: s.channelId, ...body });
    if (r.result === "failed") return r.text;
    if (r.result === "modal") openModal(<ModalForm key={r.id} id={r.id} modal={r.modal} bot={s.server?.users.find((u) => u.id === body.app_id)?.username} />);
    if (r.result === "launch") showActivity(r.activity.instance_id);
    return null;
  } catch (e) { return (e as Error).message; }
}

// ---- Choosing one or more things ----
interface Choice { value: string; label: string; icon?: ReactNode; note?: string }
/** Type numbers are the select menu numbers of Discord: 3 text, 5 people, 6 roles, 7 both, 8 channels. */
function choicesFor(type: number, part: Any, guild: Guild | undefined, channel: Channel | undefined): Choice[] {
  if (type === 3) return (part.options as Any[]).map((o) => ({ value: o.value, label: `${o.emoji && !o.emoji.id ? `${o.emoji.name} ` : ""}${o.label}`, ...(o.emoji?.id ? { icon: <EmojiImg e={o.emoji} /> } : {}), note: o.description }));
  const people = guild ? guild.members.map((m) => m.user) : [...(channel?.recipients ?? []), get().view!.me];
  const users = people.map((u) => ({ value: u.id, label: nameOf(u, guild), icon: <Avatar user={u} size={20} />, note: u.username }));
  const roles = (guild?.roles ?? []).map((r) => ({ value: r.id, label: r.name, icon: <i className="dot" style={{ background: r.color ? hex(r.color) : "#99aab5" }} />, note: "role" }));
  if (type === 5) return users;
  if (type === 6) return roles;
  if (type === 7) return [...users, ...roles];
  return (guild?.channels ?? []).filter((c) => !part.channel_types?.length || part.channel_types.includes(c.type)).map((c) => ({ value: c.id, label: `${c.type === 4 ? "" : "#"}${c.name}` }));
}
const defaults = (part: Any): string[] => (part.options ? part.options.filter((o: Any) => o.default).map((o: Any) => o.value) : (part.default_values ?? []).map((d: Any) => d.id));

export function Select({ part, value, onChange, onClose, label }: { part: Any; value: string[]; onChange: (v: string[]) => void; onClose?: (v: string[]) => void; label: string }) {
  const s = useStore(), [open, setOpen] = useState(false), [q, setQ] = useState(""), ref = useRef<HTMLDivElement>(null), now = useRef(value);
  now.current = value;
  const list = choicesFor(part.type, part, guildOf(s), channelOf(s)), max = part.max_values ?? 1, few = list.length <= 7;
  const shut = () => { setOpen(false); setQ(""); };
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { shut(); if (max > 1) onClose?.(now.current); } };
    addEventListener("mousedown", out); return () => removeEventListener("mousedown", out);
  }, [open]);
  const take = (v: string) => {
    if (max === 1) { const next = value.includes(v) && part.min_values === 0 ? [] : [v]; onChange(next); shut(); onClose?.(next); return; }
    onChange(value.includes(v) ? value.filter((x) => x !== v) : value.length < max ? [...value, v] : value);
  };
  const chosen = value.map((v) => list.find((c) => c.value === v)?.label ?? v).join(", ");
  return (
    <div className="select" ref={ref} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); shut(); if (max > 1) onClose?.(value); } }}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} disabled={part.disabled} onClick={() => { if (open && max > 1) onClose?.(value); setOpen(!open); }}>
        <span className={chosen ? "" : "dim"}>{chosen || part.placeholder || "Make a selection"}</span><ChevronDown size={18} />
      </button>
      {open && (
        <div className="options" role="listbox" aria-multiselectable={max > 1}>
          {!few && <input autoFocus placeholder="Search" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />}
          {list.filter((c) => `${c.label} ${c.note ?? ""}`.toLowerCase().includes(q.toLowerCase())).slice(0, 100).map((c) => (
            <button type="button" key={c.value} role="option" aria-selected={value.includes(c.value)} onClick={() => take(c.value)}>{c.icon}<span>{c.label}{c.note && <small>{c.note}</small>}</span>{value.includes(c.value) && <Check size={16} />}</button>
          ))}
          {!list.length && <p>Nothing to choose</p>}
        </div>
      )}
    </div>
  );
}

// ---- Components of a message ----
const STYLES = ["", "button", "button gray", "button green", "button red", "button gray", "button"];
const emojiOf = (e?: Any) => (e ? (e.id ? `:${e.name}:` : e.name) : "");

export function Components({ m }: { m: Message }) {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const press = async (part: Any, values?: string[]) => {
    if (part.style === 6 && part.sku_id) return openBuy(m.author.id, part.sku_id);
    setBusy(part.custom_id); setError(null);
    const why = await send({ type: 3, message_id: m.id, custom_id: part.custom_id, values, app_id: m.author.id });
    if (alive.current) { setBusy(null); setError(why); }
  };
  return <>
    <div className={m.flags & 32768 ? "parts new" : "parts"}>{m.components.map((c) => <Part key={c.id} c={c} press={press} busy={busy} />)}</div>
    {error && <p className="failed" role="alert">This interaction failed: {error}</p>}
  </>;
}
type Press = (part: Any, values?: string[]) => void;
function Part({ c, press, busy }: { c: Any; press: Press; busy: string | null }): ReactNode {
  const inside = (list: Any[]) => list.map((x) => <Part key={x.id} c={x} press={press} busy={busy} />);
  const [shown, setShown] = useState(!c.spoiler);
  switch (c.type) {
    case 1: return <div className="row">{inside(c.components)}</div>;
    case 2: {
      const text = <>{c.emoji && <EmojiImg e={c.emoji} />} {c.label}{c.style === 6 && " Buy"}</>;
      if (c.style === 5) return c.disabled ? <button className={STYLES[5]} disabled>{text} <ExternalLink size={14} /></button> : <a className={STYLES[5]} href={c.url} target="_blank" rel="noreferrer">{text} <ExternalLink size={14} /></a>;
      return <button className={STYLES[c.style]} disabled={c.disabled || !!c.custom_id && busy === c.custom_id} onClick={() => press(c)}>{c.custom_id && busy === c.custom_id ? "…" : text}</button>;
    }
    case 3: case 5: case 6: case 7: case 8: return <MessageSelect c={c} press={press} />;
    case 9: return <div className="section"><div>{inside(c.components)}</div>{inside([c.accessory])}</div>;
    case 10: return <div className="content"><Markdown text={c.content} /></div>;
    case 11: return <Picture item={c} className="thumb" />;
    case 12: return <div className={`gallery n${Math.min(c.items.length, 3)}`}>{c.items.map((x: Any, i: number) => <Picture key={i} item={x} />)}</div>;
    case 13: return <div className="file"><FileIcon size={32} /><p>{shown ? <a href={mediaUrl(c.file.url)} target="_blank" rel="noreferrer">{c.name ?? "file"}</a> : <button className="plain" onClick={() => setShown(true)}>Spoiler. Show the file</button>}<small>{c.size} bytes</small></p></div>;
    case 14: return <hr className={c.divider ? "" : "clear"} style={{ margin: c.spacing === 2 ? "16px 0" : "8px 0" }} />;
    case 17: return <div className={shown ? "container" : "container covered"} style={{ borderLeftColor: c.accent_color != null ? hex(c.accent_color) : undefined }} onClickCapture={(e) => { if (!shown) { e.preventDefault(); e.stopPropagation(); setShown(true); } }}>{inside(c.components)}</div>;
    case 24: return <div>{c.items.map((x: Any, i: number) => <details key={i} open={x.expanded}><summary>{x.label}{x.description && <small>{x.description}</small>}</summary>{inside(x.components)}</details>)}</div>;
    case 25: return <button className="icon" aria-label="More" onClick={(e) => openMenu(e, c.groups.flatMap((g: Any, i: number): MenuItem[] => [...(i ? ["-" as const] : []), ...g.components.map((x: Any) => ({ label: `${emojiOf(x.emoji)} ${x.label}`.trim(), hint: x.description, onClick: () => { if (x.disabled) return; if (x.url) open(x.url, "_blank", "noopener"); else press(x); } }))]))}><MoreHorizontal size={20} /></button>;
    default: return <p className="failed">fakecord cannot show component type {c.type} yet.</p>;
  }
}
function MessageSelect({ c, press }: { c: Any; press: Press }) {
  const first = defaults(c), [value, setValue] = useState(first);
  // A menu goes to its start again when the bot changes the message.
  useEffect(() => setValue(defaults(c)), [JSON.stringify(c)]);
  return <Select part={c} value={value} onChange={setValue} label={c.placeholder ?? "Select menu"} onClose={(v) => { if (v.length >= c.min_values && (v.length || c.min_values === 0) && v.join() !== first.join()) press(c, v); else if (v.length && v.length < c.min_values) toast(`Choose at least ${c.min_values}.`, true); }} />;
}
function Picture({ item, className = "" }: { item: Any; className?: string }) {
  const [shown, setShown] = useState(!item.spoiler), url = mediaUrl(item.media.url);
  const what = /^video\//.test(item.media.content_type ?? "") ? <video src={url} controls /> : <img src={url} alt={item.description ?? ""} />;
  return <span className={`${className} picture${shown ? "" : " hidden"}`} title={item.description ?? undefined} onClick={() => setShown(true)}>{what}</span>;
}

// ---- Forms ----
const readFiles = (list: FileList | null) => Promise.all([...(list ?? [])].map((f) => new Promise<{ filename: string; data: string }>((done, fail) => {
  const r = new FileReader(); r.onload = () => done({ filename: f.name, data: String(r.result).replace(/^data:;/, "data:application/octet-stream;") }); r.onerror = fail; r.readAsDataURL(f);
})));

function ModalForm({ id, modal, bot }: { id: string; modal: Any; bot?: string }) {
  const parts: Any[] = modal.components.flatMap((c: Any) => (c.type === 1 ? c.components : c.component ? [c.component] : []));
  const [values, setValues] = useState<Any>(() => Object.fromEntries(parts.map((p) => [p.custom_id, p.type === 4 ? p.value ?? "" : p.type === 23 ? p.default : p.type === 21 ? defaults(p)[0] ?? null : p.type === 28 ? p.default ?? null : defaults(p)])));
  const [files, setFiles] = useState<Any>({}), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    const mine = get().modal, why = await send({ type: 5, parent_id: id, values, files });
    if (why) { setBusy(false); setError(why); } else if (get().modal === mine) closeModal();
  };
  const field = (p: Any, label: string, hint?: string): ReactNode => {
    const v = values[p.custom_id], put = (x: unknown) => setValues({ ...values, [p.custom_id]: x });
    const common = { "aria-label": label, required: p.required, placeholder: p.placeholder, minLength: p.min_length, maxLength: p.max_length ?? 4000, value: v ?? "" };
    if (p.type === 23) return <label key={p.id} className="check"><input type="checkbox" checked={v} onChange={(e) => put(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>;
    return (
      <div key={p.id} className="field" role="group" aria-label={label}><b>{label}{p.required && <em> *</em>}</b>{hint && <small>{hint}</small>}
        {p.type === 4 ? (p.style === 2 ? <textarea rows={4} {...common} onChange={(e) => put(e.target.value)} /> : <input {...common} onChange={(e) => put(e.target.value)} />)
          : p.type === 19 ? <input type="file" aria-label={label} multiple={p.max_values > 1} required={p.required} accept={p.file_types?.join(",")} onChange={async (e) => { const list = await readFiles(e.target.files); setFiles((f: Any) => ({ ...f, [p.custom_id]: list })); }} />
          : p.type === 21 ? p.options.map((o: Any) => <label key={o.value} className="check tick"><input type="radio" name={p.custom_id} required={p.required} checked={v === o.value} onChange={() => put(o.value)} /><span>{o.label}{o.description && <small>{o.description}</small>}</span></label>)
          : p.type === 22 ? p.options.map((o: Any) => <label key={o.value} className="check tick"><input type="checkbox" checked={v.includes(o.value)} onChange={(e) => put(e.target.checked ? [...v, o.value] : v.filter((x: string) => x !== o.value))} /><span>{o.label}{o.description && <small>{o.description}</small>}</span></label>)
          : p.type === 28 ? <input type="color" aria-label={label} value={hex(v ?? 0)} onChange={(e) => put(parseInt(e.target.value.slice(1), 16))} />
          : <Select part={p} value={v} onChange={put} label={label} />}
      </div>
    );
  };
  return (
    <Dialog label={modal.title}>
      <form onSubmit={submit}>
        <header><h2>{modal.title}</h2><button type="button" className="icon" aria-label="Close" onClick={closeModal}><X size={22} /></button></header>
        <div className="fields">
          {modal.components.map((c: Any) => (c.type === 10 ? <div key={c.id} className="content"><Markdown text={c.content} /></div> : c.type === 18 ? field(c.component, c.label, c.description) : c.components.map((p: Any) => field(p, p.label))))}
          {error && <p className="failed" role="alert">{error}</p>}
          <small className="dim">This form goes to {bot ?? "the bot"}. Do not write passwords in it.</small>
        </div>
        <footer><button type="button" className="plain" onClick={closeModal}>Cancel</button><button className="button" disabled={busy}>{busy ? "…" : "Submit"}</button></footer>
      </form>
    </Dialog>
  );
}

// ---- Slash commands ----
/** One entry for each command that a person can type. Sub-commands are entries of their own. */
export interface Slash { command: Command; path: Any[]; name: string; description: string; options: Any[] }
export function slashes(commands: Command[]): Slash[] {
  const open = (command: Command, node: Any, path: Any[]): Slash[] => {
    const subs = (node.options ?? []).filter((o: Any) => o.type <= 2);
    return subs.length ? subs.flatMap((o: Any) => open(command, o, [...path, o])) : [{ command, path, name: [command.name, ...path.map((p) => p.name)].join(" "), description: node.description, options: node.options ?? [] }];
  };
  return commands.filter((c) => c.type === 1).flatMap((c) => open(c, c, []));
}

/** The options as Discord sends them. `typing` is the field that needs suggestions; it goes along even when it is empty. */
export function packOptions(slash: Slash, values: Any, typing?: string): Any[] {
  const filled = slash.options.filter((o) => o.name === typing || values[o.name] !== undefined && values[o.name] !== "");
  const options = filled.map((o) => (o.name === typing ? { name: o.name, value: values[o.name] ?? "", focused: true } : { name: o.name, value: typing ? values[o.name] : cast(o, values[o.name]) }));
  return slash.path.reduceRight<Any[]>((inside, p) => [{ name: p.name, options: inside }], options);
}

export function CommandBar({ slash, close }: { slash: Slash; close: () => void }) {
  const [values, setValues] = useState<Any>({}), [files, setFiles] = useState<Any>({}), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const { command } = slash, box = useRef<HTMLFormElement>(null);
  useEffect(() => { (box.current?.querySelector<HTMLElement>("input, select, .select button") ?? box.current?.querySelector<HTMLElement>("button.button"))?.focus(); }, [slash]);
  const pack = (typing?: string) => packOptions(slash, values, typing);
  const base = { app_id: command.application_id, command_id: command.id };
  const run = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    const why = await send({ ...base, type: 2, options: pack(), files });
    setBusy(false);
    if (why) setError(why); else close();
  };
  return (
    <form className="command" ref={box} onSubmit={run} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      <p><Avatar user={command.bot} size={20} /> <b>/{slash.name}</b> <small>{slash.description}</small><span className="space" /><button type="button" className="icon" aria-label="Cancel the command" onClick={close}><X size={18} /></button></p>
      {slash.options.map((o) => {
        const v = values[o.name], put = (x: unknown) => setValues({ ...values, [o.name]: x }), label = `${o.name}: ${o.description}`;
        return (
          <div key={o.name} className="option"><span title={o.description}>{o.name}{o.required && <em>*</em>}</span>
            {o.type === 5 || o.choices?.length ? <select aria-label={label} required={o.required} value={v === undefined ? "" : String(v)} onChange={(e) => put(e.target.value || undefined)}><option value="">Choose…</option>{(o.choices ?? [{ name: "True", value: "true" }, { name: "False", value: "false" }]).map((c: Any) => <option key={c.value} value={String(c.value)}>{c.name}</option>)}</select>
              : o.type >= 6 && o.type <= 9 ? <Select label={label} part={{ type: { 6: 5, 7: 8, 8: 6, 9: 7 }[o.type as 6], channel_types: o.channel_types, min_values: 0, placeholder: o.description }} value={v ? [v] : []} onChange={(x) => put(x[0])} />
              : o.type === 11 ? <input type="file" aria-label={label} required={o.required} onChange={async (e) => { const [f] = await readFiles(e.target.files); setFiles((old: Any) => ({ ...old, [o.name]: f })); }} />
              : o.autocomplete ? <Suggest o={o} label={label} value={v ?? ""} put={put} ask={() => interact({ user_id: get().me, channel_id: get().channelId, ...base, type: 4, options: pack(o.name) })} />
              : <input aria-label={label} placeholder={o.description} required={o.required} value={v ?? ""} onChange={(e) => put(e.target.value)} {...(o.type === 3 ? { minLength: o.min_length, maxLength: o.max_length } : { type: "number", step: o.type === 4 ? 1 : "any", min: o.min_value, max: o.max_value })} />}
          </div>
        );
      })}
      {error && <p className="failed" role="alert">{error}</p>}
      <button className="button" disabled={busy}>{busy ? "The bot works…" : "Run command"}</button>
    </form>
  );
}
const cast = (o: Any, v: any) => (o.type === 5 ? v === "true" : o.type === 4 || o.type === 10 ? Number(v) : v);

/** A text field that asks the bot for suggestions while the person types. */
function Suggest({ o, label, value, put, ask }: { o: Any; label: string; value: any; put: (v: unknown) => void; ask: () => Promise<Any> }) {
  const [list, setList] = useState<Any[] | null>(null), [open, setOpen] = useState(false), [name, setName] = useState<string | null>(null), [pick, setPick] = useState(0), [note, setNote] = useState("");
  const latest = useRef(ask), turn = useRef(0);
  latest.current = ask;
  useEffect(() => {
    if (!open) return;
    const mine = ++turn.current, t = setTimeout(async () => {
      try {
        const r = await latest.current();
        if (mine !== turn.current) return;
        setList(r.choices ?? []); setPick(0); setNote(r.result === "failed" ? r.text : "No suggestions");
      } catch (e) { setNote((e as Error).message); setList([]); }
    }, 200);
    return () => clearTimeout(t);
  }, [value, open]);
  const take = (c: Any) => { put(c.value); setName(c.name); setOpen(false); };
  return (
    <span className="suggest">
      <input aria-label={label} role="combobox" aria-expanded={open} autoComplete="off" placeholder={o.description} required={o.required} value={name ?? value} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setName(null); put(e.target.value); setOpen(true); }} onKeyDown={(e) => {
          if (!open || !list?.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setPick((pick + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length); }
          if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); take(list[pick]!); }
        }} />
      {open && <ul className="hints" role="listbox">{list === null ? <li>…</li> : list.length ? list.map((c, i) => <li key={i} role="option" aria-selected={i === pick} onMouseEnter={() => setPick(i)} onMouseDown={(e) => { e.preventDefault(); take(c); }}>{c.name}</li>) : <li>{note}</li>}</ul>}
    </span>
  );
}

/** The "Apps" part of a right-click menu. Type 2 is for people, type 3 is for messages. */
export function appItems(type: 2 | 3, target: string): MenuItem[] {
  const list = get().commands.filter((c) => c.type === type);
  return list.length ? [{ label: "Apps", children: list.map((c) => ({ label: c.name, hint: c.bot.username, onClick: async () => { const why = await send({ type: 2, app_id: c.application_id, command_id: c.id, target_id: target }); if (why) toast(why, true); } })) }, "-"] : [];
}
export const dismiss = (m: Message) => control("dismiss", { user_id: get().me, channel_id: m.channel_id, message_id: m.id });
