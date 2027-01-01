import { Check, X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { toast as note } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogOverlay, DialogPortal, DialogTitle, Dialog as Root } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Toaster } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Choice, ColorPick, Combo, DateTime, FilePick, options, Toggle } from "./controls.tsx";
import { type Guild, get, hex, type MenuItem, set, toast, type User, useStore } from "./store.ts";

/** Pictures come from our own server, so the address has no host. */
export const avatarUrl = (u: User) =>
  u.face ??
  (u.avatar
    ? `/cdn/avatars/${u.id}/${u.avatar}.png`
    : `/cdn/embed/avatars/${(BigInt(u.id) >> 22n) % 6n}.png`);
export const mediaUrl = (url: string) => {
  const i = url.indexOf("/cdn/");
  return i > 0 && /^https?:\/\/[^/]+(\/[^/]+)?$/.test(url.slice(0, i)) ? url.slice(i) : url;
};

export function Avatar({
  user,
  size = 32,
  status,
}: {
  user: User;
  size?: number;
  status?: string;
}) {
  return (
    <span
      className={status ? "avatar has" : "avatar"}
      style={
        {
          width: size,
          height: size,
          "--size": `${size}px`,
          "--dot": `${size > 60 ? 18 : size > 36 ? 12 : 10}px`,
        } as React.CSSProperties
      }
    >
      <img src={avatarUrl(user)} alt="" width={size} height={size} />
      {status && <i className={`status ${status}`} title={status} />}
    </span>
  );
}
export function GuildIcon({
  guild,
  size = 48,
}: {
  guild: Pick<Guild, "id" | "name" | "icon">;
  size?: number;
}) {
  return guild.icon ? (
    <img src={`/cdn/icons/${guild.id}/${guild.icon}.png`} alt="" width={size} height={size} />
  ) : (
    <span>
      {guild.name
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 3)}
    </span>
  );
}
export const Tag = ({ user }: { user: User }) =>
  user.bot ? (
    <span className="tag">APP</span>
  ) : user.primary_guild ? (
    <span className="server-tag" title="Server tag">
      <img
        src={`/cdn/guild-tag-badges/${user.primary_guild.identity_guild_id}/${user.primary_guild.badge}.png`}
        alt=""
        width={14}
        height={14}
      />
      {user.primary_guild.tag}
    </span>
  ) : null;

