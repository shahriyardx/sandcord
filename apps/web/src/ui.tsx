import { Check, ChevronRight, X } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { get, type Guild, hex, type MenuItem, set, type User, useStore } from "./store.ts";

/** Pictures come from our own server, so the address has no host. */
export const avatarUrl = (u: User) => (u.avatar ? `/cdn/avatars/${u.id}/${u.avatar}.png` : `/cdn/embed/avatars/${(BigInt(u.id) >> 22n) % 6n}.png`);
export const mediaUrl = (url: string) => { const i = url.indexOf("/cdn/"); return i > 0 && /^https?:\/\/[^/]+(\/[^/]+)?$/.test(url.slice(0, i)) ? url.slice(i) : url; };

export function Avatar({ user, size = 32, status }: { user: User; size?: number; status?: string }) {
  return (
    <span className={status ? "avatar has" : "avatar"} style={{ width: size, height: size, "--size": `${size}px`, "--dot": `${size > 60 ? 18 : size > 36 ? 12 : 10}px` } as React.CSSProperties}>
      <img src={avatarUrl(user)} alt="" width={size} height={size} />
      {status && <i className={`status ${status}`} title={status} />}
    </span>
  );
}
export function GuildIcon({ guild, size = 48 }: { guild: Pick<Guild, "id" | "name" | "icon">; size?: number }) {
  return guild.icon ? <img src={`/cdn/icons/${guild.id}/${guild.icon}.png`} alt="" width={size} height={size} /> : <span>{guild.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 3)}</span>;
}
export const Tag = ({ user }: { user: User }) => (user.bot ? <span className="tag">APP</span> : null);

// ---- Right-click menus ----
export function openMenu(e: { preventDefault(): void; stopPropagation(): void; clientX: number; clientY: number }, items: MenuItem[]): void {
  e.preventDefault(); e.stopPropagation();
  if (items.length) set({ menu: { x: e.clientX, y: e.clientY, items: items.filter((x, i, a) => x !== "-" || (i > 0 && i < a.length - 1 && a[i - 1] !== "-")) } });
}
function MenuList({ items, x, y, nested = false }: { items: MenuItem[]; x: number; y: number; nested?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [open, setOpen] = useState<{ i: number; x: number; y: number } | null>(null), [at, setAt] = useState({ x, y });
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setAt({ x: x + r.width > innerWidth ? Math.max(8, nested ? x - r.width * 2 + 8 : innerWidth - r.width - 8) : x, y: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
    if (!nested) ref.current!.querySelector("button")?.focus();
  }, [x, y, nested]);
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault(); e.stopPropagation();
    const all = [...ref.current!.querySelectorAll<HTMLElement>(":scope > button")], i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  };
  return (
    <>
      <div ref={ref} className="menu" role="menu" style={{ left: at.x, top: at.y }} onKeyDown={move}>
        {items.map((it, i) => it === "-" ? <hr key={i} /> : (
          <button key={i} role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={it.checked} className={it.danger ? "danger" : ""}
            onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setOpen(it.children ? { i, x: r.right + 4, y: r.top - 6 } : null); }}
            onClick={(e) => {
              if (it.children) { const r = e.currentTarget.getBoundingClientRect(); setOpen({ i, x: r.right + 4, y: r.top - 6 }); return; }
              set({ menu: null });
              void Promise.resolve(it.onClick?.()).catch(() => {});
            }}>
            {it.color !== undefined && <i className="dot" style={{ background: it.color ? hex(it.color) : "#99aab5" }} />}
            <span>{it.label}</span>
            {it.hint && <small>{it.hint}</small>}
            {it.children && <ChevronRight size={16} />}
            {it.icon}
            {it.checked !== undefined && <i className={it.checked ? "box on" : "box"}>{it.checked && <Check size={12} strokeWidth={4} />}</i>}
          </button>
        ))}
      </div>
      {open && (items[open.i] as { children?: MenuItem[] })?.children && <MenuList items={(items[open.i] as { children: MenuItem[] }).children} x={open.x} y={open.y} nested />}
    </>
  );
}

