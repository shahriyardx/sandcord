// Typing a slash command in the message box, as in Discord: the list of commands, then one field for each option.
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { interact } from "./api.ts";
import type { Option } from "./controls.tsx";
import { File as FileIcon, X } from "./icons.tsx";
import {
  type Any,
  choicesFor,
  packOptions,
  readFiles,
  type Slash,
  send,
  slashes,
} from "./interact.tsx";
import { type Command, channelOf, get, guildOf, nameOf, set, useStore } from "./store.ts";
import { Avatar } from "./ui.tsx";

/** The commands that fit the text. With only "/" each bot has its own part. */
export function findSlashes(commands: Command[], text: string): Slash[] {
  const q = text.slice(1).trimEnd().toLowerCase();
  const all = slashes(commands);
  const starts = (x: Slash) => Number(!x.name.startsWith(q));
  const bot = (x: Slash) =>
    commands.findIndex((c) => c.application_id === x.command.application_id);
  return all
    .filter((x) => x.name.includes(q))
    .sort((a, b) => (q ? starts(a) - starts(b) : bot(a) - bot(b)) || a.name.localeCompare(b.name));
}

/** Options where only a line of the list is a good value. */
const LISTED: Record<number, string> = {
  5: "boolean",
  6: "user",
  7: "channel",
  8: "role",
  9: "mentionable",
};
const listed = (o: Any) => !!LISTED[o.type] || !!o.choices?.length;
/** What is wrong with a value, or null. `chosen` is true when it comes from the list. */
export function problem(o: Any, v: string, chosen: boolean): string | null {
  if (!v) {
    return o.required ? "This option is required. Specify a value." : null;
  }
  if (chosen) {
    return null;
  }
  if (listed(o)) {
    return `Input a valid ${LISTED[o.type] ?? "choice"}.`;
  }
  if (o.type === 3) {
    return v.length < (o.min_length ?? 0)
      ? `Input at least ${o.min_length} characters.`
      : v.length > (o.max_length ?? 6000)
        ? `Input at most ${o.max_length ?? 6000} characters.`
        : null;
  }
  if (o.type !== 4 && o.type !== 10) {
    return null;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || !v.trim() || (o.type === 4 && !Number.isInteger(n))) {
    return `Input a valid ${o.type === 4 ? "integer" : "number"}.`;
  }
  return n < (o.min_value ?? -Infinity)
    ? `Input a number that is at least ${o.min_value}.`
    : n > (o.max_value ?? Infinity)
      ? `Input a number that is at most ${o.max_value}.`
      : null;
}

