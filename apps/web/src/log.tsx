import { Pause, Play, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { onLive, read } from "./api.ts";
import { useStore } from "./store.ts";

type Entry = { n: number; at: string; kind: string; app_id: string | null; t?: string; d?: unknown; skipped?: string; waiting?: boolean; text?: string; method?: string; path?: string; status?: number; request?: unknown; response?: unknown };
let count = 0;

/** What bots did and received, as it happens. */
export function LiveLog({ kinds, bot }: { kinds: string[]; bot?: string }) {
  const s = useStore(), [list, setList] = useState<Entry[]>([]), [q, setQ] = useState(""), [stopped, setStopped] = useState(false), hold = useRef(stopped);
  hold.current = stopped;
  useEffect(() => {
    void read("log").then((all: Entry[]) => setList(all.map((e) => ({ ...e, n: ++count })).reverse()));
    return onLive((e) => { if (e.type === "log" && !hold.current) setList((old) => [{ ...e, n: ++count }, ...old].slice(0, 500)); });
  }, []);
  const name = (id: string | null) => s.server?.users.find((u) => u.id === id)?.username ?? "unknown bot";
  const title = (e: Entry) => (e.kind === "rest" ? `${e.method} ${e.path}` : e.kind === "event" ? e.t! : e.text!);
  const shown = list.filter((e) => kinds.includes(e.kind) && (!bot || e.app_id === bot) && `${title(e)} ${name(e.app_id)} ${e.skipped ?? ""} ${e.status ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="log">
      <div className="row"><input placeholder="Filter, for example MESSAGE or 403" aria-label="Filter" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="button gray" onClick={() => setStopped(!stopped)}>{stopped ? <Play size={16} /> : <Pause size={16} />}{stopped ? "Continue" : "Pause"}</button>
        <button className="button gray" onClick={() => setList([])}><Trash2 size={16} /> Clear</button></div>
      {shown.length === 0 && <p>Nothing here yet. Start your bot, or do something in Discord.</p>}
      {shown.map((e) => {
        const bad = (e.status ?? 0) >= 400, state = e.kind === "rest" ? String(e.status) : e.skipped ? "not sent" : e.waiting ? "waits for the bot" : e.kind === "event" ? "sent" : "";
        return (
          <details key={e.n}><summary><time>{new Date(e.at).toLocaleTimeString()}</time><b>{title(e)}</b><span className={bad ? "pill bad" : e.skipped || e.waiting ? "pill warn" : "pill"}>{state}</span><small>{name(e.app_id)}{e.skipped && `: ${e.skipped}`}</small></summary>
            {e.kind === "event" && <pre>{JSON.stringify(e.d, null, 2)}</pre>}
            {e.kind === "rest" && <><h4>Request</h4><pre>{JSON.stringify(e.request ?? {}, null, 2)}</pre><h4>Answer</h4><pre>{e.response === undefined ? "No body" : JSON.stringify(e.response, null, 2)}</pre></>}
          </details>);
      })}
    </div>
  );
}