// ---- Windows ----
export const openModal = (modal: ReactNode) => set({ modal, menu: null });
export const closeModal = () => set(get().question ? { question: null } : { modal: null });
export function Dialog({ children, className = "", label, by }: { children: ReactNode; className?: string; label: string; /** Open next to this part of the page. */ by?: DOMRect }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); ref.current!.querySelector<HTMLElement>(".fields :is(input, textarea, select, button:not(.pickcard))")?.focus(); }, []);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (!by) return;
    // Like a note next to the person: on the right, or on the left when there is no room.
    const put = () => { const { offsetWidth: width, offsetHeight: height } = el, right = by.right + 12 + width < innerWidth; Object.assign(el.style, { margin: "0", left: `${Math.max(8, right ? by.right + 12 : by.left - width - 12)}px`, top: `${Math.max(8, Math.min(by.top, innerHeight - height - 8))}px` }); };
    const watch = new ResizeObserver(put);
    watch.observe(el);
    return () => watch.disconnect();
  }, [by]);
  return (
    <dialog ref={ref} className={className} aria-label={label} onClose={closeModal} onMouseDown={(e) => { if (e.target === ref.current && !className.includes("full")) closeModal(); }}>
      {children}
    </dialog>
  );
}

export interface Field { name: string; label: string; type?: "text" | "number" | "textarea" | "select" | "checkbox" | "color" | "datetime-local" | "file" | "multi" | "cards"; value?: any; options?: [string, string][]; /** For cards: a picture and one line of help for each option. */ about?: Record<string, [ReactNode, string]>; required?: boolean; placeholder?: string; max?: number; min?: number; hint?: string; /** For files */ accept?: string }
/** Asks some questions in a small window. `done` gets the answers. The window stays open if `done` fails. */
export function ask(title: string, fields: Field[], button: string, done: (values: Record<string, any>) => unknown, danger = false, text?: ReactNode): void {
  set({ question: <Ask key={Math.random()} {...{ title, fields, button, done, danger, text }} />, menu: null });
}
function Ask({ title, fields, button, done, danger, text }: { title: string; fields: Field[]; button: string; done: (v: Record<string, any>) => unknown; danger: boolean; text?: ReactNode }) {
  const [v, setV] = useState<Record<string, any>>(() => Object.fromEntries(fields.map((f) => [f.name, f.value ?? (f.type === "checkbox" ? false : "")]))), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    const mine = get().question;
    try { await done(v); if (get().question === mine) closeModal(); } catch { setBusy(false); }
  };
  return (
    <Dialog label={title}>
      <form onSubmit={submit}>
        <header><h2>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={closeModal}><X size={22} /></button></header>
        <div className="fields">
          {text && <p>{text}</p>}
          {fields.map((f, i) => <Input key={f.name} field={f} value={v[f.name]} onChange={(x) => setV({ ...v, [f.name]: x })} autoFocus={i === 0} />)}
        </div>
        <footer><button type="button" className="plain" onClick={closeModal}>Cancel</button><button className={danger ? "button red" : "button"} disabled={busy}>{button}</button></footer>
      </form>
    </Dialog>
  );
}
export function Input({ field: f, value, onChange, autoFocus }: { field: Field; value: any; onChange: (v: any) => void; autoFocus?: boolean }) {
  const common = { required: f.required, autoFocus, placeholder: f.placeholder };
  if (f.type === "checkbox") return <label className="check"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /><span>{f.label}{f.hint && <small>{f.hint}</small>}</span></label>;
  if (f.type === "cards") return <div className="field" role="radiogroup" aria-label={f.label}><b>{f.label}</b>{f.options!.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "pickcard on" : "pickcard"} onClick={() => onChange(v)}>{f.about?.[v]?.[0]}<span>{l}<small>{f.about?.[v]?.[1]}</small></span><i /></button>)}</div>;
  return (
    <label className="field"><b>{f.label}{f.required && <em> *</em>}</b>
      {f.type === "textarea" ? <textarea {...common} rows={4} maxLength={f.max} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
        : f.type === "select" ? <select {...common} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        : f.type === "multi" ? <select multiple size={Math.min(6, Math.max(2, f.options!.length))} value={value || []} onChange={(e) => onChange([...e.target.selectedOptions].map((o) => o.value))}>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        : f.type === "file" ? <input type="file" accept={f.accept ?? "image/png,image/jpeg,image/gif,image/webp"} onChange={(e) => { const file = e.target.files?.[0]; if (!file) return; const r = new FileReader(); r.onload = () => onChange(r.result); r.readAsDataURL(file); }} />
        : <input {...common} type={f.type ?? "text"} min={f.min} max={f.type === "number" ? f.max : undefined} maxLength={f.type === "number" ? undefined : f.max} value={value ?? ""} onChange={(e) => onChange(f.type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)} />}
      {f.hint && <small>{f.hint}</small>}
    </label>
  );
}
export const confirm = (title: string, text: ReactNode, button: string, done: () => unknown) => ask(title, [], button, done, true, text);

