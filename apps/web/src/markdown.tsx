// Discord's text format. It makes React nodes only, never HTML text, so a message cannot run code.
import { type ReactNode, useState } from "react";
import { openChannel } from "./api.ts";
import { EmojiImg } from "./extras.tsx";
import { get, guildOf, hex, nameOf } from "./store.ts";

const link = (url: string, label: ReactNode, key: number) => (
  <a key={key} href={url} target="_blank" rel="noreferrer noopener">
    {label}
  </a>
);

function Spoiler({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className={open ? "spoiler open" : "spoiler"}
      role="button"
      tabIndex={0}
      aria-label={open ? undefined : "Spoiler. Press to show."}
      onClick={() => setOpen(true)}
      onKeyDown={(e) => e.key === "Enter" && setOpen(true)}
    >
      {children}
    </span>
  );
}

export function time(ms: number, style = "f"): string {
  const d = new Date(ms);
  if (style === "R") {
    const s = Math.round((ms - Date.now()) / 1000);
    const f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    for (const [unit, n] of [
      ["year", 31536000],
      ["month", 2592000],
      ["day", 86400],
      ["hour", 3600],
      ["minute", 60],
    ] as const) {
      if (Math.abs(s) >= n) {
        return f.format(Math.round(s / n), unit);
      }
    }
    return f.format(s, "second");
  }
  const o: Record<string, Intl.DateTimeFormatOptions> = {
    t: { timeStyle: "short" },
    T: { timeStyle: "medium" },
    d: { dateStyle: "short" },
    D: { dateStyle: "long" },
    f: { dateStyle: "long", timeStyle: "short" },
    F: { dateStyle: "full", timeStyle: "short" },
  };
  return new Intl.DateTimeFormat(undefined, o[style] ?? o.f).format(d);
}

function mention(kind: string, id: string, key: number): ReactNode {
  const s = get();
  const g = guildOf(s);
  if (kind === "#") {
    const c = g?.channels.find((x) => x.id === id) ?? g?.threads.find((x) => x.id === id);
    return (
      <button key={key} className="mention" onClick={() => c && void openChannel(c.id)}>
        #{c?.name ?? "unknown"}
      </button>
    );
  }
  if (kind === "@&") {
    const r = g?.roles.find((x) => x.id === id);
    return (
      <span
        key={key}
        className="mention"
        style={r?.color ? { color: hex(r.color), background: `${hex(r.color)}22` } : undefined}
      >
        @{r?.name ?? "unknown-role"}
      </span>
    );
  }
  const u = s.server?.users.find((x) => x.id === id);
  return (
    <span key={key} className="mention">
      @{u ? nameOf(u, g) : "unknown-user"}
    </span>
  );
}

