// The fields of all forms, made from shadcn/ui parts.
import { CalendarIcon, Check, ChevronsUpDown, Upload, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export interface Option {
  value: string;
  label: string;
  icon?: ReactNode;
  note?: string;
  group?: string;
}
export type Pair = [string, string];
export const options = (list: readonly Pair[], icon?: (value: string) => ReactNode): Option[] =>
  list.map(([value, label]) => ({ value, label, ...(icon ? { icon: icon(value) } : {}) }));

/** A list with search. It holds one or more choices. The chosen ones show as labels that you can remove. */
export function Combo({
  list,
  value,
  onChange,
  onClose,
  max = 1,
  min = max === 1 ? 1 : 0,
  label,
  placeholder = "Choose…",
  disabled,
  className,
}: {
  list: Option[];
  value: string[];
  onChange: (v: string[]) => void /** The list closed. */;
  onClose?: (v: string[]) => void;
  max?: number;
  min?: number;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chosen = value.map((v) => list.find((o) => o.value === v) ?? { value: v, label: v });
  const many = max > 1;
  const show = (on: boolean) => {
    setOpen(on);
    if (!on) {
      onClose?.(value);
    }
  };
  const take = (v: string) => {
    if (many) {
      return onChange(
        value.includes(v)
          ? value.filter((x) => x !== v)
          : value.length < max
            ? [...value, v]
            : value,
      );
    }
    const next = value.includes(v) && min === 0 ? [] : [v];
    onChange(next);
    setOpen(false);
    onClose?.(next);
  };
  const groups = [...new Set(list.map((o) => o.group))];
  return (
    <Popover open={open} onOpenChange={show} modal>
      <PopoverTrigger asChild>
        {/* A div, because the labels inside have buttons of their own. */}
        <div
          role="combobox"
          aria-expanded={open}
          aria-label={label}
          aria-disabled={disabled}
          tabIndex={disabled ? -1 : 0}
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && ["Enter", " ", "ArrowDown"].includes(e.key)) {
              e.preventDefault();
              setOpen(true);
            }
          }}
          className={cn(
            "flex min-h-10 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-input bg-field py-1.5 pr-2.5 pl-3 text-sm transition-colors outline-none hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:border-ring",
            disabled && "pointer-events-none opacity-50",
            className,
          )}
        >
          <span className={cn("flex min-w-0 flex-1 items-center gap-1.5", many && "flex-wrap")}>
            {!chosen.length && (
              <span className="truncate text-muted-foreground">{placeholder}</span>
            )}
            {chosen.map((o) =>
              !many ? (
                <span key={o.value} className="flex min-w-0 items-center gap-2">
                  {o.icon}
                  <span className="truncate">{o.label}</span>
                </span>
              ) : (
                <span
                  key={o.value}
                  className="flex h-6 max-w-full items-center gap-1.5 rounded-md border border-border bg-secondary pl-2 text-xs font-medium"
                >
                  {o.icon}
                  <span className="truncate">{o.label}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${o.label}`}
                    className="grid h-full place-items-center rounded-r-md px-1 text-muted-foreground hover:text-foreground"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(value.filter((x) => x !== o.value));
                    }}
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ),
            )}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </div>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-52 p-0"
        onKeyDown={(e) => e.stopPropagation()}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (box.current?.querySelector("input") ?? box.current)?.focus();
        }}
      >
        <Command ref={box} className="outline-none" defaultValue={value[0]}>
          {list.length > 7 && <CommandInput placeholder="Search…" />}
          <CommandList>
            <CommandEmpty>Nothing found.</CommandEmpty>
            {groups.map((g) => (
              <CommandGroup key={g ?? ""} heading={g}>
                {list
                  .filter((o) => o.group === g)
                  .slice(0, 200)
                  .map((o) => (
                    <CommandItem
                      key={o.value}
                      value={o.value}
                      keywords={[o.label, o.note ?? ""]}
                      onSelect={() => take(o.value)}
                      className="gap-2.5 py-2 [&>svg:last-child]:hidden"
                    >
                      {many && (
                        <span
                          className={cn(
                            "grid size-4 shrink-0 place-items-center rounded-[4px] border border-input",
                            value.includes(o.value) &&
                              "border-primary bg-primary text-primary-foreground",
                          )}
                        >
                          {value.includes(o.value) && (
                            <Check className="size-3 text-current" strokeWidth={3} />
                          )}
                        </span>
                      )}
                      {o.icon}
                      <span className="min-w-0 flex-1 truncate">
                        {o.label}
                        {o.note && (
                          <small className="block truncate text-xs text-muted-foreground">
                            {o.note}
                          </small>
                        )}
                      </span>
                      {!many && value.includes(o.value) && (
                        <span>
                          <Check className="size-4" />
                        </span>
                      )}
                    </CommandItem>
                  ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const NONE = "\0none"; // Radix does not take an empty value.
/** One choice. A long list gets a search field. */
export function Choice({
  list,
  value,
  onChange,
  label,
  placeholder,
  className,
  required,
}: {
  list: Option[];
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  required?: boolean;
}) {
  if (list.length > 10 || list.some((o) => o.group || o.icon)) {
    return (
      <Combo
        list={list}
        value={list.some((o) => o.value === value) ? [value] : []}
        onChange={(v) => onChange(v[0] ?? "")}
        label={label}
        placeholder={placeholder}
        className={className}
      />
    );
  }
  return (
    <Select
      value={list.some((o) => o.value === value) ? value || NONE : ""}
      onValueChange={(v) => {
        if (v) {
          onChange(v === NONE ? "" : v);
        }
      }}
      required={required}
    >
      <SelectTrigger aria-label={label} className={cn("w-full", className)}>
        <SelectValue placeholder={placeholder ?? "Choose…"} />
      </SelectTrigger>
      <SelectContent position="popper" className="w-(--radix-select-trigger-width) min-w-fit">
        {list.map((o) => (
          <SelectItem key={o.value} value={o.value || NONE}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** On or off, with its text at the left. */
export function Toggle({
  on,
  onChange,
  children,
  hint,
  className,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center justify-between gap-4 font-medium",
        className,
      )}
    >
      <span className="min-w-0 [&_small]:mt-0.5 [&_small]:block [&_small]:text-[13px] [&_small]:font-normal [&_small]:text-muted-foreground">
        {children}
        {hint && <small>{hint}</small>}
      </span>
      <Switch checked={on} onCheckedChange={onChange} />
    </label>
  );
}
/** One box in a list of boxes. */
export function Tick({
  on,
  onChange,
  children,
  hint,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 font-medium">
      <Checkbox checked={on} onCheckedChange={(x) => onChange(x === true)} />
      <span className="[&_small]:block [&_small]:font-normal [&_small]:text-muted-foreground">
        {children}
        {hint && <small className="block font-normal text-muted-foreground">{hint}</small>}
      </span>
    </label>
  );
}

const two = (n: number) => String(n).padStart(2, "0");
/** A day and a time, as "2026-01-31T18:00". */
export function DateTime({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const d = value ? new Date(value) : undefined;
  const clock = value.slice(11, 16) || "12:00";
  return (
    <div className="flex gap-2">
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={`${label}: day`}
            className="flex-1 justify-start font-normal"
          >
            <CalendarIcon className="text-muted-foreground" />
            {d ? (
              d.toLocaleDateString(undefined, { dateStyle: "long" })
            ) : (
              <span className="text-muted-foreground">No day</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-1">
          <Calendar
            mode="single"
            selected={d}
            defaultMonth={d}
            onSelect={(x) => {
              if (x) {
                onChange(
                  `${x.getFullYear()}-${two(x.getMonth() + 1)}-${two(x.getDate())}T${clock}`,
                );
              }
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <Input
        type="time"
        aria-label={`${label}: time`}
        className="w-28 [&::-webkit-calendar-picker-indicator]:hidden"
        value={value ? clock : ""}
        disabled={!value}
        onChange={(e) => {
          if (e.target.value) {
            onChange(`${value.slice(0, 10)}T${e.target.value}`);
          }
        }}
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Clear ${label}`}
          onClick={() => onChange("")}
        >
          <X />
        </Button>
      )}
    </div>
  );
}