/** Shows the "title" of a button in our own style, as Discord does. The browser's own note is slow and looks foreign. */
function Tooltip() {
  const [tip, setTip] = useState<{ text: string; r: DOMRect; side: boolean } | null>(null), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const show = (e: Event) => {
      const el = (e.target as Element).closest?.<HTMLElement>("[title], [data-tip]");
      if (!el || e.type === "focusin" && !el.matches(":focus-visible") || el.matches("i, input")) return setTip(null);
      const text = el.title || el.dataset.tip!;
      if (el.title) { el.dataset.tip = text; el.removeAttribute("title"); if (!el.textContent && !el.ariaLabel) el.ariaLabel = text; }
      setTip({ text, r: el.getBoundingClientRect(), side: !!el.closest(".rail") });
    };
    const hide = () => setTip(null);
    for (const t of ["mouseover", "focusin"]) addEventListener(t, show);
    for (const t of ["mousedown", "keydown", "scroll", "blur"]) addEventListener(t, hide, true);
    return () => { for (const t of ["mouseover", "focusin"]) removeEventListener(t, show); for (const t of ["mousedown", "keydown", "scroll", "blur"]) removeEventListener(t, hide, true); };
  }, []);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.hidePopover();
    if (!tip) return;
    el.showPopover();
    const { width: w, height: h } = el.getBoundingClientRect(), { r } = tip, above = r.top - h - 8 > 0;
    el.style.left = `${tip.side ? r.right + 10 : Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    el.style.top = `${tip.side ? r.top + r.height / 2 - h / 2 : above ? r.top - h - 8 : r.bottom + 8}px`;
  }, [tip]);
  return <div className="tip" ref={ref} popover="manual" role="tooltip">{tip?.text}</div>;
}

/** Menus, windows and short notes. They are above all pages. */
export function Overlays() {
  const { menu, modal, question, toasts, connected, server } = useStore(), notes = useRef<HTMLDivElement>(null), busy = toasts.length > 0 || (!connected && !!server);
  // An open window covers all else. A popover that opens later is above it.
  useEffect(() => { notes.current?.hidePopover(); if (busy) notes.current?.showPopover(); }, [toasts, busy, modal, question]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (e.type === "keydown" ? (e as KeyboardEvent).key === "Escape" && (e.preventDefault(), true) : !(e.target as Element).closest?.(".menu")) set({ menu: null }); };
    for (const t of ["mousedown", "keydown", "wheel"]) addEventListener(t, close, true);
    addEventListener("resize", close);
    return () => { for (const t of ["mousedown", "keydown", "wheel"]) removeEventListener(t, close, true); removeEventListener("resize", close); };
  }, [menu]);
  return (
    <>
      {modal}
      {question}
      {/* A window blocks all that is outside it, so the menu goes into the top window. */}
      {menu && createPortal(<MenuList key={`${menu.x},${menu.y}`} {...menu} />, [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body)}
      <Tooltip />
      <div className="toasts" role="status" ref={notes} popover="manual">
        {!connected && server && <p className="bad">The server does not answer. I try again each second.</p>}
        {toasts.map((t) => <p key={t.id} className={t.bad ? "bad" : ""}>{t.text}</p>)}
      </div>
    </>
  );
}
