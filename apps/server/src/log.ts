import type { ID } from "./types.ts";

export type LogEntry =
  | {
      kind: "event";
      at: string;
      app_id: ID;
      t: string;
      d: unknown;
      skipped?: string /** The bot is away and gets this when it comes back. */;
      waiting?: boolean;
    }
  | { kind: "gateway"; at: string; app_id: ID | null; text: string }
  | {
      kind: "rest";
      at: string;
      app_id: ID | null;
      method: string;
      path: string /** 0 is no answer. */;
      status: number /** A failure on purpose, see faults.ts. */;
      made_up?: true;
      request?: unknown;
      response?: unknown;
    };
type NewEntry = LogEntry extends infer E ? (E extends LogEntry ? Omit<E, "at"> : never) : never;

/** The last 500 things that bots did or received. Never put a token in here. */
export class Log {
  entries: LogEntry[] = [];
  #listeners = new Set<(e: LogEntry) => void>();
  add(e: NewEntry): void {
    if (e.kind === "event" && e.d && typeof e.d === "object" && "token" in e.d) {
      e = { ...e, d: { ...e.d, token: "(hidden)" } };
    }
    const entry = { at: new Date().toISOString(), ...e } as LogEntry;
    this.entries.push(entry);
    if (this.entries.length > 500) {
      this.entries.shift();
    }
    for (const fn of this.#listeners) {
      fn(entry);
    }
  }
  onEntry(fn: (e: LogEntry) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }
}