const COLORS = [
  "#99aab5",
  "#1abc9c",
  "#2ecc71",
  "#3498db",
  "#9b59b6",
  "#e91e63",
  "#f1c40f",
  "#e67e22",
  "#e74c3c",
  "#95a5a6",
  "#11806a",
  "#1f8b4c",
  "#206694",
  "#71368a",
  "#ad1457",
  "#c27c0e",
  "#a84300",
  "#992d22",
];
export function ColorPick({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* The big one opens the color window of the browser, for all other colors. */}
      <label
        className="relative h-[58px] w-[72px] cursor-pointer rounded-lg border border-border"
        style={{ background: value }}
        title="Choose any color"
      >
        <input
          type="color"
          aria-label={label}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <div className="grid grid-cols-9 gap-1.5" role="group" aria-label="Ready colors">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            aria-pressed={c === value}
            className="grid size-[26px] place-items-center rounded-md border border-black/20 text-white"
            style={{ background: c }}
            onClick={() => onChange(c)}
          >
            {c === value && <Check className="size-4" strokeWidth={3} />}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A picture from the computer. It gives the picture as text (a data: address). */
export function FilePick({
  value,
  onChange,
  label,
  accept = "image/png,image/jpeg,image/gif,image/webp",
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  accept?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const load = (file?: File) => {
    if (!file) {
      return;
    }
    setName(file.name);
    const r = new FileReader();
    r.onload = () => onChange(String(r.result));
    r.readAsDataURL(file);
  };
  return (
    <div
      className="flex min-w-0 items-center gap-3 rounded-lg border border-dashed border-input p-2"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        load(e.dataTransfer.files[0]);
      }}
    >
      {value.startsWith("data:image/") && (
        <img src={value} alt="" className="size-10 rounded-md object-cover" />
      )}
      <Button
        type="button"
        variant="secondary"
        aria-label={`${label}: choose a file`}
        onClick={() => input.current?.click()}
      >
        <Upload /> Choose file
      </Button>
      <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
        {value && name ? name : "or drop it here"}
      </span>
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove ${label}`}
          onClick={() => {
            onChange("");
            setName("");
          }}
        >
          <X />
        </Button>
      )}
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          load(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** Deny, (nothing) or allow. */
export function Tri({
  label,
  value,
  onChange,
  items,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  items: [value: string, name: string, icon: ReactNode, on: string][];
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      spacing={0}
      aria-label={label}
      value={value}
      onValueChange={(v) => {
        if (v) {
          onChange(v);
        }
      }}
    >
      {items.map(([v, name, icon, on]) => (
        <ToggleGroupItem
          key={v}
          value={v}
          aria-label={name}
          title={name}
          className={cn("w-9 text-muted-foreground", on)}
        >
          {icon}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
export const DENY = "data-[state=on]:bg-destructive data-[state=on]:text-white",
  INHERIT = "data-[state=on]:bg-white/20 data-[state=on]:text-white",
  ALLOW = "data-[state=on]:bg-success data-[state=on]:text-white";
