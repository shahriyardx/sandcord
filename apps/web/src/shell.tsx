// The console: the frame of the admin and the developer pages, and the parts that both use.
import { Activity, ArrowDown, ArrowUp, ArrowUpDown, Blocks, Bot, Cable, ChevronLeft, ChevronRight, ExternalLink, Gauge, type LucideIcon, MoreHorizontal, ScrollText, Search, Server, SlidersHorizontal, UsersRound, Zap } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardAction, CardContent, CardDescription, CardHeader, CardTitle, Card as Panel } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { type MenuItem, useStore } from "./store.ts";
import { openMenu } from "./ui.tsx";

export interface Page { id: string; name: string; icon: LucideIcon; about: string }
export const ADMIN: Page[] = [
  { id: "overview", name: "Overview", icon: Gauge, about: "What happens in your fake Discord right now." },
  { id: "simulate", name: "Simulate", icon: Zap, about: "Make things happen, and see how your bot reacts." },
  { id: "log", name: "Live log", icon: Activity, about: "Every event and every API call, as it happens." },
  { id: "servers", name: "Servers", icon: Server, about: "All servers in this sandcord." },
  { id: "people", name: "People", icon: UsersRound, about: "All people and bots." },
  { id: "settings", name: "Settings", icon: SlidersHorizontal, about: "How sandcord behaves." },
];
export const DEVELOPER: Page[] = [
  { id: "bots", name: "Bots", icon: Bot, about: "Your bots, their settings and their tokens." },
  { id: "connect", name: "Connect a bot", icon: Cable, about: "Point your bot to sandcord with one setting." },
  { id: "api", name: "API log", icon: ScrollText, about: "The calls that your bots make, with request and answer." },
];

/** The page is in the address (/admin#servers), so a reload and a link keep it. The rest after "/" is the thing that is open. */
export function useRoute(first: string): [page: string, item: string | undefined, go: (to: string) => void] {
  const read = () => location.hash.slice(1) || first, [hash, setHash] = useState(read);
  useEffect(() => { const on = () => setHash(read()); addEventListener("hashchange", on); return () => removeEventListener("hashchange", on); }, []);
  const [page, item] = hash.split("/");
  return [page!, item, (to) => { location.hash = to; }];
}

export const Mark = ({ size = 28 }: { size?: number }) => <svg className="shrink-0" width={size} height={size} viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="9" fill="#5865f2" /><path d="M21.4 11.4C20.3 9.8 18.4 9 16.1 9c-3 0-5.1 1.4-5.1 3.6 0 4.9 10.8 2 10.8 6.9 0 2.2-2.3 3.6-5.5 3.6-2.6 0-4.7-.9-5.9-2.6" stroke="#fff" strokeWidth="3.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Group = ({ title, base, pages, here }: { title: string; base: string; pages: Page[]; here: string }) => (
  <div className="mt-5 first:mt-0 max-md:mt-0 max-md:flex"><h2 className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase max-md:hidden">{title}</h2>
    {pages.map(({ id, name, icon: Icon }) => { const on = here === `${base}#${id}`; return <a key={id} href={`${base}#${id}`} aria-current={on ? "page" : undefined} className={cn("my-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap text-muted-foreground no-underline hover:bg-muted hover:text-foreground hover:no-underline", on && "bg-accent text-accent-foreground hover:bg-accent")}><Icon className={cn("size-4", on && "text-primary")} />{name}</a>; })}</div>
);