type Rule = [
  RegExp,
  (m: RegExpExecArray, inner: (t: string) => ReactNode, key: number) => ReactNode,
];
const RULES: Rule[] = [
  [/^\\([^\sA-Za-z0-9])/, (m) => m[1]],
  [/^``(.+?)``(?!`)/s, (m, _i, k) => <code key={k}>{m[1]}</code>],
  [/^`([^`]+)`/, (m, _i, k) => <code key={k}>{m[1]}</code>],
  [
    /^\*\*\*(.+?)\*\*\*/s,
    (m, i, k) => (
      <strong key={k}>
        <em>{i(m[1]!)}</em>
      </strong>
    ),
  ],
  [/^\*\*(.+?)\*\*(?!\*)/s, (m, i, k) => <strong key={k}>{i(m[1]!)}</strong>],
  [/^__(.+?)__(?!_)/s, (m, i, k) => <u key={k}>{i(m[1]!)}</u>],
  [/^\*(?!\s)(.+?)(?<!\s)\*(?!\*)/s, (m, i, k) => <em key={k}>{i(m[1]!)}</em>],
  [/^_(?!\s)(.+?)_(?![\w_])/s, (m, i, k) => <em key={k}>{i(m[1]!)}</em>],
  [/^~~(.+?)~~/s, (m, i, k) => <s key={k}>{i(m[1]!)}</s>],
  [/^\|\|(.+?)\|\|/s, (m, i, k) => <Spoiler key={k}>{i(m[1]!)}</Spoiler>],
  [/^<(@&|@!?|#)(\d{17,20})>/, (m, _i, k) => mention(m[1]!, m[2]!, k)],
  [
    /^@(everyone|here)\b/,
    (m, _i, k) => (
      <span key={k} className="mention">
        {m[0]}
      </span>
    ),
  ],
  [
    /^<t:(-?\d{1,13})(?::([tTdDfFR]))?>/,
    (m, _i, k) =>
      Math.abs(Number(m[1])) > 8.64e12 ? (
        m[0]
      ) : (
        <time key={k} className="stamp" title={time(Number(m[1]) * 1000, "F")}>
          {time(Number(m[1]) * 1000, m[2])}
        </time>
      ),
  ],
  [
    /^<\/([^:>]+):\d+>/,
    (m, _i, k) => (
      <span key={k} className="mention">
        /{m[1]}
      </span>
    ),
  ],
  [
    /^<a?:(\w+):(\d+)>/,
    (m, _i, k) => (
      <EmojiImg key={k} e={{ id: m[2], name: m[1], animated: m[0][1] === "a" }} size={22} />
    ),
  ],
  [/^\[([^\]]+)\]\(<?(https?:\/\/[^\s)>]+)>?\)/, (m, i, k) => link(m[2]!, i(m[1]!), k)],
  [/^<(https?:\/\/[^\s>]+)>/, (m, _i, k) => link(m[1]!, m[1], k)],
  [/^https?:\/\/[^\s<]+[^\s<.,:;"')\]!?*_~|]/, (m, _i, k) => link(m[0], m[0], k)],
];

// Marks inside marks stop at 10 levels, so hard text cannot freeze the page.
function inline(text: string, depth = 0): ReactNode[] {
  if (depth > 10) {
    return [text];
  }
  const out: ReactNode[] = [];
  let plain = "";
  let key = 0;
  const flush = () => {
    if (plain) {
      out.push(plain);
    }
    plain = "";
  };
  for (let i = 0; i < text.length; ) {
    const before = text[i - 1] ?? " ";
    const rest = text.slice(i);
    const hit =
      /[\\`*_~|<@[h]/.test(text[i]!) &&
      RULES.map(([re, make]) => ({ m: re.exec(rest), make, re })).find(
        (x) => x.m && !(x.re.source.startsWith("^_(") && /\w/.test(before)),
      );
    if (hit && hit.m) {
      flush();
      out.push(hit.make(hit.m, (t) => inline(t, depth + 1), key++));
      i += hit.m[0].length;
    } else {
      plain += text[i];
      i++;
    }
  }
  flush();
  return out;
}

const EMOJI_ONLY =
  /^(?:\s*(?:\p{RI}{2}|\p{Emoji}\uFE0F?\u20E3|\p{Extended_Pictographic}\p{EMod}?(?:\u200D\p{Extended_Pictographic}\p{EMod}?|\uFE0F)*)){1,27}\s*$/u;

export function Markdown({ text, small = false }: { text: string; small?: boolean }) {
  if (!small && EMOJI_ONLY.test(text)) {
    return <span className="jumbo">{text}</span>;
  }
  if (!small && /^(?:\s*<a?:\w+:\d+>){1,27}\s*$/.test(text)) {
    return <span className="jumbo">{inline(text)}</span>;
  }
  const out: ReactNode[] = [];
  const parts = text.split(/```(?:([\w+-]+)\n)?\n?([\s\S]+?)\n?```/g);
  for (let i = 0; i < parts.length; i += 3) {
    lines(parts[i]!, out, i * 10000);
    if (parts[i + 2] !== undefined) {
      out.push(
        <pre key={`code${i}`}>
          <code>{parts[i + 2]}</code>
        </pre>,
      );
    }
  }
  return <>{out}</>;
}

function lines(text: string, out: ReactNode[], base: number): void {
  const all = text.split("\n");
  let plain: string[] = [];
  const flush = () => {
    if (plain.length && plain.join("")) {
      out.push(<span key={`p${base}-${out.length}`}>{inline(plain.join("\n"))}</span>);
    }
    plain = [];
  };
  for (let i = 0; i < all.length; i++) {
    const line = all[i]!;
    const key = `l${base}-${i}`;
    const head = /^(#{1,3}) (.+)$/.exec(line);
    const sub = /^-# (.+)$/.exec(line);
    if (head) {
      flush();
      const H = `h${head[1]!.length}` as "h1";
      out.push(<H key={key}>{inline(head[2]!)}</H>);
    } else if (sub) {
      flush();
      out.push(
        <small key={key} className="subtext">
          {inline(sub[1]!)}
        </small>,
      );
    } else if (line.startsWith(">>> ")) {
      flush();
      out.push(
        <blockquote key={key}>
          {inline([line.slice(4), ...all.slice(i + 1)].join("\n"))}
        </blockquote>,
      );
      return;
    } else if (line.startsWith("> ")) {
      flush();
      const quote = [line.slice(2)];
      while (all[i + 1]?.startsWith("> ")) {
        quote.push(all[++i]!.slice(2));
      }
      out.push(<blockquote key={key}>{inline(quote.join("\n"))}</blockquote>);
    } else if (/^\s*([-*]|\d+\.) \S/.test(line)) {
      flush();
      const items = [line];
      while (/^\s*([-*]|\d+\.) \S/.test(all[i + 1] ?? "")) {
        items.push(all[++i]!);
      }
      const number = /^\s*(\d+)\./.exec(line);
      const list = items.map((x, n) => (
        <li key={n} style={{ marginLeft: Math.min(4, /^\s*/.exec(x)![0].length) * 8 }}>
          {inline(x.replace(/^\s*([-*]|\d+\.) /, ""))}
        </li>
      ));
      out.push(
        number ? (
          <ol key={key} start={Number(number[1])}>
            {list}
          </ol>
        ) : (
          <ul key={key}>{list}</ul>
        ),
      );
    } else {
      plain.push(line);
    }
  }
  flush();
}
