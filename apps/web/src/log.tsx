import { Copy, Pause, Play, Search, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { onLive, read } from "./api.ts";
import { Choice, options } from "./controls.tsx";
import { copy } from "./members.tsx";
import { Nothing } from "./shell.tsx";
import { useStore } from "./store.ts";

export type Entry = {
  n: number;
  at: string;
  kind: string;
  app_id: string | null;
  t?: string;
  d?: unknown;
  skipped?: string;
  waiting?: boolean;
  text?: string;
  method?: string;
  path?: string;
  status?: number;
  made_up?: boolean;
  request?: unknown;
  response?: unknown;
};
let count = 0;
export const titleOf = (e: Entry) =>
  e.kind === "rest" ? e.path! : e.kind === "event" ? e.t! : e.text!;
/** Status 0 is a lost answer. */
export const isBad = (e: Entry) => e.kind === "rest" && (!e.status || e.status >= 400);

/** The last 500 things that bots did and received, newest first. */
export function useLog(stopped = false): [Entry[], (list: Entry[]) => void] {
  const [list, setList] = useState<Entry[]>([]);
  const hold = useRef(stopped);
  hold.current = stopped;
  useEffect(() => {
    void read("log").then((all: Entry[]) =>
      setList(all.map((e) => ({ ...e, n: ++count })).reverse()),
    );
    return onLive((e) => {
      if (e.type === "log" && !hold.current) {
        setList((old) => [{ ...e, n: ++count }, ...old].slice(0, 500));
      }
    });
  }, []);
  return [list, setList];
}
const METHODS: Record<string, string> = {
  GET: "text-[#7bb0f5]",
  POST: "text-[#7ddb9d]",
  PATCH: "text-[#f3c971]",
  PUT: "text-[#f3c971]",
  DELETE: "text-[#ff9da1]",
};
export function Result({ e }: { e: Entry }) {
  const [text, color] =
    e.kind === "rest"
      ? [
          e.status ? String(e.status) : "No answer",
          isBad(e) ? "bg-destructive/20 text-[#ff9da1]" : "bg-[#45a366]/20 text-[#7ddb9d]",
        ]
      : e.kind === "gateway"
        ? ["Connection", "bg-secondary text-muted-foreground"]
        : e.skipped
          ? ["Not sent", "bg-[#f0b232]/15 text-[#f3c971]"]
          : e.waiting
            ? ["Waits", "bg-[#f0b232]/15 text-[#f3c971]"]
            : ["Sent", "bg-[#45a366]/20 text-[#7ddb9d]"];
  return <Badge className={cn("rounded-md", color)}>{text}</Badge>;
}
export const Name = ({ e }: { e: Entry }) => (
  <span className="font-mono text-[13px]">
    {e.kind === "rest" && (
      <b className={cn("mr-2 inline-block font-semibold", METHODS[e.method!])}>{e.method}</b>
    )}
    {titleOf(e)}
  </span>
);
export const clock = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour12: false });
const Json = ({ title, value }: { title: string; value: unknown }) => {
  const text = value === undefined ? "No body" : JSON.stringify(value, null, 2);
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between">
        <h3 className="text-[13px] font-medium text-muted-foreground">{title}</h3>
        <Button variant="ghost" size="xs" onClick={() => copy(text)}>
          <Copy /> Copy
        </Button>
      </div>
      <pre className="m-0 max-h-[60vh] max-w-none overflow-auto rounded-lg border border-border bg-field p-3 font-mono text-xs/5 whitespace-pre">
        {text}
      </pre>
    </section>
  );
};