export function Shell({ base, page, title, trail, actions, children }: { base: "/admin" | "/developers"; page: Page; title?: ReactNode; /** The name of the thing that is open. */ trail?: string; actions?: ReactNode; children: ReactNode }) {
  const { server, connected } = useStore(), online = server?.bots.filter((b) => b.online).length ?? 0;
  useEffect(() => { document.title = `${trail ?? page.name} · sandcord`; }, [trail, page]);
  return (
    <div className="grid h-full grid-cols-[248px_minmax(0,1fr)] max-md:grid-cols-1 max-md:grid-rows-[auto_minmax(0,1fr)]">
      <nav aria-label="Console" className="flex min-h-0 flex-col border-r border-border bg-[var(--side)] max-md:flex-row max-md:overflow-x-auto max-md:border-r-0 max-md:border-b">
        <a href="/" className="flex h-14 shrink-0 items-center gap-2.5 px-4 text-foreground no-underline hover:no-underline"><Mark /><span className="leading-tight max-md:hidden"><b className="block text-[15px] font-semibold text-white">sandcord</b><small className="text-xs text-muted-foreground">Console</small></span></a>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 max-md:flex max-md:items-center max-md:p-1.5"><Group title="Administration" base="/admin" pages={ADMIN} here={`${base}#${page.id}`} /><Group title="Development" base="/developers" pages={DEVELOPER} here={`${base}#${page.id}`} /></div>
        <div className="border-t border-border p-3 max-md:hidden">
          <div className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px]"><span className={cn("size-2 rounded-full", connected ? "bg-[#45a366]" : "bg-destructive")} /><span className="flex-1 text-muted-foreground">{connected ? "Running" : "No connection"}</span><code className="bg-transparent p-0 text-xs text-muted-foreground">{location.host}</code></div>
          <Button asChild variant="secondary" className="mt-1 w-full"><a href="/">Open Discord <ExternalLink /></a></Button>
        </div>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-6 text-sm max-md:px-4">
          <span className="text-muted-foreground">{base === "/admin" ? "Administration" : "Development"}</span><ChevronRight className="size-3.5 text-muted-foreground" />
          {trail ? <><a href={`${base}#${page.id}`} className="text-muted-foreground hover:text-foreground">{page.name}</a><ChevronRight className="size-3.5 text-muted-foreground" /><b className="truncate font-medium">{trail}</b></> : <b className="font-medium">{page.name}</b>}
          <span className="flex-1" />
          <a href="/developers#bots" className="no-underline"><Badge variant="outline" className="h-6 gap-1.5"><i className={cn("size-1.5 rounded-full", online ? "bg-[#45a366]" : "bg-muted-foreground")} />{online} {online === 1 ? "bot" : "bots"} online</Badge></a>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto"><div className="mx-auto max-w-[1280px] px-8 py-7 max-md:px-4">
          {title ?? <div className="mb-6 flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><h1 className="text-xl font-semibold text-white">{page.name}</h1><p className="mt-0.5 text-sm text-muted-foreground">{page.about}</p></div>{actions}</div>}
          {children}
        </div></main>
      </div>
    </div>
  );
}

export function Card({ title, about, action, children, className, flush }: { title: ReactNode; about?: ReactNode; action?: ReactNode; children?: ReactNode; className?: string; /** The content goes to the edge, for a table. */ flush?: boolean }) {
  return (
    <Panel className={cn("[--card-spacing:--spacing(5)]", flush && "pb-0", className)}>
      <CardHeader><CardTitle className="text-[15px] font-semibold text-white">{title}</CardTitle>{about && <CardDescription>{about}</CardDescription>}{action && <CardAction>{action}</CardAction>}</CardHeader>
      {children && <CardContent className={cn("panel min-w-0", flush && "border-t border-border px-0")}>{children}</CardContent>}
    </Panel>
  );
}

/** One line of a settings page: the text at the left, the control at the right. */
export const Setting = ({ title, about, children }: { title: ReactNode; about?: ReactNode; children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border py-4 first:pt-0 last:border-0 last:pb-0"><div className="min-w-56 flex-1"><b className="text-sm font-medium">{title}</b>{about && <p className="mt-0.5 text-[13px] text-muted-foreground">{about}</p>}</div><div className="flex flex-wrap items-center gap-2">{children}</div></div>
);
export const Nothing = ({ title, children }: { title: string; children?: ReactNode }) => <Empty className="py-12"><EmptyHeader><EmptyMedia variant="icon"><Blocks /></EmptyMedia><EmptyTitle>{title}</EmptyTitle>{children && <EmptyDescription>{children}</EmptyDescription>}</EmptyHeader></Empty>;
export const State = ({ on, children }: { on: boolean; children: ReactNode }) => <span className="inline-flex items-center gap-2 text-sm"><i className={cn("size-2 rounded-full", on ? "bg-[#45a366]" : "bg-muted-foreground/60")} />{children}</span>;

// ---- Tables ----
export interface Column<T> { name: string; cell: (row: T) => ReactNode; /** With this, a click on the head sorts the table. */ sort?: (row: T) => string | number; className?: string }
/** A table with search, sorting and pages. */
export function DataTable<T>({ rows, columns, id, find, placeholder, tools, menu, open, size = 25, empty }: { rows: T[]; columns: Column<T>[]; id: (row: T) => string; /** The text that the search looks in. */ find?: (row: T) => string; placeholder?: string; tools?: ReactNode; menu?: (row: T) => MenuItem[]; open?: (row: T) => void; size?: number; empty: ReactNode }) {
  const [q, setQ] = useState(""), [by, setBy] = useState<{ i: number; down: boolean } | null>(null), [page, setPage] = useState(0);
  const shown = useMemo(() => {
    const list = find && q ? rows.filter((r) => find(r).toLowerCase().includes(q.toLowerCase())) : [...rows], key = by && columns[by.i]?.sort;
    return key ? list.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * (by.down ? -1 : 1); }) : list;
  }, [rows, q, by, columns, find]);
  const pages = Math.max(1, Math.ceil(shown.length / size)), at = Math.min(page, pages - 1);
  return <>
    {(find || tools) && <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
      {find && <div className="relative w-72 max-w-full"><Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" /><Input className="h-9 pl-9" placeholder={placeholder ?? "Search…"} aria-label={placeholder ?? "Search"} value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} /></div>}
      {tools}</div>}
    <Table>
      <TableHeader><TableRow className="hover:bg-transparent">{columns.map((c, i) => <TableHead key={c.name} className={cn("h-10 px-4 text-xs font-medium text-muted-foreground", c.className)} aria-sort={by?.i === i ? (by.down ? "descending" : "ascending") : undefined}>
        {c.sort ? <button className="inline-flex items-center gap-1.5 hover:text-foreground" onClick={() => setBy(by?.i === i ? (by.down ? null : { i, down: true }) : { i, down: false })}>{c.name}{by?.i === i ? by.down ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" /> : <ArrowUpDown className="size-3 opacity-50" />}</button> : c.name}</TableHead>)}{menu && <TableHead className="w-12" />}</TableRow></TableHeader>
      <TableBody>{shown.slice(at * size, (at + 1) * size).map((r) => (
        <TableRow key={id(r)} className={cn("border-border", open && "cursor-pointer")} onClick={open && (() => open(r))} onContextMenu={menu && ((e) => openMenu(e, menu(r)))}>
          {columns.map((c) => <TableCell key={c.name} className={cn("px-4 py-2.5", c.className)}>{c.cell(r)}</TableCell>)}
          {menu && <TableCell className="pr-3 text-right"><Button variant="ghost" size="icon-sm" aria-label="Actions" onClick={(e) => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); openMenu({ preventDefault() {}, stopPropagation() {}, clientX: b.right - 208, clientY: b.bottom + 4 }, menu(r)); }}><MoreHorizontal /></Button></TableCell>}</TableRow>))}</TableBody>
    </Table>
    {!shown.length && (rows.length ? <Nothing title="Nothing found">Try another word.</Nothing> : empty)}
    {shown.length > 0 && <footer className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-[13px] text-muted-foreground"><span className="flex-1">{shown.length === rows.length ? `${rows.length} in total` : `${shown.length} of ${rows.length}`}</span>
      {pages > 1 && <>Page {at + 1} of {pages}<Button variant="outline" size="icon-sm" aria-label="Last page" disabled={!at} onClick={() => setPage(at - 1)}><ChevronLeft /></Button><Button variant="outline" size="icon-sm" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight /></Button></>}</footer>}
  </>;
}
/** When something was made. The ID holds the time. */
export const made = (id: string) => Number(BigInt(id) >> 22n) + 1420070400000;
export const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: "medium" });