// ---- Right-click menus ----
export function openMenu(
  e: { preventDefault(): void; stopPropagation(): void; clientX: number; clientY: number },
  items: MenuItem[],
): void {
  e.preventDefault();
  e.stopPropagation();
  if (items.length) {
    set({
      menu: {
        x: e.clientX,
        y: e.clientY,
        items: items.filter(
          (x, i, a) => x !== "-" || (i > 0 && i < a.length - 1 && a[i - 1] !== "-"),
        ),
      },
    });
  }
}
const row = "gap-2.5 px-2 py-1.5 min-h-9 font-medium cursor-pointer";
const Rows = ({ items }: { items: MenuItem[] }) => (
  <>
    {items.map((it, i) => {
      if (it === "-") {
        return <DropdownMenuSeparator key={i} />;
      }
      if (it.quick) {
        return (
          <div key={i} className="flex gap-1 p-1 pb-1.5">
            {it.quick.map((q) => (
              <DropdownMenuItem
                key={q.label}
                aria-label={`React with ${q.label}`}
                onSelect={() => void Promise.resolve(q.onClick()).catch(() => {})}
                className="grid h-10 flex-1 cursor-pointer place-items-center rounded-lg bg-secondary text-xl focus:bg-accent"
              >
                {q.label}
              </DropdownMenuItem>
            ))}
          </div>
        );
      }
      const text = (
        <>
          {it.icon && (
            <span className="grid w-5 shrink-0 place-items-center text-[color:var(--soft)] in-data-[variant=destructive]:text-destructive">
              {it.icon}
            </span>
          )}
          {it.color !== undefined && (
            <i className="dot" style={{ background: it.color ? hex(it.color) : "#99aab5" }} />
          )}
          <span className="flex-1">
            {it.label}
            {it.about && (
              <small className="block text-xs font-normal text-muted-foreground">{it.about}</small>
            )}
          </span>
          {it.hint && <small className="text-muted-foreground">{it.hint}</small>}
        </>
      );
      if (it.children) {
        return (
          <DropdownMenuSub key={i}>
            <DropdownMenuSubTrigger
              onClick={
                it.onClick &&
                (() => {
                  set({ menu: null });
                  void Promise.resolve(it.onClick!()).catch(() => {});
                })
              }
              className={cn(row, it.danger && "text-destructive")}
            >
              {text}
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent className="max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-y-auto p-1.5">
                <Rows items={it.children} />
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
        );
      }
      const run = () => void Promise.resolve(it.onClick?.()).catch(() => {});
      if (it.checked !== undefined) {
        return (
          <DropdownMenuCheckboxItem
            key={i}
            checked={it.checked}
            onSelect={run}
            className={cn(row, "pr-2 [&>[data-slot$=indicator]]:hidden")}
          >
            {text}
            <i
              className={cn(
                "ml-3 grid size-5 shrink-0 place-items-center rounded-[5px] border border-white/30",
                it.checked && "border-primary bg-primary text-white",
              )}
            >
              {it.checked && <Check className="size-3.5 text-current" strokeWidth={3} />}
            </i>
          </DropdownMenuCheckboxItem>
        );
      }
      return (
        <DropdownMenuItem
          key={i}
          disabled={it.off}
          variant={it.danger ? "destructive" : "default"}
          onSelect={run}
          className={row}
        >
          {text}
        </DropdownMenuItem>
      );
    })}
  </>
);
/** The menu opens at a point, so its "button" is an invisible dot at that point. */
const Menu = ({ x, y, items }: { x: number; y: number; items: MenuItem[] }) => (
  <DropdownMenu
    open
    modal={false}
    onOpenChange={(open) => {
      if (!open) {
        set({ menu: null });
      }
    }}
  >
    <DropdownMenuTrigger asChild>
      <i className="pointer-events-none fixed size-0" style={{ left: x, top: y }} />
    </DropdownMenuTrigger>
    <DropdownMenuContent
      sideOffset={0}
      collisionPadding={8}
      className="w-auto min-w-52 p-1.5"
      onCloseAutoFocus={(e) => e.preventDefault()}
    >
      <Rows items={items} />
    </DropdownMenuContent>
  </DropdownMenu>
);

// ---- Windows ----
export const openModal = (modal: ReactNode) => set({ modal, menu: null });
export const closeModal = () => set(get().question ? { question: null } : { modal: null });
/** A window. Its parts are <header>, .fields and <footer>. */
export function Dialog({
  children,
  className = "",
  label,
  by,
  place,
}: {
  children: ReactNode;
  className?: string;
  label: string /** Open next to this part of the page. */;
  by?: DOMRect;
  place?: "above" | "below";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const full = className.includes("full");
  useLayoutEffect(() => {
    const el = ref.current;
    if (!by || !el) {
      return;
    }
    // Like a note next to the person: on the right, or on the left when there is no room.
    const put = () => {
      const { offsetWidth: width, offsetHeight: height } = el;
      if (place) {
        return void Object.assign(el.style, {
          left: `${Math.max(8, place === "above" ? by.left : Math.min(by.right, innerWidth - 8) - width)}px`,
          top: `${place === "above" ? Math.max(8, by.top - height - 8) : by.bottom + 8}px`,
        });
      }
      const right = by.right + 12 + width < innerWidth;
      Object.assign(el.style, {
        left: `${Math.max(8, right ? by.right + 12 : by.left - width - 12)}px`,
        top: `${Math.max(8, Math.min(by.top, innerHeight - height - 8))}px`,
      });
    };
    const watch = new ResizeObserver(put);
    put();
    watch.observe(el);
    return () => watch.disconnect();
  }, [by, place]);
  return (
    <Root
      open
      onOpenChange={(open) => {
        if (!open) {
          closeModal();
        }
      }}
    >
      <DialogPortal>
        <DialogOverlay className={by && "bg-transparent"} />
        <DialogPrimitive.Content
          ref={ref}
          data-slot="dialog-content"
          aria-describedby={undefined}
          className={cn(
            "dialog fixed z-50 outline-none ",
            !full && "duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95",
            !by && !full && "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
            className,
          )}
          onInteractOutside={(e) => {
            if (full || (e.target as Element).closest?.("[data-sonner-toaster]")) {
              e.preventDefault();
            }
          }}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (
              ref.current!.querySelector<HTMLElement>(
                ".fields :is(input:not(.hidden), textarea, [role=combobox], button:not(.pickcard))",
              ) ?? ref.current!
            ).focus({ preventScroll: true });
          }}
        >
          <DialogTitle className="sr-only">{label}</DialogTitle>
          {children}
        </DialogPrimitive.Content>
      </DialogPortal>
    </Root>
  );
}