/** What bots did and received, as it happens. A click on a line opens all its data. */
export function LiveLog({ kinds, bot }: { kinds: string[]; bot?: string }) {
  const s = useStore();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [state, setState] = useState("");
  const [who, setWho] = useState("");
  const [stopped, setStopped] = useState(false);
  const [list, setList] = useLog(stopped);
  const [open, setOpen] = useState<Entry | null>(null);
  const name = (id: string | null) =>
    s.server?.users.find((u) => u.id === id)?.username ?? "Unknown";
  const shown = list.filter(
    (e) =>
      kinds.includes(e.kind) &&
      (!kind || e.kind === kind) &&
      (!(bot || who) || e.app_id === (bot || who)) &&
      (!state || (state === "bad" ? isBad(e) : !!e.skipped)) &&
      `${e.method ?? ""} ${titleOf(e)} ${e.skipped ?? ""} ${e.status ?? ""}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <div className="relative w-64 max-w-full">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input
            className="h-9 pl-9"
            placeholder="Filter, for example MESSAGE"
            aria-label="Filter"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {kinds.length > 1 && (
          <Choice
            className="h-9! w-40"
            label="Type"
            value={kind}
            onChange={setKind}
            list={options([
              ["", "All types"],
              ...(
                [
                  ["event", "Events"],
                  ["rest", "API calls"],
                  ["gateway", "Connection"],
                ] as [string, string][]
              ).filter(([k]) => kinds.includes(k)),
            ])}
          />
        )}
        <Choice
          className="h-9! w-36"
          label="Result"
          value={state}
          onChange={setState}
          list={options([
            ["", "All results"],
            ["bad", "Errors"],
            ["skipped", "Not sent"],
          ])}
        />
        {!bot && (s.server?.bots.length ?? 0) > 1 && (
          <Choice
            className="h-9! w-40"
            label="Bot"
            value={who}
            onChange={setWho}
            list={options([
              ["", "All bots"],
              ...s.server!.bots.map((b): [string, string] => [b.id, name(b.id)]),
            ])}
          />
        )}
        <span className="flex-1" />
        <Button variant="outline" onClick={() => setStopped(!stopped)}>
          {stopped ? <Play /> : <Pause />}
          {stopped ? "Continue" : "Pause"}
        </Button>
        <Button variant="outline" onClick={() => setList([])}>
          <Trash2 /> Clear
        </Button>
      </div>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-9 w-24 px-4 text-xs text-muted-foreground">Time</TableHead>
            <TableHead className="h-9 px-4 text-xs text-muted-foreground">Event or call</TableHead>
            <TableHead className="h-9 w-28 px-4 text-xs text-muted-foreground">Result</TableHead>
            {!bot && (
              <TableHead className="h-9 w-40 px-4 text-xs text-muted-foreground max-md:hidden">
                Bot
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.slice(0, 200).map((e) => (
            <TableRow
              key={e.n}
              tabIndex={0}
              className="cursor-pointer border-border"
              onClick={() => setOpen(e)}
              onKeyDown={(x) => {
                if (x.key === "Enter") {
                  setOpen(e);
                }
              }}
            >
              <TableCell className="px-4 py-2 text-xs text-muted-foreground tabular-nums">
                {clock(e.at)}
              </TableCell>
              <TableCell className="truncate px-4 py-2">
                <Name e={e} />
                {(e.skipped || e.made_up) && (
                  <small className="ml-3 text-xs text-muted-foreground">
                    {e.skipped ?? "on purpose"}
                  </small>
                )}
              </TableCell>
              <TableCell className="px-4 py-2">
                <Result e={e} />
              </TableCell>
              {!bot && (
                <TableCell className="truncate px-4 py-2 text-muted-foreground max-md:hidden">
                  {name(e.app_id)}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!shown.length && (
        <Nothing title="Nothing here yet">Start your bot, or do something in Discord.</Nothing>
      )}
      <Sheet
        open={!!open}
        onOpenChange={(on) => {
          if (!on) {
            setOpen(null);
          }
        }}
      >
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-2xl">
          {open && (
            <>
              <SheetHeader className="border-b border-border p-5">
                <SheetTitle className="pr-8 break-all">
                  <Name e={open} />
                </SheetTitle>
                <SheetDescription asChild>
                  <div className="flex flex-wrap items-center gap-3">
                    <Result e={open} />
                    {name(open.app_id)}
                    <span>{new Date(open.at).toLocaleString()}</span>
                  </div>
                </SheetDescription>
              </SheetHeader>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-5">
                {open.skipped && (
                  <p className="text-sm">The bot did not get this event. {open.skipped}</p>
                )}
                {open.kind === "event" && <Json title="Data" value={open.d} />}
                {open.kind === "rest" && (
                  <>
                    <Json title="Request" value={open.request} />
                    <Json title="Answer" value={open.response} />
                  </>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
