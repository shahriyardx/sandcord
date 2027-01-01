// The console: the frame of the admin and the developer pages, and the parts that both use.
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Blocks,
  ChevronLeft,
  ChevronRight,
  CodeXml,
  Gem,
  House,
  LayoutDashboard,
  type LucideIcon,
  MessagesSquare,
  MoreHorizontal,
  ScrollText,
  Search,
  Server,
  Settings,
  SlidersHorizontal,
  UsersRound,
  Zap,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Logo } from "./icons.tsx";
import { type MenuItem, useStore } from "./store.ts";
import { openMenu } from "./ui.tsx";

export interface Nav {
  id: string;
  name: string;
  icon?: LucideIcon;
  group?: string;
}
export const ADMIN: (Nav & { about: string })[] = [
  {
    id: "overview",
    name: "Overview",
    icon: LayoutDashboard,
    about: "What happens in your Discord sandbox right now.",
  },
  {
    id: "simulate",
    name: "Simulate",
    icon: Zap,
    about: "Make things happen, and see how your bot reacts.",
  },
  {
    id: "log",
    name: "Live Log",
    icon: ScrollText,
    about: "Every event and every API call, as it happens. Select a line to see its data.",
  },
  {
    id: "servers",
    name: "Servers",
    icon: Server,
    about: "All servers in this sandcord. Select one to open it.",
  },
  {
    id: "people",
    name: "People",
    icon: UsersRound,
    about: "All people and bots. Act as any person to see Discord with their eyes.",
  },
  { id: "settings", name: "Settings", icon: Settings, about: "How sandcord behaves." },
];
const GROUP_ICONS: Record<string, LucideIcon> = {
  Overview: House,
  Testing: Server,
  Activities: Zap,
  "Premium Apps": Gem,
};