export function CommandList({
  list,
  text,
  pick,
  setPick,
  take,
}: {
  list: Slash[];
  text: string;
  pick: number;
  setPick: (n: number) => void;
  take: (s: Slash) => void;
}) {
  const box = useRef<HTMLUListElement>(null);
  const all = !text.slice(1).trim();
  const bots = [...new Map(list.map((x) => [x.command.application_id, x.command.bot])).values()];
  useEffect(() => {
    box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [pick]);
  return (
    <div className="hints commands">
      {all && bots.length > 1 && (
        <nav aria-label="Apps">
          {bots.map((b) => (
            <button
              key={b.id}
              title={b.username}
              aria-label={b.username}
              onMouseDown={(e) => {
                e.preventDefault();
                box.current?.querySelector(`[data-app="${b.id}"]`)?.scrollIntoView();
              }}
            >
              <Avatar user={b} size={32} />
            </button>
          ))}
        </nav>
      )}
      <ul role="listbox" aria-label="Commands" ref={box}>
        {!all && (
          <li role="presentation" className="head">
            Commands matching <b>{text.trimEnd()}</b>
          </li>
        )}
        {list.map((x, i) => (
          <Line
            key={`${x.name}${x.command.id}`}
            x={x}
            on={i === pick}
            head={all && list[i - 1]?.command.application_id !== x.command.application_id}
            over={() => i !== pick && setPick(i)}
            take={() => take(x)}
          />
        ))}
      </ul>
    </div>
  );
}
function Line({
  x,
  on,
  head,
  over,
  take,
}: {
  x: Slash;
  on: boolean;
  head: boolean;
  over: () => void;
  take: () => void;
}) {
  return (
    <>
      {head && (
        <li role="presentation" className="head" data-app={x.command.application_id}>
          <Avatar user={x.command.bot} size={16} /> {x.command.bot.username}
        </li>
      )}
      <li
        role="option"
        aria-selected={on}
        onMouseMove={over}
        onMouseDown={(e) => {
          e.preventDefault();
          take();
        }}
      >
        <Avatar user={x.command.bot} size={32} />
        <div>
          <p>
            <b>/{x.name}</b>
            {on && x.options.map((o) => <i key={o.name}>{o.name}</i>)}
          </p>
          <p>{x.description}</p>
        </div>
        <small>{x.command.bot.username}</small>
      </li>
    </>
  );
}

/** A command that the bot did not answer yet, or did not answer at all. */
export interface Run {
  id: number;
  channel: string;
  me: string;
  name: string;
  bot: Command["bot"];
  error?: string /** The message above it. */;
  after?: string;
}
let count = 0;
async function start(slash: Slash, body: Any) {
  const { me, channelId, messages } = get();
  const run: Run = {
    id: ++count,
    channel: channelId!,
    me: me!,
    name: slash.name,
    bot: slash.command.bot,
    after: messages.at(-1)?.id,
  };
  // Most bots answer at once, so a line for them would only flicker.
  const late = setTimeout(() => set({ runs: [...get().runs, run] }), 500);
  const why = await send(body);
  clearTimeout(late);
  const others = get().runs.filter((r) => r.id !== run.id);
  set({ runs: why ? [...others, { ...run, error: why }] : others });
}
/** `after` is the message above this place. The end of the list also shows the ones that have no such message. */
export function Runs({ channel, after, end }: { channel: string; after?: string; end?: boolean }) {
  const s = useStore();
  const user = s.server?.users.find((u) => u.id === s.me);
  const guild = guildOf(s);
  return (
    <>
      {s.runs
        .filter(
          (r) =>
            r.channel === channel &&
            r.me === s.me &&
            (end ? !s.messages.some((m) => m.id === r.after) : r.after === after),
        )
        .map((r) => (
          <li key={r.id}>
            <article className="message first secret">
              {user && (
                <div className="reply">
                  <Avatar user={user} size={16} />
                  <b>{nameOf(user, guild)}</b>
                  <span>
                    used <span className="mention">/{r.name}</span>
                  </span>
                </div>
              )}
              <span className="face">
                <Avatar user={r.bot} size={40} />
              </span>
              <h3>
                <span className="name">{r.bot.username}</span>
              </h3>
              {r.error ? (
                <p className="failed" role="alert">
                  {r.error}
                </p>
              ) : (
                <p className="thinking">Sending command…</p>
              )}
              {r.error && (
                <p className="only">
                  Only you can see this •{" "}
                  <button onClick={() => set({ runs: get().runs.filter((x) => x.id !== r.id) })}>
                    Dismiss message
                  </button>
                </p>
              )}
            </article>
          </li>
        ))}
    </>
  );
}

/** The message box while a person fills in a command. `close` gets the text that comes back into the box. */
export function CommandBar({ slash, close }: { slash: Slash; close: (text?: string) => void }) {
  const s = useStore();
  const { command, options } = slash;
  const [open, setOpen] = useState<string[]>(() =>
    options.filter((o) => o.required).map((o) => o.name),
  );
  // `at` is the field with the text cursor. "" is the empty end of the line, where the other options are.
  const [at, setAt] = useState(open[0] ?? "");
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Any>({});
  const [pick, setPick] = useState<number | null>(null);
  const [error, setError] = useState<{ name: string; text: string } | null>(null);
  const [found, setFound] = useState<{ list: Option[]; note: string } | null>(null);
  const fields = useRef<Record<string, HTMLInputElement | null>>({});
  const box = useRef<HTMLUListElement>(null);
  const turn = useRef(0);
  const shown = open.map((n) => options.find((o) => o.name === n)!);
  const here = options.find((o) => o.name === at);
  const typed = texts[at] ?? "";
  const chosen = values[at] !== undefined;
  const base = { app_id: command.application_id, command_id: command.id };
  /** The values as they go out: the chosen line, or the text itself. */
  const all = () =>
    Object.fromEntries(shown.map((o) => [o.name, values[o.name] ?? texts[o.name] ?? ""]));

  const go = (name: string) => {
    setAt(name);
    setPick(null);
    setTimeout(() => {
      const f = fields.current[name];
      f?.focus();
      if (f?.type === "text") {
        f.setSelectionRange(f.value.length, f.value.length);
      }
    });
  };
  useEffect(() => go(at), []);

  // The bot gives the lines of an autocomplete option.
  useEffect(() => {
    if (!here?.autocomplete || chosen) {
      return;
    }
    const mine = ++turn.current;
    const t = setTimeout(async () => {
      const say = (list: Option[], note: string) => {
        if (mine === turn.current) {
          setFound({ list, note });
          setPick(null);
        }
      };
      try {
        const r = await interact({
          user_id: get().me,
          channel_id: get().channelId,
          ...base,
          type: 4,
          options: packOptions(slash, all(), at),
        });
        say(
          (r.choices ?? []).map((c: Any) => ({ value: String(c.value), label: c.name })),
          r.result === "failed" ? "Loading options failed" : "No options match your search",
        );
      } catch (e) {
        say([], (e as Error).message);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [at, typed, chosen]);
  useEffect(() => setFound(null), [at]);

  const rest = options.filter((o) => !open.includes(o.name));
  const kinds: Record<number, number> = { 6: 5, 7: 8, 8: 6, 9: 7 };
  const lines: Option[] = !here
    ? rest.map((o) => ({ value: o.name, label: o.name, note: o.description }))
    : here.autocomplete
      ? (found?.list ?? [])
      : here.choices?.length
        ? here.choices.map((c: Any) => ({ value: String(c.value), label: c.name }))
        : here.type === 5
          ? [
              { value: "true", label: "True" },
              { value: "false", label: "False" },
            ]
          : kinds[here.type]
            ? choicesFor(kinds[here.type]!, here, guildOf(s), channelOf(s))
            : [];
  const q = typed.replace(/^[@#]/, "").toLowerCase();
  const list = (
    here?.autocomplete || chosen
      ? lines
      : lines.filter((x) => `${x.label} ${here ? (x.note ?? "") : ""}`.toLowerCase().includes(q))
  ).slice(0, 50);
  // At the end of the line, Enter sends the command, so no line is marked there until the person looks for one.
  const mark = pick ?? ((here && !chosen) || (!here && typed) ? 0 : -1);
  useEffect(() => {
    box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [mark]);

  const type = (name: string, text: string) => {
    setTexts({ ...texts, [name]: text });
    setValues(({ [name]: _, ...others }) => others);
    setPick(null);
    if (error?.name === name) {
      setError(null);
    }
  };
  const after = (name: string) => {
    const i = open.indexOf(name);
    return open.slice(i + 1).find((n) => !values[n] && !texts[n] && !files[n]) ?? "";
  };
  const choose = (x: Option) => {
    if (!here) {
      setTexts({ ...texts, "": "" });
      setOpen([...open, x.value]);
      return go(x.value);
    }
    setTexts({ ...texts, [at]: x.label });
    setValues({ ...values, [at]: x.value });
    setError(null);
    go(after(at));
  };
  const remove = (name: string) => {
    const i = open.indexOf(name);
    const o = options.find((x) => x.name === name)!;
    if (!o.required) {
      setOpen(open.filter((n) => n !== name));
      setTexts(({ [name]: _, ...t }) => t);
      setValues(({ [name]: _, ...v }) => v);
      setFiles(({ [name]: _, ...f }: Any) => f);
      return go(open[i - 1] ?? "");
    }
    if (i > 0) {
      go(open[i - 1]!);
    } else {
      close(`/${slash.name}`);
    }
  };
  const run = () => {
    for (const o of shown) {
      const text =
        o.type === 11
          ? o.required && !files[o.name]
            ? "This option is required. Specify a value."
            : null
          : problem(o, values[o.name] ?? texts[o.name] ?? "", values[o.name] !== undefined);
      if (text) {
        setError({ name: o.name, text });
        return go(o.name);
      }
    }
    void start(slash, {
      ...base,
      type: 2,
      options: packOptions(slash, all()),
      files: Object.fromEntries(Object.entries(files).filter(([n]) => open.includes(n))),
    });
    close();
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    const f = e.currentTarget;
    const i = at ? open.indexOf(at) : open.length;
    const start = f.type !== "text" || (!f.selectionStart && !f.selectionEnd);
    const end = f.type !== "text" || f.selectionStart === f.value.length;
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.nativeEvent.isComposing) {
      return;
    }
    if (e.key === "Escape") {
      stop();
      return close();
    }
    if (list.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      stop();
      return setPick(
        e.key === "ArrowDown" ? (mark + 1) % list.length : mark <= 0 ? list.length - 1 : mark - 1,
      );
    }
    if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
      if (e.key === "Tab" && !here && !list.length) {
        return;
      }
      stop();
      if (
        list.length &&
        ((mark >= 0 && (!chosen || pick !== null)) || (!here && e.key === "Tab"))
      ) {
        return choose(list[Math.max(0, mark)]!);
      }
      return e.key === "Enter" ? run() : go(open[i + 1] ?? "");
    }
    if (e.key === "Tab" && i > 0) {
      stop();
      return go(open[i - 1]!);
    }
    if (e.key === "Backspace" && start && !typed) {
      stop();
      return at ? remove(at) : open.length ? go(open.at(-1)!) : close(`/${slash.name}`);
    }
    if (e.key === "ArrowLeft" && start && i > 0) {
      stop();
      return go(open[i - 1]!);
    }
    if (e.key === "ArrowRight" && end && at) {
      stop();
      go(open[i + 1] ?? "");
    }
  };
  const wrong = error?.name === at ? error.text : null;
  return (
    <>
      {(here || list.length > 0) && (
        <div className="hints options">
          <header>
            {here ? (
              <>
                <b>{here.name}</b>{" "}
                <span className={wrong ? "failed" : ""} role={wrong ? "alert" : undefined}>
                  {wrong ?? here.description}
                </span>
              </>
            ) : (
              <b>Options</b>
            )}
          </header>
          {list.length > 0 ? (
            <ul role="listbox" ref={box} aria-label={here?.name ?? "Options"}>
              {list.map((x, i) => (
                <li
                  key={x.value}
                  role="option"
                  aria-selected={i === mark}
                  onMouseMove={() => i !== mark && setPick(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(x);
                  }}
                >
                  {x.icon}
                  {x.label}
                  {x.note && <small>{x.note}</small>}
                </li>
              ))}
            </ul>
          ) : (
            here &&
            (here.autocomplete || listed(here)) && (
              <p>
                {here.autocomplete && !found
                  ? "Loading options…"
                  : found?.note || "No options match your search"}
              </p>
            )
          )}
        </div>
      )}
      <div
        className="write command"
        role="group"
        aria-label={`/${slash.name}`}
        onMouseDown={(e) => {
          if (!(e.target as HTMLElement).closest("input, button, label")) {
            e.preventDefault();
            go("");
          }
        }}
      >
        <span className="app">
          <Avatar user={command.bot} size={24} />
        </span>
        <div className="line">
          <b>/{slash.name}</b>
          {shown.map((o) => (
            <label
              key={o.name}
              className={`${at === o.name ? "option on" : "option"}${error?.name === o.name ? " bad" : ""}`}
            >
              <span>{o.name}</span>
              {o.type === 11 ? (
                <span className="pick">
                  <FileIcon size={16} /> {files[o.name]?.filename ?? "Choose a file"}
                  <input
                    type="file"
                    aria-label={o.name}
                    ref={(x) => {
                      fields.current[o.name] = x;
                    }}
                    onFocus={() => setAt(o.name)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" || files[o.name]) {
                        keys(e);
                      }
                    }}
                    onChange={async (e) => {
                      const [f] = await readFiles(e.target.files);
                      if (f) {
                        setFiles((old: Any) => ({ ...old, [o.name]: f }));
                        setError(null);
                        go(after(o.name));
                      }
                    }}
                  />
                </span>
              ) : (
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={o.name}
                  aria-invalid={error?.name === o.name}
                  size={Math.max(1, (texts[o.name] ?? "").length)}
                  ref={(x) => {
                    fields.current[o.name] = x;
                  }}
                  value={texts[o.name] ?? ""}
                  onFocus={() => {
                    if (at !== o.name) {
                      setAt(o.name);
                      setPick(null);
                    }
                  }}
                  onChange={(e) => type(o.name, e.target.value)}
                  onKeyDown={keys}
                />
              )}
            </label>
          ))}
          <input
            className="end"
            type="text"
            autoComplete="off"
            aria-label={
              rest.length ? "Add an option, or press Enter to send" : "Press Enter to send"
            }
            placeholder={rest.length && at ? `+${rest.length} optional` : ""}
            ref={(x) => {
              fields.current[""] = x;
            }}
            value={texts[""] ?? ""}
            onFocus={() => {
              if (at) {
                setAt("");
                setPick(null);
              }
            }}
            onChange={(e) => type("", rest.length ? e.target.value : "")}
            onKeyDown={keys}
          />
        </div>
        <button
          className="icon"
          aria-label="Cancel the command"
          title="Cancel the command"
          onClick={() => close()}
        >
          <X size={20} />
        </button>
      </div>
    </>
  );
}