export interface Field {
  name: string;
  label: string;
  type?:
    | "text"
    | "number"
    | "textarea"
    | "select"
    | "checkbox"
    | "color"
    | "datetime-local"
    | "file"
    | "multi"
    | "cards"
    | "secret";
  value?: any;
  options?: [string, string][] /** For cards: a picture and one line of help for each option. */;
  about?: Record<
    string,
    [ReactNode, string]
  > /** For "select" and "multi": a small picture for each option. */;
  icon?: (value: string) => ReactNode;
  required?: boolean;
  placeholder?: string;
  max?: number;
  min?: number;
  hint?: string /** For files */;
  accept?: string;
}
/** Asks some questions in a small window. `done` gets the answers. The window stays open if `done` fails. */
export function ask(
  title: string,
  fields: Field[],
  button: string,
  done: (values: Record<string, any>) => unknown,
  danger = false,
  text?: ReactNode,
): void {
  set({
    question: <Ask key={Math.random()} {...{ title, fields, button, done, danger, text }} />,
    menu: null,
  });
}
function Ask({
  title,
  fields,
  button,
  done,
  danger,
  text,
}: {
  title: string;
  fields: Field[];
  button: string;
  done: (v: Record<string, any>) => unknown;
  danger: boolean;
  text?: ReactNode;
}) {
  const [v, setV] = useState<Record<string, any>>(() =>
    Object.fromEntries(
      fields.map((f) => [f.name, f.value ?? (f.type === "checkbox" ? false : "")]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // The browser checks text fields itself. It does not know our own lists.
    const empty = fields.find(
      (f) =>
        f.required &&
        ["select", "multi", "datetime-local", "file"].includes(f.type ?? "") &&
        !v[f.name]?.length,
    );
    if (empty) {
      return toast(`Fill in “${empty.label}”.`, true);
    }
    setBusy(true);
    const mine = get().question;
    try {
      await done(v);
      if (get().question === mine) {
        closeModal();
      }
    } catch {
      setBusy(false);
    }
  };
  return (
    <Dialog label={title}>
      <form onSubmit={submit}>
        <header>
          <h2>{title}</h2>
          <CloseButton />
        </header>
        <div className="fields">
          {text && <p>{text}</p>}
          {fields.map((f, i) => (
            <FieldRow
              key={f.name}
              field={f}
              value={v[f.name]}
              onChange={(x) => setV({ ...v, [f.name]: x })}
              autoFocus={i === 0}
            />
          ))}
        </div>
        <footer>
          <Button type="button" variant="secondary" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant={danger ? "destructive" : "default"} disabled={busy}>
            {button}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
export const CloseButton = () => (
  <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={closeModal}>
    <X className="size-5" />
  </Button>
);
/** One field of a form, with its name and help text. */
export function FieldRow({
  field: f,
  value,
  onChange,
  autoFocus,
}: {
  field: Field;
  value: any;
  onChange: (v: any) => void;
  autoFocus?: boolean;
}) {
  const common = {
    required: f.required,
    autoFocus,
    placeholder: f.placeholder,
    "aria-label": f.label,
  };
  if (f.type === "checkbox") {
    return (
      <Toggle on={!!value} onChange={onChange} hint={f.hint}>
        {f.label}
      </Toggle>
    );
  }
  if (f.type === "cards") {
    return (
      <div className="field" role="radiogroup" aria-label={f.label}>
        <b>{f.label}</b>
        {f.options!.map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            className={value === v ? "pickcard on" : "pickcard"}
            onClick={() => onChange(v)}
          >
            <i />
            <span>
              {f.about?.[v]?.[0]} {l}
              <small>{f.about?.[v]?.[1]}</small>
            </span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="field">
      <b>
        {f.label}
        {f.required && <em> *</em>}
      </b>
      {f.type === "textarea" ? (
        <Textarea
          {...common}
          rows={4}
          maxLength={f.max}
          className="max-h-60 min-h-20"
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : f.type === "select" ? (
        <Choice
          list={options(f.options!, f.icon)}
          value={value ?? ""}
          onChange={onChange}
          label={f.label}
          placeholder={f.placeholder}
        />
      ) : f.type === "multi" ? (
        <Combo
          list={options(f.options!, f.icon)}
          max={Infinity}
          value={value || []}
          onChange={onChange}
          label={f.label}
          placeholder={f.placeholder ?? "Choose one or more…"}
        />
      ) : f.type === "file" ? (
        <FilePick value={value ?? ""} onChange={onChange} label={f.label} accept={f.accept} />
      ) : f.type === "color" ? (
        <ColorPick value={value} onChange={onChange} label={f.label} />
      ) : f.type === "datetime-local" ? (
        <DateTime value={value ?? ""} onChange={onChange} label={f.label} />
      ) : f.type === "secret" ? (
        /* Not a password field: the browser would offer to save it. */ <Input
          {...common}
          autoComplete="off"
          spellCheck={false}
          className="[-webkit-text-security:disc]"
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={f.type ?? "text"}
          min={f.min}
          max={f.type === "number" ? f.max : undefined}
          maxLength={f.type === "number" ? undefined : f.max}
          value={value ?? ""}
          onChange={(e) =>
            onChange(
              f.type === "number"
                ? e.target.value === ""
                  ? ""
                  : Number(e.target.value)
                : e.target.value,
            )
          }
        />
      )}
      {f.hint && <small>{f.hint}</small>}
    </div>
  );
}
export const confirm = (title: string, text: ReactNode, button: string, done: () => unknown) =>
  ask(title, [], button, done, true, text);

/** Shows the "title" of every button in our own style, so no button needs its own tooltip code. */
function Hints() {
  const [tip, setTip] = useState<{ text: string; r: DOMRect; side: boolean } | null>(null);
  useEffect(() => {
    const show = (e: Event) => {
      const el = (e.target as Element).closest?.<HTMLElement>("[title], [data-tip]");
      if (!el || (e.type === "focusin" && !el.matches(":focus-visible")) || el.matches("input")) {
        return setTip(null);
      }
      const text = el.title || el.dataset.tip!;
      if (el.title) {
        el.dataset.tip = text;
        el.removeAttribute("title");
        if (!el.textContent && !el.ariaLabel) {
          el.ariaLabel = text;
        }
      }
      setTip({ text, r: el.getBoundingClientRect(), side: !!el.closest(".rail") });
    };
    const hide = () => setTip(null);
    for (const t of ["mouseover", "focusin"]) {
      addEventListener(t, show);
    }
    for (const t of ["mousedown", "keydown", "scroll", "blur"]) {
      addEventListener(t, hide, true);
    }
    return () => {
      for (const t of ["mouseover", "focusin"]) {
        removeEventListener(t, show);
      }
      for (const t of ["mousedown", "keydown", "scroll", "blur"]) {
        removeEventListener(t, hide, true);
      }
    };
  }, []);
  return (
    tip && (
      <Tooltip key={`${tip.r.x},${tip.r.y}`} open>
        <TooltipTrigger asChild>
          <i
            className="pointer-events-none fixed"
            style={{ left: tip.r.x, top: tip.r.y, width: tip.r.width, height: tip.r.height }}
          />
        </TooltipTrigger>
        <TooltipContent
          side={tip.side ? "right" : "top"}
          sideOffset={6}
          className="pointer-events-none"
        >
          {tip.text}
        </TooltipContent>
      </Tooltip>
    )
  );
}

/** Menus, windows and short notes. They are above all pages. */
export function Overlays() {
  const { menu, modal, question, connected, server } = useStore();
  const down = !connected && !!server;
  useEffect(() => {
    if (down) {
      note.error("The server does not answer. I try again each second.", {
        id: "down",
        duration: Infinity,
      });
    } else {
      note.dismiss("down");
    }
  }, [down]);
  return (
    <TooltipProvider>
      {modal}
      {question}
      {menu && <Menu key={`${menu.x},${menu.y}`} {...menu} />}
      <Hints />
      <Toaster position="bottom-center" />
    </TooltipProvider>
  );
}