/** The page is in the address (/admin#servers), so a reload and a link keep it. The rest after "/" is the thing that is open. */
export function useRoute(
  first: string,
): [page: string, item: string | undefined, go: (to: string) => void, part: string | undefined] {
  const read = () => location.hash.slice(1) || first;
  const [hash, setHash] = useState(read);
  useEffect(() => {
    const on = () => setHash(read());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const [page, item, part] = hash.split("/");
  return [
    page!,
    item,
    (to) => {
      location.hash = to;
    },
    part,
  ];
}

export const NavLink = ({
  n,
  on,
  href,
  deep,
}: {
  n: Nav;
  on: boolean;
  href: string;
  deep?: boolean;
}) => (
  <a
    href={href}
    aria-current={on ? "page" : undefined}
    className={cn(
      "flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground no-underline hover:bg-muted hover:text-foreground hover:no-underline",
      deep && "md:pl-7",
      on && "bg-accent text-white hover:bg-accent",
    )}
  >
    {n.icon && <n.icon className="size-4" />}
    {n.name}
  </a>
);
/** A short list of pages, with no groups. */
export const NavList = ({ list, here }: { list: Nav[]; here: string }) => (
  <div className="grid gap-1 max-md:flex">
    {list.map((n) => (
      <NavLink key={n.id} n={n} on={here === n.id} href={`#${n.id}`} />
    ))}
  </div>
);
export const NavGroups = ({
  list,
  here,
  href,
}: {
  list: Nav[];
  here: string;
  href: (id: string) => string;
}) => (
  <>
    {[...new Set(list.map((n) => n.group!))].map((g) => {
      const Icon = GROUP_ICONS[g]!;
      return (
        <div
          key={g}
          className="border-b border-border py-2.5 first-of-type:pt-0 last:border-0 max-md:flex max-md:border-0 max-md:py-0"
        >
          <h2 className="flex items-center gap-2 px-1 pb-1.5 text-sm font-semibold text-white max-md:hidden">
            <Icon className="size-4" />
            {g}
          </h2>
          <div className="grid gap-0.5 max-md:flex">
            {list
              .filter((n) => n.group === g)
              .map((n) => (
                <NavLink key={n.id} n={n} on={here === n.id} href={href(n.id)} deep />
              ))}
          </div>
        </div>
      );
    })}
  </>
);

/** The frame of the admin panel and of the Developer Portal: the same bar at the top, the pages at the left. */
export function Frame({
  admin,
  nav,
  here,
  title,
  about,
  trail,
  action,
  wide,
  children,
}: {
  admin: boolean;
  nav: ReactNode;
  here: string;
  title: string;
  about?: ReactNode /** The name of the thing that is open. */;
  trail?: string;
  action?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const { server, connected } = useStore();
  const main = useRef<HTMLElement>(null);
  const online = server!.bots.filter((b) => b.online).length;
  useEffect(() => {
    document.title = `${trail ? `${trail} · ` : ""}${title} · sandcord`;
    main.current?.scrollTo(0, 0);
  }, [trail, here]);
  /** The three places of sandcord. It is the same on each page, so you always know where you are. */
  const places = (small: boolean) => (
    <nav
      aria-label="Places"
      className={cn("grid grid-cols-3 gap-1 rounded-lg bg-black/25 p-1", small && "gap-0.5 p-0.5")}
    >
      {(
        [
          ["/", "Discord", MessagesSquare, false],
          ["/admin", "Admin", SlidersHorizontal, admin],
          ["/developers", "Developer", CodeXml, !admin],
        ] as const
      ).map(([href, name, Icon, on]) => (
        <a
          key={href}
          href={href}
          aria-current={on ? "true" : undefined}
          aria-label={small ? name : undefined}
          title={small ? name : undefined}
          className={cn(
            "grid justify-items-center gap-1 rounded-md px-1 py-2 text-[11px] leading-none font-medium text-muted-foreground no-underline transition-colors hover:bg-white/5 hover:text-white hover:no-underline",
            small && "px-2.5 py-1.5",
            on && "bg-white/10 text-white hover:bg-white/10",
          )}
        >
          <Icon className="size-4" />
          {!small && name}
        </a>
      ))}
    </nav>
  );
  return (
    <div className="grid h-full grid-cols-[232px_minmax(0,1fr)] bg-[var(--chat)] max-md:grid-cols-1 max-md:grid-rows-[56px_auto_minmax(0,1fr)]">
      {/* On a phone the parts of the sidebar are lines above the page. */}
      <aside className="flex min-h-0 flex-col border-r border-border max-md:contents">
        <header className="flex shrink-0 items-center px-5 pt-5 pb-4 max-md:border-b max-md:border-border max-md:px-3 max-md:py-0">
          <a
            href={admin ? "/admin" : "/developers"}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-white no-underline hover:no-underline"
          >
            <span className="shrink-0 text-[#f2b456]">
              <Logo size={34} />
            </span>
            <span className="grid">
              <b className="text-[15px]/5 font-semibold whitespace-nowrap">
                {admin ? "Admin Panel" : "Developer Portal"}
              </b>
              <span
                role="status"
                className="flex items-center gap-1.5 text-xs/4 font-normal text-muted-foreground"
              >
                <i
                  className={cn(
                    "size-1.5 rounded-full",
                    !connected ? "bg-destructive" : online ? "bg-[#45a366]" : "bg-muted-foreground",
                  )}
                />
                {connected ? `${online} ${online === 1 ? "bot" : "bots"} online` : "No connection"}
              </span>
            </span>
          </a>
          <div className="md:hidden">{places(true)}</div>
        </header>
        <nav
          aria-label="Pages"
          className="min-h-0 flex-1 overflow-y-auto p-4 pt-0 max-md:flex max-md:items-center max-md:gap-1 max-md:overflow-x-auto max-md:border-b max-md:border-border max-md:p-2"
        >
          {nav}
        </nav>
        <footer className="p-3 max-md:hidden">{places(false)}</footer>
      </aside>
      <main ref={main} className="relative min-h-0 overflow-y-auto">
        <div
          className={cn(
            "mx-auto px-8 pt-8 pb-28 max-md:px-4",
            wide ? "max-w-[1240px]" : "max-w-[960px]",
          )}
        >
          <div className="mb-7 flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold text-white">{title}</h1>
              {about && <p className="mt-2 max-w-3xl text-base text-muted-foreground">{about}</p>}
            </div>
            {action}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

export function Box({
  title,
  about,
  action,
  children,
}: {
  title?: ReactNode;
  about?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="mb-6 rounded-lg border border-border bg-card p-5">
      {(title || action) && (
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            {about && <p className="mt-1.5 text-sm text-muted-foreground">{about}</p>}
          </div>
          {action}
        </div>
      )}
      {children && <div className={cn((title || action) && "mt-5")}>{children}</div>}
    </section>
  );
}
/** A table or a log that fills its box. */
export const Sheet = ({ children }: { children: ReactNode }) => (
  <div className="panel overflow-hidden rounded-lg border border-border bg-card">{children}</div>
);
export const Line = ({
  title,
  about,
  children,
}: {
  title: string;
  about: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex items-center gap-6 py-3 first:pt-0 last:pb-0">
    <div className="min-w-0 flex-1">
      <b className="text-sm font-semibold text-white">{title}</b>
      <p className="mt-1 text-sm text-muted-foreground">{about}</p>
    </div>
    {children}
  </div>
);

export const Card = ({
  title,
  about,
  action,
  children,
  className,
  flush,
}: {
  title: ReactNode;
  about?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string /** The content goes to the edge, for a table. */;
  flush?: boolean;
}) => (
  <section
    className={cn("min-w-0 overflow-hidden rounded-lg border border-border bg-card", className)}
  >
    <div className="flex items-start gap-3 p-5">
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {about && <p className="mt-1 text-sm text-muted-foreground">{about}</p>}
      </div>
      {action}
    </div>
    {children && (
      <div className={cn("panel min-w-0", flush ? "border-t border-border" : "px-5 pb-5")}>
        {children}
      </div>
    )}
  </section>
);

/** One line of a settings page: the text at the left, the control at the right. */
export const Setting = ({
  title,
  about,
  children,
}: {
  title: ReactNode;
  about?: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border py-4 first:pt-0 last:border-0 last:pb-0">
    <div className="min-w-56 flex-1">
      <b className="text-sm font-medium">{title}</b>
      {about && <p className="mt-0.5 text-[13px] text-muted-foreground">{about}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);
export const Nothing = ({ title, children }: { title: string; children?: ReactNode }) => (
  <Empty className="py-12">
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <Blocks />
      </EmptyMedia>
      <EmptyTitle>{title}</EmptyTitle>
      {children && <EmptyDescription>{children}</EmptyDescription>}
    </EmptyHeader>
  </Empty>
);
export const State = ({ on, children }: { on: boolean; children: ReactNode }) => (
  <span className="inline-flex items-center gap-2 text-sm">
    <i className={cn("size-2 rounded-full", on ? "bg-[#45a366]" : "bg-muted-foreground/60")} />
    {children}
  </span>
);

// ---- Tables ----
export interface Column<T> {
  name: string;
  cell: (row: T) => ReactNode /** With this, a click on the head sorts the table. */;
  sort?: (row: T) => string | number;
  className?: string;
}
/** A table with search, sorting and pages. */
export function DataTable<T>({
  rows,
  columns,
  id,
  find,
  placeholder,
  tools,
  menu,
  open,
  size = 25,
  empty,
}: {
  rows: T[];
  columns: Column<T>[];
  id: (row: T) => string /** The text that the search looks in. */;
  find?: (row: T) => string;
  placeholder?: string;
  tools?: ReactNode;
  menu?: (row: T) => MenuItem[];
  open?: (row: T) => void;
  size?: number;
  empty: ReactNode;
}) {
  const [q, setQ] = useState("");
  const [by, setBy] = useState<{ i: number; down: boolean } | null>(null);
  const [page, setPage] = useState(0);
  const shown = useMemo(() => {
    const list =
      find && q ? rows.filter((r) => find(r).toLowerCase().includes(q.toLowerCase())) : [...rows];
    const key = by && columns[by.i]?.sort;
    return key
      ? list.sort((a, b) => {
          const x = key(a);
          const y = key(b);
          return (x < y ? -1 : x > y ? 1 : 0) * (by.down ? -1 : 1);
        })
      : list;
  }, [rows, q, by, columns, find]);
  const pages = Math.max(1, Math.ceil(shown.length / size));
  const at = Math.min(page, pages - 1);
  return (
    <>
      {(find || tools) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          {find && (
            <div className="relative w-72 max-w-full">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input
                className="h-9 pl-9"
                placeholder={placeholder ?? "Search…"}
                aria-label={placeholder ?? "Search"}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(0);
                }}
              />
            </div>
          )}
          {tools}
        </div>
      )}
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {columns.map((c, i) => (
              <TableHead
                key={c.name}
                className={cn("h-10 px-4 text-xs font-medium text-muted-foreground", c.className)}
                aria-sort={by?.i === i ? (by.down ? "descending" : "ascending") : undefined}
              >
                {c.sort ? (
                  <button
                    className="inline-flex items-center gap-1.5 hover:text-foreground"
                    onClick={() =>
                      setBy(by?.i === i ? (by.down ? null : { i, down: true }) : { i, down: false })
                    }
                  >
                    {c.name}
                    {by?.i === i ? (
                      by.down ? (
                        <ArrowDown className="size-3" />
                      ) : (
                        <ArrowUp className="size-3" />
                      )
                    ) : (
                      <ArrowUpDown className="size-3 opacity-50" />
                    )}
                  </button>
                ) : (
                  c.name
                )}
              </TableHead>
            ))}
            {menu && <TableHead className="w-12" />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.slice(at * size, (at + 1) * size).map((r) => (
            <TableRow
              key={id(r)}
              className={cn("border-border", open && "cursor-pointer")}
              onClick={open && (() => open(r))}
              onContextMenu={menu && ((e) => openMenu(e, menu(r)))}
            >
              {columns.map((c) => (
                <TableCell key={c.name} className={cn("px-4 py-2.5", c.className)}>
                  {c.cell(r)}
                </TableCell>
              ))}
              {menu && (
                <TableCell className="pr-3 text-right">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Actions"
                    onClick={(e) => {
                      e.stopPropagation();
                      const b = e.currentTarget.getBoundingClientRect();
                      openMenu(
                        {
                          preventDefault() {},
                          stopPropagation() {},
                          clientX: b.right - 208,
                          clientY: b.bottom + 4,
                        },
                        menu(r),
                      );
                    }}
                  >
                    <MoreHorizontal />
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!shown.length &&
        (rows.length ? <Nothing title="Nothing found">Try another word.</Nothing> : empty)}
      {shown.length > 0 && (
        <footer className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-[13px] text-muted-foreground">
          <span className="flex-1">
            {shown.length === rows.length
              ? `${rows.length} in total`
              : `${shown.length} of ${rows.length}`}
          </span>
          {pages > 1 && (
            <>
              Page {at + 1} of {pages}
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Last page"
                disabled={!at}
                onClick={() => setPage(at - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Next page"
                disabled={at >= pages - 1}
                onClick={() => setPage(at + 1)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </footer>
      )}
    </>
  );
}
/** When something was made. The ID holds the time. */
export const made = (id: string) => Number(BigInt(id) >> 22n) + 1420070400000;
export const day = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { dateStyle: "medium" });
