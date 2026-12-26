import { Database } from "bun:sqlite";

/** A Map that also writes each change to SQLite. Call set() again after you change a value. */
export class Table<T> extends Map<string, T> {
  #db: Database; #kind: string; #ready = false;
  constructor(db: Database, kind: string) {
    super();
    this.#db = db; this.#kind = kind;
    for (const r of db.query<{ id: string; json: string }, [string]>(
      "SELECT id, json FROM entity WHERE kind = ? ORDER BY rowid").all(kind)) super.set(r.id, JSON.parse(r.json));
    this.#ready = true;
  }
  override set(id: string, value: T): this {
    if (this.#ready) this.#db.query(
      "INSERT INTO entity (kind, id, json) VALUES (?1, ?2, ?3) ON CONFLICT (kind, id) DO UPDATE SET json = ?3",
    ).run(this.#kind, id, JSON.stringify(value));
    return super.set(id, value);
  }
  override delete(id: string): boolean {
    this.#db.query("DELETE FROM entity WHERE kind = ? AND id = ?").run(this.#kind, id);
    return super.delete(id);
  }
  override clear(): void {
    this.#db.query("DELETE FROM entity WHERE kind = ?").run(this.#kind);
    super.clear();
  }
}

// ponytail: all data also lives in memory. Fine for a test server; query SQLite directly if it grows past ~1M messages.
export function openDb(path: string): Database {
  const db = new Database(path, { create: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run("CREATE TABLE IF NOT EXISTS entity (kind TEXT, id TEXT, json TEXT NOT NULL, PRIMARY KEY (kind, id))");
  return db;
}
