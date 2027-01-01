// The commands that control a running sandcord: for people, scripts and AI agents. They use its web API.
import { basename } from "node:path";
import { flat } from "./components.ts";
import { readServer, servers as serversOf, tokenFrom } from "./discord.ts";
import { Stop } from "./stop.ts";

type Any = Record<string, any>;

export const FLAGS = {
  as: { type: "string" },
  channel: { type: "string", short: "c" },
  server: { type: "string", short: "s" },
  url: { type: "string" },
  json: { type: "boolean" },
  wait: { type: "boolean", short: "w" },
  timeout: { type: "string" },
  expect: { type: "string" },
  message: { type: "string", short: "m" },
  reply: { type: "string" },
  file: { type: "string", multiple: true },
  target: { type: "string" },
  reason: { type: "string" },
  limit: { type: "string" },
  bot: { type: "string" },
  errors: { type: "boolean" },
  follow: { type: "boolean", short: "f" },
  remove: { type: "boolean" },
  times: { type: "string" },
  for: { type: "string" },
  "retry-after": { type: "string" },
  code: { type: "string" },
  replace: { type: "boolean" },
} as const;

export const HELP = `Look:
  status                             Servers, people and bots. --wait waits until sandcord (and --bot) is there
  messages [#channel]                The last messages
  commands [#channel]                The bot commands that a person can use, with their options
  log [--errors] [--bot name]        What the bots sent and got. -f stays and shows new lines

Act as a person (--as name):
  send <#channel|@person> <text>     Write. @names, #channels and :emoji: work. --reply last, --file path
  run </command> [option:value ...]  Use a slash command. --target for a command on a person or a message
  click <button or menu> [value ...] Press a button, or choose in a menu
  submit [field:value ...]           Send the form that the bot opened
  react <emoji>                      On the last message. --remove takes it back

Change the server:
  join [name]     leave <name>       fill <count>
  kick <name>     ban <name>         unban <name>       timeout <name> <minutes>
  role <name> <role> [--remove]      nick <name> [new nickname]
  boost <name> [count]               How many boosts a person gives. Default 1. 0 ends it
  bot <name>                         Make a bot and print its token
  clone [server id or name]          Copy a real server that your bot is in: roles, channels, permissions, members
                                     It only reads. It takes the token from DISCORD_TOKEN, or asks. --replace makes a new copy
  api <METHOD> <path> [json]         Everything else. With --as it uses Discord's API as that person

Make Discord fail:
  fail <what> [METHOD] [/path]       The next request of a bot gets an error like 500, 403 or 429. Or: slow <seconds>, lost
                                     In a path, * is any part: /channels/*/messages. See how a bot asks: sandcord log
  fail                               What fails now. fail stop [number] ends it
  outage [seconds]                   The server is not available. outage stop ends it

Flags:
      --as <name>        Who does it. Default: the first person for messages, the admin for the server
  -c, --channel <name>   Where. Default: the first text channel
  -m, --message <id>     Which message, or "last"
  -s, --server <name>    Which server. Default: the first one
  -w, --wait             Wait for what the bot does, and show it. run, click and submit always wait
      --expect <text>    Fail if the bot does not write this text
      --timeout <sec>    How long to wait. Default 5
      --times <n|all>    With fail: how many requests. Default 1
      --for <sec>        With fail: how long. Then it is for all requests in this time
      --retry-after <s>  With fail 429: how long the bot must wait. --code: the error code of Discord
      --bot <name>       With fail and log: only this bot
      --json             Output for programs
      --url <address>    Default: SANDCORD_URL, or http://127.0.0.1:4500

Exit code: 0 is good, 1 is an error, 2 means that the bot did not answer, or not with --expect.`;

const isId = (x: string) => /^\d{17,20}$/.test(x);
const low = (x: unknown) => String(x ?? "").toLowerCase();
const born = (ms: number) => (BigInt(ms - 1420070400000) << 22n).toString();
const sleep = (ms: number) => new Promise((f) => setTimeout(f, ms));
const pair = (x: string): [string, string] => {
  const i = x.indexOf(":");
  if (i < 1) {
    throw new Stop(`"${x}" must have the form name:value.`);
  }
  return [x.slice(0, i).trim(), x.slice(i + 1)];
};
const readFile = async (path: string) => {
  const f = Bun.file(path);
  if (!(await f.exists())) {
    throw new Stop(`There is no file ${path}.`);
  }
  return new File([await f.arrayBuffer()], basename(path), { type: f.type });
};
const dataUri = async (path: string) => {
  const f = await readFile(path);
  return {
    filename: f.name,
    data: `data:${f.type.split(";")[0]};base64,${Buffer.from(await f.arrayBuffer()).toString("base64")}`,
  };
};
const SELECT: Record<number, string> = { 3: "text", 5: "user", 6: "role", 7: "any", 8: "channel" };
const OPTION = [
  "",
  "",
  "",
  "text",
  "number",
  "true|false",
  "user",
  "channel",
  "role",
  "user or role",
  "number",
  "file",
];

/** The token of the real bot. It goes only to Discord: sandcord does not see or keep it. */
async function botToken(): Promise<string> {
  const given = tokenFrom();
  if (given) {
    return given;
  }
  if (!process.stdin.isTTY) {
    throw new Stop("Put the token of your bot in the environment as DISCORD_TOKEN.");
  }
  process.stderr.write("Token of your bot (it does not show): ");
  process.stdin.setRawMode(true);
  let text = "";
  try {
    for await (const part of process.stdin) {
      for (const key of String(part)) {
        if (key === "\u0003") {
          throw new Stop("Stopped.");
        }
        if (key === "\r" || key === "\n") {
          if (tokenFrom(text)) {
            return tokenFrom(text);
          }
          throw new Stop("There is no token.");
        }
        text = key === "\u007f" ? text.slice(0, -1) : text + key;
      }
    }
    throw new Stop("There is no token.");
  } finally {
    process.stdin.setRawMode(false);
    process.stderr.write("\n");
  }
}

export async function command(
  name: string,
  words: string[],
  flags: Any,
  print: (text: string) => void,
): Promise<number> {
  const given = new URL(
    flags.url ??
      process.env.SANDCORD_URL ??
      `http://127.0.0.1:${flags.port ?? process.env.SANDCORD_PORT ?? 4500}`,
  );
  const base = given.origin;
  // Bots have the password in the address, so the same address works here.
  const password =
    flags.password ??
    process.env.SANDCORD_PASSWORD ??
    decodeURIComponent(given.pathname.slice(1).replace(/\/$/, ""));
  const headers: Record<string, string> = password
    ? { authorization: `Basic ${Buffer.from(`sandcord:${password}`).toString("base64")}` }
    : {};
  const seconds = Number(flags.timeout ?? (name === "status" ? 30 : 5));
  if (!(seconds >= 0)) {
    throw new Stop("--timeout must be a number of seconds.");
  }

  async function call(
    method: string,
    path: string,
    body?: unknown,
    files: File[] = [],
  ): Promise<any> {
    let init: RequestInit = { method, headers };
    if (files.length) {
      const form = new FormData();
      form.set("payload_json", JSON.stringify(body ?? {}));
      files.forEach((f, i) => form.set(`files[${i}]`, f));
      init.body = form;
    } else if (body !== undefined) {
      init = {
        method,
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(body),
      };
    }
    if (flags.reason) {
      init.headers = { ...init.headers, "x-audit-log-reason": encodeURIComponent(flags.reason) };
    }
    const r = await fetch(`${base}/sandcord${path}`, init).catch(() => {
      throw new Stop(`sandcord is not running at ${base}. Start it: sandcord start`);
    });
    const text = await r.text();
    if (r.status === 401) {
      throw new Stop("This sandcord has a password. Give it with --password or SANDCORD_PASSWORD.");
    }
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      throw new Stop(`${base} is not a sandcord.`);
    }
    if (r.ok) {
      return json;
    }
    const why: string[] = [];
    const walk = (e: any, at: string) => {
      if (Array.isArray(e?._errors)) {
        why.push(`${at ? `${at}: ` : ""}${e._errors[0].message}`);
      } else if (e && typeof e === "object") {
        for (const k of Object.keys(e)) {
          walk(e[k], at ? `${at}.${k}` : k);
        }
      }
    };
    walk(json?.errors, "");
    throw new Stop(
      `${why.join("\n") || json?.message || "Error"} (${r.status}${json?.code ? `, code ${json.code}` : ""})`,
    );
  }

  // ---- Names in place of long numbers ----
  let state: Any = {};
  const load = async () => {
    state = await call("GET", "/state");
  };
  const pick = <T>(what: string, list: T[], wanted: string, names: (x: T) => unknown[]): T => {
    const want = low(wanted);
    const hit =
      list.find((x) => names(x).some((n) => n === wanted)) ??
      list.find((x) => names(x).some((n) => low(n) === want));
    if (!hit) {
      const all = list
        .map((x) => names(x)[1] ?? names(x)[0])
        .slice(0, 15)
        .join(", ");
      throw new Stop(
        `There is no ${what} "${wanted}".${all ? ` There is: ${all}${list.length > 15 ? ", …" : ""}` : ""}`,
      );
    }
    return hit;
  };
  const bare = (x: string) => x.replace(/^<?[@#]&?!?/, "").replace(/>$/, "");
  const server = (): Any => {
    const g = flags.server
      ? pick("server", state.guilds, flags.server, (x: Any) => [x.id, x.name])
      : state.guilds[0];
    if (!g) {
      throw new Stop("There is no server.");
    }
    return g;
  };
  const person = (x: string): Any =>
    pick("person", state.users, bare(x), (u: Any) => [
      u.id,
      u.username,
      u.global_name,
      state.guilds.flatMap((g: Any) => g.members).find((m: Any) => m.user.id === u.id)?.nick,
    ]);
  const role = (x: string): Any =>
    pick("role", server().roles, bare(x), (r: Any) => [r.id, r.name]);
  const room = (x?: string): Any => {
    const g = server();
    const all = g.channels.filter((c: Any) => c.type !== 4);
    if (!x) {
      return (
        all.find((c: Any) => c.id === g.system_channel_id) ??
        all.find((c: Any) => c.type === 0) ??
        (() => {
          throw new Stop("This server has no text channel.");
        })()
      );
    }
    const id = bare(x);
    // Threads and direct messages are not in the list, so a number always passes.
    return isId(id)
      ? (state.guilds.flatMap((s: Any) => s.channels).find((c: Any) => c.id === id) ?? {
          id,
          name: id,
        })
      : pick("channel", all, id, (c: Any) => [c.id, c.name]);
  };
  const me = (): Any => {
    const u = flags.as ? person(flags.as) : state.users.find((x: Any) => !x.bot);
    if (!u) {
      throw new Stop("There is no person. Make one: sandcord join");
    }
    return u;
  };
  /** Who changes the server: the named person with their own rights, or the admin. */
  const actor = () => (flags.as ? person(flags.as).id : "system");
  const named = (path: string) =>
    path.replace(
      /\d{17,20}/g,
      (id) =>
        state.users.find((u: Any) => u.id === id)?.username ??
        state.guilds
          .flatMap((g: Any) => [g, ...g.channels, ...g.roles])
          .find((x: Any) => x.id === id)?.name ??
        id,
    );

  // ---- Messages, short ----
  const parts = (list: Any[]) => flat(list).filter((c) => c.type === 2 || SELECT[c.type]);
  const short = (m: Any): Any => {
    const texts = flat(m.components ?? [])
      .filter((c) => c.type === 10)
      .map((c) => c.content);
    const c = state.guilds.flatMap((g: Any) => g.channels).find((x: Any) => x.id === m.channel_id);
    return {
      id: m.id,
      channel: c ? `#${c.name}` : m.channel_id,
      author: m.author.username,
      ...(m.author.bot ? { bot: true } : {}),
      content: [m.content, ...texts].filter(Boolean).join("\n"),
      ...(m.type && ![19, 20, 23].includes(m.type) ? { type: m.type } : {}),
      ...(m.flags & 64 ? { private: true } : {}),
      ...(m.edited_timestamp ? { edited: true } : {}),
      ...(m.referenced_message ? { reply_to: m.referenced_message.id } : {}),
      ...(m.embeds.length ? { embeds: m.embeds } : {}),
      ...(m.poll
        ? {
            poll: {
              question: m.poll.question.text,
              answers: m.poll.answers.map((a: Any) => a.poll_media.text),
            },
          }
        : {}),
      ...(parts(m.components ?? []).length
        ? {
            components: parts(m.components).map((c) => ({
              ...(c.type === 2
                ? { button: c.label ?? c.emoji?.name }
                : {
                    menu: c.placeholder ?? c.custom_id,
                    ...(c.options
                      ? { options: c.options.map((o: Any) => o.label) }
                      : { of: SELECT[c.type] }),
                  }),
              ...(c.custom_id ? { id: c.custom_id } : {}),
              ...(c.url ? { url: c.url } : {}),
              ...(c.disabled ? { disabled: true } : {}),
            })),
          }
        : {}),
      ...(m.attachments.length ? { files: m.attachments.map((a: Any) => a.filename) } : {}),
      ...(m.reactions.length
        ? { reactions: Object.fromEntries(m.reactions.map((r: Any) => [r.emoji.name, r.count])) }
        : {}),
    };
  };
  const NOTE: Record<number, string> = {
    6: "pinned a message",
    7: "joined the server",
    8: "boosted the server",
    9: "boosted the server to level 1",
    10: "boosted the server to level 2",
    11: "boosted the server to level 3",
    18: "started a thread:",
  };
  const lines = (m: Any): string =>
    [
      `${m.channel} ${m.author}${m.bot ? " [bot]" : ""}${m.private ? " (private)" : ""}: ${[NOTE[m.type], m.content].filter(Boolean).join(" ")}${m.edited ? " (edited)" : ""}`,
      ...(m.embeds ?? []).flatMap((e: Any) =>
        [
          e.title && `| ${e.title}`,
          e.description && `| ${e.description.replaceAll("\n", "\n    | ")}`,
          ...(e.fields ?? []).map((f: Any) => `| ${f.name}: ${f.value}`),
          e.footer?.text && `| ${e.footer.text}`,
        ].filter(Boolean),
      ),
      ...(m.poll ? [`poll: ${m.poll.question} (${m.poll.answers.join(", ")})`] : []),
      ...(m.files ? [`files: ${m.files.join(", ")}`] : []),
      ...(m.components
        ? [
            m.components
              .map((c: Any) =>
                c.button !== undefined
                  ? `[${c.button}]`
                  : `{${c.menu}: ${c.options?.join(", ") ?? c.of}}`,
              )
              .join(" "),
          ]
        : []),
      ...(m.reactions
        ? [
            Object.entries(m.reactions)
              .map(([e, n]) => `${e} ${n}`)
              .join("  "),
          ]
        : []),
      `id ${m.id}`,
    ].join("\n    ");
  const history = (channel: string, who: string): Promise<Any[]> =>
    call("GET", `/as/${who}/channels/${channel}/messages?limit=100`);
  const message = async (channel: string, who: string, x = "last"): Promise<Any> => {
    const list = await history(channel, who);
    const m = x === "last" ? list[0] : list.find((y) => y.id === x);
    if (!m) {
      throw new Stop(x === "last" ? "There is no message here." : `There is no message ${x} here.`);
    }
    return m;
  };

  // ---- Wait for the bot ----
  const show = (r: Any, text: string[]) =>
    print(flags.json ? JSON.stringify(r, null, 2) : text.filter(Boolean).join("\n"));
  /** Shows what the bots did after `since`. It ends when they are quiet for a moment. */
  async function report(
    since: number,
    r: Any,
    text: string,
    o: { must: boolean; channel?: string; who?: string },
  ): Promise<number> {
    const end = Date.now() + seconds * 1000;
    const start = new Date(since).toISOString();
    const after = BigInt(born(since));
    let done: Any[] = [];
    let messages: Any[] = [];
    let quiet = 0;
    let ok = false;
    if (o.must || flags.wait || flags.expect !== undefined) {
      for (;;) {
        const now: Any[] = (await call("GET", "/log")).filter(
          (e: Any) =>
            e.kind === "rest" &&
            e.at >= start &&
            e.method !== "GET" &&
            e.app_id &&
            !/\/typing$|\/commands(\/|$)/.test(e.path),
        );
        const rooms = new Map<string, string>(o.channel ? [[o.channel, o.who ?? "system"]] : []);
        for (const e of now) {
          const id = /^\/channels\/(\d+)\//.exec(e.path)?.[1];
          if (id && !rooms.has(id)) {
            rooms.set(id, "system");
          }
        }
        const found = (
          await Promise.all(
            [...rooms].map(([id, who]) => history(id, who).catch(() => [] as Any[])),
          )
        )
          .flat()
          .filter(
            (m) =>
              m.author.bot &&
              (BigInt(m.id) >= after || (m.edited_timestamp && m.edited_timestamp >= start)),
          )
          .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
        if (now.length !== done.length || JSON.stringify(found) !== JSON.stringify(messages)) {
          quiet = Date.now();
        }
        done = now;
        messages = found;
        ok =
          flags.expect !== undefined
            ? messages.some((m) =>
                JSON.stringify([short(m).content, m.embeds]).includes(
                  JSON.stringify(flags.expect).slice(1, -1),
                ),
              )
            : done.length > 0 || messages.length > 0 || !!r.answer;
        // Flag 128 is "thinking": the real answer comes later.
        if (
          (ok && Date.now() - quiet > 400 && !messages.some((m) => m.flags & 128)) ||
          Date.now() > end
        ) {
          break;
        }
        await sleep(80);
      }
    } else {
      ok = true;
    }
    if (messages.length) {
      await load();
    }
    const list = messages.map(short);
    const acts = done
      .filter(
        (e) =>
          !/^\/interactions\/|\/messages(\/\d+|\/@original)?$|^\/webhooks\//.test(e.path) ||
          e.method === "DELETE" ||
          e.status >= 400,
      )
      .map((e) => ({
        bot: state.users.find((u: Any) => u.id === e.app_id)?.username,
        method: e.method,
        path: e.path,
        status: e.status,
        ...(e.status >= 400 ? { error: e.response?.message } : {}),
      }));
    const { answer: _, ...rest } = r;
    show({ ok, ...rest, messages: list, actions: acts }, [
      text,
      ...list.map(lines),
      ...acts.map(
        (a) =>
          `${a.bot} did: ${a.method} ${named(a.path)} ${a.status}${a.error ? ` ${a.error}` : ""}`,
      ),
      ...(ok
        ? []
        : [
            flags.expect !== undefined
              ? `The bot did not write "${flags.expect}" in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`
              : `The bot did nothing in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`,
          ]),
    ]);
    return ok ? 0 : 2;
  }

  // ---- Values for commands, menus and forms ----
  const entity = (type: number, v: string): string =>
    type === 6
      ? person(v).id
      : type === 7
        ? room(v).id
        : type === 8
          ? role(v).id
          : (() => {
              try {
                return role(v).id;
              } catch {
                return person(v).id;
              }
            })();
  const choose = (c: Any, values: string[]): string[] =>
    values.map((v) =>
      c.options
        ? pick("choice", c.options as Any[], v, (o) => [o.value, o.label]).value
        : c.type === 5
          ? person(v).id
          : c.type === 6
            ? role(v).id
            : c.type === 8
              ? room(v).id
              : entity(9, v),
    );
  /** The bot's answer to a command, a button or a form. */
  async function answered(
    since: number,
    r: Any,
    what: string,
    channel: string,
    who: string,
  ): Promise<number> {
    if (r.result === "failed") {
      show({ ok: false, error: r.text }, [r.text]);
      return 2;
    }
    const fields = r.modal ? form(r.modal) : [];
    const text = r.modal
      ? [
          `The bot opened the form "${r.modal.title}":`,
          ...fields.map(
            (f) =>
              `  ${f.name}${f.required ? " *" : ""}${f.options ? ` (${f.options.map((o: Any) => o.label).join(", ")})` : ""}`,
          ),
          `Send it: sandcord submit "${fields[0]?.name ?? "field"}:value"`,
        ].join("\n")
      : what;
    return report(
      since,
      {
        answer: true,
        ...(r.modal
          ? {
              form: {
                title: r.modal.title,
                fields: fields.map(({ field: _, options, ...f }) => ({
                  ...f,
                  ...(options ? { options: options.map((o: Any) => o.label) } : {}),
                })),
              },
            }
          : {}),
      },
      text,
      { must: !r.modal, channel, who },
    );
  }
  const form = (modal: Any): Any[] =>
    modal.components
      .flatMap((c: Any) =>
        c.type === 18 ? [{ label: c.label, ...c.component }] : (c.components ?? []),
      )
      .filter((c: Any) => c.custom_id)
      .map((c: Any) => ({
        name: c.label ?? c.custom_id,
        id: c.custom_id,
        required: c.required !== false,
        options: c.options,
        field: c,
      }));

  if (name === "status") {
    const end = Date.now() + seconds * 1000;
    for (;;) {
      try {
        await load();
        if (!flags.bot || state.bots.find((b: Any) => b.id === person(flags.bot).id)?.online) {
          break;
        }
        if (!flags.wait) {
          break;
        }
      } catch (e) {
        if (!flags.wait) {
          throw e;
        }
      }
      if (Date.now() > end) {
        throw new Stop(
          state.users && flags.bot
            ? `The bot "${flags.bot}" is not online after ${seconds} seconds.`
            : `sandcord is not running at ${base} after ${seconds} seconds.`,
          2,
        );
      }
      await sleep(150);
    }
    const bots = state.bots.map((b: Any) => ({
      name: state.users.find((u: Any) => u.id === b.id)?.username,
      id: b.id,
      online: b.online,
      commands: b.commands.map((c: Any) => c.name),
    }));
    const servers = state.guilds.map((g: Any) => ({
      name: g.name,
      id: g.id,
      members: g.members.length,
      channels: g.channels.filter((c: Any) => c.type !== 4).map((c: Any) => c.name),
      roles: g.roles.filter((r: Any) => r.id !== g.id).map((r: Any) => r.name),
    }));
    const people = state.users.filter((u: Any) => !u.bot).map((u: Any) => u.username);
    show({ url: base, servers, bots, people }, [
      `sandcord runs at ${base}`,
      "",
      ...servers.map(
        (g: Any) =>
          `Server ${g.name}: ${g.members} members\n  channels: ${g.channels.join(", ")}\n  roles: ${g.roles.join(", ")}`,
      ),
      "",
      ...(bots.length
        ? bots.map(
            (b: Any) =>
              `Bot ${b.name}: ${b.online ? "online" : "offline"}${b.commands.length ? `, commands: ${b.commands.join(", ")}` : ""}`,
          )
        : ["No bot yet. Make one: sandcord bot MyBot"]),
      "",
      `People: ${people.slice(0, 20).join(", ")}${people.length > 20 ? ` and ${people.length - 20} more` : ""}`,
    ]);
    return flags.bot && !state.bots.find((b: Any) => b.id === person(flags.bot).id)?.online ? 2 : 0;
  }
  if (name === "log") {
    let last = 0;
    const text = (e: Any) =>
      `${new Date(e.at).toTimeString().slice(0, 8)} ${state.users.find((u: Any) => u.id === e.app_id)?.username ?? "?"} ${e.kind === "rest" ? `-> ${e.method} ${named(e.path)} ${e.status || "no answer"}${e.status >= 400 ? ` ${e.response?.message ?? ""}` : ""}${e.made_up ? " (on purpose)" : ""}` : e.kind === "event" ? `<- ${e.t}${e.skipped ? ` (not sent: ${e.skipped})` : ""}` : e.text}`;
    for (;;) {
      await load();
      const who = flags.bot && person(flags.bot).id;
      const all: Any[] = await call("GET", "/log");
      const fresh = all.filter(
        (e) =>
          Date.parse(e.at) > last &&
          (!who || e.app_id === who) &&
          (!flags.errors ||
            (e.kind === "rest"
              ? !e.status || e.status >= 400
              : e.kind === "event"
                ? e.skipped
                : !/connected|resumed/.test(e.text))),
      );
      const list = last ? fresh : fresh.slice(-(Number(flags.limit) || 50));
      last = Math.max(last, 1, ...all.map((e) => Date.parse(e.at)));
      if (list.length || !flags.follow) {
        print(
          flags.json
            ? flags.follow
              ? list.map((e) => JSON.stringify(e)).join("\n")
              : JSON.stringify(list, null, 2)
            : list.map(text).join("\n") || "Nothing happened yet.",
        );
      }
      if (!flags.follow) {
        return 0;
      }
      await sleep(400);
    }
  }

  await load();
  const need = (n: number, how: string) => {
    if (words.length < n) {
      throw new Stop(`Use it so: sandcord ${how}`);
    }
  };
  const since = Date.now();
  switch (name) {
    case "messages": {
      const c = room(words[0] ?? flags.channel);
      const list = (await history(c.id, flags.as ? me().id : "system"))
        .slice(0, Number(flags.limit) || 20)
        .reverse()
        .map(short);
      show(list as Any, list.length ? list.map(lines) : ["No messages."]);
      return 0;
    }
    case "commands": {
      const list: Any[] = await call(
        "GET",
        `/commands/${room(words[0] ?? flags.channel).id}?user=${me().id}`,
      );
      const walk = (c: Any, path: string): Any[] =>
        c.options?.some((o: Any) => o.type <= 2)
          ? c.options.flatMap((o: Any) => walk(o, `${path} ${o.name}`))
          : [
              {
                path,
                description: c.description,
                options: (c.options ?? []).map((o: Any) => ({
                  name: o.name,
                  type: o.choices?.length
                    ? o.choices.map((x: Any) => x.name).join("|")
                    : OPTION[o.type],
                  ...(o.required ? { required: true } : {}),
                  description: o.description,
                })),
              },
            ];
      const all: Any[] = list.flatMap((c): Any[] =>
        c.type === 1
          ? walk(c, `/${c.name}`).map((x) => ({ ...x, bot: c.bot.username }))
          : c.type <= 3
            ? [
                {
                  path: c.name,
                  on: c.type === 2 ? "person" : "message",
                  options: [],
                  bot: c.bot.username,
                },
              ]
            : [],
      );
      show(
        all as Any,
        all.length
          ? all.map(
              (c) =>
                `${[c.path, ...c.options.map((o: Any) => (o.required ? `${o.name}:<${o.type}>` : `[${o.name}:<${o.type}>]`))].join(" ")}${c.on ? ` (on a ${c.on}: --target)` : ""}  ${c.description ?? ""} (${c.bot})`,
            )
          : [`${me().username} can use no command here.`],
      );
      return 0;
    }
    case "send": {
      need(flags.file ? 1 : 2, 'send "#general" "hello"');
      const u = me();
      const dm = words[0]!.startsWith("@");
      const g = dm ? undefined : server();
      const c = dm
        ? {
            ...(await call("POST", `/as/${u.id}/users/@me/channels`, {
              recipient_id: person(words[0]!).id,
            })),
            name: words[0],
          }
        : room(words[0]);
      const people = g?.members ?? [];
      const content = words
        .slice(1)
        .join(" ")
        .replace(/@([\w.-]+)/g, (all, n) => {
          const m = people.find((x: Any) =>
            [x.user.username, x.nick, x.user.global_name].some((y) => low(y) === low(n)),
          );
          if (m) {
            return `<@${m.user.id}>`;
          }
          const r = g?.roles.find((x: Any) => x.id !== g.id && low(x.name) === low(n));
          return r ? `<@&${r.id}>` : all;
        })
        .replace(/(?<!<)#([\w-]+)/g, (all, n) => {
          const x = g?.channels.find((y: Any) => y.type !== 4 && low(y.name) === low(n));
          return x ? `<#${x.id}>` : all;
        })
        .replace(/(?<!<a?):(\w{2,32}):(?!\d)/g, (all, n) => {
          const e = state.guilds.flatMap((x: Any) => x.emojis).find((x: Any) => x.name === n);
          return e ? `<${e.animated ? "a" : ""}:${n}:${e.id}>` : all;
        });
      const reply = flags.reply && (await message(c.id, u.id, flags.reply)).id;
      const m = await call(
        "POST",
        `/as/${u.id}/channels/${c.id}/messages`,
        { content, ...(reply ? { message_reference: { message_id: reply } } : {}) },
        await Promise.all((flags.file ?? []).map(readFile)),
      );
      return report(
        since,
        { sent: m.id },
        `${u.username} wrote in ${dm ? words[0] : `#${c.name}`} (id ${m.id})`,
        { must: false, channel: c.id, who: u.id },
      );
    }
    case "run": {
      need(1, "run /ping option:value");
      const u = me();
      const c = room(flags.channel);
      const all: Any[] = await call("GET", `/commands/${c.id}?user=${u.id}`);
      const first = words.join(" ");
      const menu = all.find((x) => x.type !== 1 && low(x.name) === low(first));
      const [head, ...tail] = words[0]!.replace(/^\//, "").split(" ").concat(words.slice(1));
      const cmd =
        menu ??
        pick(
          "command",
          all.filter((x) => x.type === 1),
          head!,
          (x) => [x.id, x.name],
        );
      const body: Any = {
        type: 2,
        user_id: u.id,
        channel_id: c.id,
        app_id: cmd.application_id,
        command_id: cmd.id,
      };
      if (menu) {
        body.target_id =
          menu.type === 2
            ? person(flags.target ?? "").id
            : (await message(c.id, u.id, flags.target ?? "last")).id;
      } else {
        let defs: Any[] = cmd.options ?? [];
        let options: Any[] = (body.options = []);
        while (defs.some((d) => d.type <= 2)) {
          const d = pick("sub-command", defs, tail.shift() ?? "", (x) => [x.name]);
          options.push({ name: d.name, options: [] });
          options = options[0].options;
          defs = d.options ?? [];
        }
        for (const [n, v] of tail.map(pair)) {
          const d = pick("option", defs, n, (x) => [x.name]);
          const choice = d.choices?.find(
            (x: Any) => low(x.name) === low(v) || String(x.value) === v,
          );
          if (d.type === 11) {
            (body.files ??= {})[d.name] = await dataUri(v);
          } else {
            options.push({
              name: d.name,
              value: choice
                ? choice.value
                : [6, 7, 8, 9].includes(d.type)
                  ? entity(d.type, v)
                  : d.type === 5
                    ? /^(true|yes|1)$/i.test(v)
                    : d.type === 4 || d.type === 10
                      ? Number(v)
                      : v,
            });
          }
        }
      }
      return answered(
        since,
        await call("POST", "/interaction", body),
        `${u.username} used ${menu ? menu.name : `/${[head, ...tail].join(" ")}`}`,
        c.id,
        u.id,
      );
    }
    case "click": {
      need(1, 'click "Open"');
      const u = me();
      const c = room(flags.channel);
      const list = flags.message
        ? [await message(c.id, u.id, flags.message)]
        : await history(c.id, u.id);
      const want = low(words[0]);
      const names = (x: Any) => [x.label, x.custom_id, x.placeholder, x.emoji?.name];
      const hit = list
        .flatMap((m) => parts(m.components ?? []).map((x) => ({ m, x })))
        .find(({ x }) => names(x).some((n) => n && low(n) === want));
      if (!hit) {
        const all = [
          ...new Set(
            list.flatMap((m) =>
              parts(m.components ?? []).map((x) => x.label ?? x.placeholder ?? x.custom_id),
            ),
          ),
        ]
          .slice(0, 15)
          .join(", ");
        throw new Stop(
          `There is no button or menu "${words[0]}" in #${c.name}.${all ? ` There is: ${all}` : ""}`,
        );
      }
      if (hit.x.url) {
        throw new Stop(`This button opens ${hit.x.url}. The bot does not hear about it.`);
      }
      if (hit.x.disabled) {
        throw new Stop(`"${words[0]}" is disabled.`);
      }
      if (hit.x.type !== 2 && words.length < 2) {
        throw new Stop(
          `Choose a value: ${hit.x.options?.map((o: Any) => o.label).join(", ") ?? `a ${SELECT[hit.x.type]}`}`,
        );
      }
      const r = await call("POST", "/interaction", {
        type: 3,
        user_id: u.id,
        channel_id: c.id,
        message_id: hit.m.id,
        custom_id: hit.x.custom_id,
        ...(hit.x.type === 2 ? {} : { values: choose(hit.x, words.slice(1)) }),
      });
      return answered(
        since,
        r,
        `${u.username} ${hit.x.type === 2 ? "pressed" : "chose in"} "${words[0]}"`,
        c.id,
        u.id,
      );
    }
    case "submit": {
      const u = me();
      const open = await call("GET", `/form/${u.id}`);
      const fields = form(open.modal);
      const values: Any = {};
      const files: Any = {};
      for (const f of fields) {
        const x = f.field;
        values[f.id] =
          x.type === 4
            ? (x.value ?? "")
            : x.type === 23
              ? !!x.default
              : x.type === 28
                ? (x.default ?? null)
                : x.type === 21
                  ? (x.options.find((o: Any) => o.default)?.value ?? null)
                  : (x.options?.filter((o: Any) => o.default).map((o: Any) => o.value) ?? []);
      }
      for (const [n, v] of words.map(pair)) {
        const f = pick("field", fields, n, (x) => [x.id, x.name]);
        const t = f.field.type;
        if (t === 19) {
          files[f.id] = await Promise.all(v.split(",").map((p) => dataUri(p.trim())));
        } else {
          values[f.id] =
            t === 4
              ? v
              : t === 23
                ? /^(true|yes|1)$/i.test(v)
                : t === 28
                  ? parseInt(v.replace("#", ""), 16)
                  : t === 21
                    ? choose(f.field, [v])[0]
                    : choose(
                        f.field,
                        v
                          .split(",")
                          .map((x) => x.trim())
                          .filter(Boolean),
                      );
        }
      }
      return answered(
        since,
        await call("POST", "/interaction", {
          type: 5,
          user_id: u.id,
          channel_id: open.channel_id,
          parent_id: open.id,
          values,
          files,
        }),
        `${u.username} sent the form "${open.modal.title}"`,
        open.channel_id,
        u.id,
      );
    }
    case "react": {
      need(1, "react 👍");
      const u = me();
      const c = room(flags.channel);
      const m = await message(c.id, u.id, flags.message);
      const n = words[0]!.replace(/^:|:$/g, "");
      const own = state.guilds.flatMap((g: Any) => g.emojis).find((e: Any) => e.name === n);
      await call(
        flags.remove ? "DELETE" : "PUT",
        `/as/${u.id}/channels/${c.id}/messages/${m.id}/reactions/${encodeURIComponent(own ? `${own.name}:${own.id}` : words[0]!)}/@me`,
      );
      return report(
        since,
        { message: m.id },
        `${u.username} ${flags.remove ? "took back" : "reacted with"} ${words[0]}`,
        { must: false, channel: c.id, who: u.id },
      );
    }
    case "join": {
      const g = server();
      const n = words[0] ?? flags.as;
      const old = n && state.users.find((u: Any) => u.id === n || low(u.username) === low(bare(n)));
      const m = await call("POST", "/join", {
        guild_id: g.id,
        ...(old ? { user_id: old.id } : n ? { username: bare(n) } : {}),
      });
      state.users.push(m.user);
      return report(
        since,
        { user: { id: m.user.id, name: m.user.username } },
        `${m.user.username} joined ${g.name} (id ${m.user.id})`,
        { must: false },
      );
    }
    case "leave":
    case "kick":
    case "ban":
    case "unban":
    case "timeout":
    case "role":
    case "nick": {
      need(
        name === "role" || name === "timeout" ? 2 : 1,
        name === "role"
          ? "role bob Moderator"
          : name === "timeout"
            ? "timeout bob 10"
            : `${name} bob`,
      );
      const g = server();
      const u = person(words[0]!);
      const at = `/as/${actor()}/guilds/${g.id}`;
      const member = `${at}/members/${u.id}`;
      const minutes = Number(words[1]);
      if (name === "timeout" && !(minutes >= 0)) {
        throw new Stop("timeout needs a number of minutes. 0 ends it.");
      }
      let text = `${u.username}: ${name}`;
      if (name === "leave") {
        await call("POST", "/leave", { guild_id: g.id, user_id: u.id });
      } else if (name === "kick") {
        await call("DELETE", member);
      } else if (name === "ban" || name === "unban") {
        await call(
          name === "ban" ? "PUT" : "DELETE",
          `${at}/bans/${u.id}`,
          name === "ban" ? {} : undefined,
        );
      } else if (name === "timeout") {
        await call("PATCH", member, {
          communication_disabled_until: minutes
            ? new Date(Date.now() + minutes * 60_000).toISOString()
            : null,
        });
      } else if (name === "nick") {
        await call("PATCH", member, { nick: words.slice(1).join(" ") || null });
      } else {
        const r = role(words.slice(1).join(" "));
        await call(flags.remove ? "DELETE" : "PUT", `${member}/roles/${r.id}`);
        text = `${u.username} ${flags.remove ? "lost" : "got"} the role ${r.name}`;
      }
      return report(since, { user: { id: u.id, name: u.username } }, text, { must: false });
    }
    case "fail": {
      const { faults, outages } = await call("GET", "/faults");
      const line = (f: Any) => `${f.id}: ${f.text}`;
      const [what, ...more] = words;
      if (!what) {
        show(
          { faults, outages },
          faults.length || outages.length
            ? [
                ...faults.map(line),
                ...outages.map(
                  (o: Any) =>
                    `${state.guilds.find((g: Any) => g.id === o.guild_id)?.name} is down${o.until ? ` for ${Math.ceil((o.until - Date.now()) / 1000)} seconds` : ""}`,
                ),
              ]
            : ["Nothing fails on purpose now."],
        );
        return 0;
      }
      if (what === "stop") {
        if (more[0] && !faults.some((f: Any) => f.id === more[0])) {
          throw new Stop(`There is no failure ${more[0]}. See: sandcord fail`);
        }
        await call("POST", "/fault/clear", { id: more[0] });
        show({ ok: true }, [more[0] ? `${more[0]} stopped.` : "Nothing fails now."]);
        return 0;
      }
      const num = (v: string | undefined, name: string) => {
        const n = v?.trim() ? Number(v) : NaN;
        if (Number.isNaN(n)) {
          throw new Stop(`${name} must be a number.`);
        }
        return n;
      };
      const kind =
        what === "slow"
          ? { delay: num(more.shift(), "The seconds after slow") }
          : what === "lost"
            ? { lost: true }
            : { status: num(what, "The error (or slow, or lost)") };
      const path = more.find((w) => w.startsWith("/"));
      const method = more.find((w) => /^[a-z]+$/i.test(w));
      const odd = more.find((w) => w !== path && w !== method);
      if (odd) {
        throw new Stop(
          `"${odd}" is not a method like POST and not a path like /channels/*/messages.`,
        );
      }
      const made = await call("POST", "/fault", {
        ...kind,
        method,
        path,
        ...(flags.bot ? { app_id: person(flags.bot).id } : {}),
        ...(flags.for ? { seconds: num(flags.for, "--for") } : {}),
        ...(flags.code ? { code: num(flags.code, "--code") } : {}),
        ...(flags["retry-after"]
          ? { retry_after: num(flags["retry-after"], "--retry-after") }
          : {}),
        times:
          flags.times === "all" || (!flags.times && flags.for)
            ? null
            : flags.times
              ? num(flags.times, "--times")
              : 1,
      });
      show(made, [line(made)]);
      return 0;
    }
    case "outage": {
      const g = server();
      const stop = words[0] === "stop";
      const seconds = words[0] && !stop ? Number(words[0]) : undefined;
      if (Number.isNaN(seconds)) {
        throw new Stop("Use it so: sandcord outage 30, or sandcord outage stop");
      }
      await call("POST", "/outage", { guild_id: g.id, on: !stop, seconds });
      show({ ok: true }, [
        stop
          ? `${g.name} is back.`
          : `${g.name} is down ${seconds ? `for ${seconds} seconds` : "until sandcord outage stop"}.`,
      ]);
      return 0;
    }
    case "boost": {
      need(1, "boost bob 2");
      const g = server();
      const u = person(words[0]!);
      const count = words[1] === undefined ? 1 : Number(words[1]);
      const many = (n: number) => `${n} ${n === 1 ? "boost" : "boosts"}`;
      if (!Number.isInteger(count)) {
        throw new Stop("boost needs a number of boosts. 0 ends it.");
      }
      await call("POST", "/boost", { guild_id: g.id, user_id: u.id, count });
      const now = await call("GET", `/as/system/guilds/${g.id}`);
      return report(
        since,
        {
          user: { id: u.id, name: u.username },
          boosts: now.premium_subscription_count,
          level: now.premium_tier,
        },
        `${u.username} gives ${many(count)}. The server has ${many(now.premium_subscription_count)} and level ${now.premium_tier}`,
        { must: false },
      );
    }
    case "fill":
      need(1, "fill 20");
      await call("POST", "/populate", { guild_id: server().id, count: Number(words[0]) });
      show({ ok: true }, [
        `${words[0]} people joined ${server().name}. Bots connect again to read the new list.`,
      ]);
      return 0;
    case "clone": {
      const [wanted] = words;
      const token = await botToken();
      const here = (g: Any) => state.guilds.some((x: Any) => x.id === g.id);
      let id = wanted;
      if (!wanted || !isId(wanted)) {
        const all = await serversOf(token);
        if (!wanted) {
          show(
            all as Any,
            all.length
              ? [
                  ...all.map((g) => `${g.id}  ${g.name}${here(g) ? " (a copy is here)" : ""}`),
                  "Copy one: sandcord clone <id>",
                ]
              : ["Your bot is in no server."],
          );
          return 0;
        }
        id = pick("server", all, wanted, (g) => [g.id, g.name]).id;
      }
      if (here({ id }) && !flags.replace) {
        throw new Stop(
          "A copy of this server is already here. For a new copy, add --replace. Then all that you changed in the old copy is lost.",
        );
      }
      const copy = await readServer(token, id!);
      const made = await call("POST", "/clone", { ...copy, replace: !!flags.replace });
      const roles = copy.guild.roles.length - 1;
      const owner = copy.members.find((m) => m.user.id === copy.guild.owner_id)?.user.username;
      show(
        {
          id: made.id,
          name: made.name,
          roles,
          channels: copy.channels.length,
          members: copy.members.length,
          owner,
          sees_all: copy.sees_all,
        },
        [
          `Copied ${made.name}: ${roles} roles, ${copy.channels.length} channels, ${copy.members.length} members. The owner is ${owner}.`,
          `To see it: click your card in the window, then Switch Accounts, then Manage Accounts, and choose ${owner}.`,
          "All ids are the same as on Discord. Your bot can use its real token here.",
          copy.sees_all
            ? ""
            : "Discord leaves out the channels that your bot cannot see. If one is missing, give the bot the permission Administrator there for a moment, and use --replace.",
        ],
      );
      return 0;
    }
    case "bot": {
      need(1, "bot MyBot");
      const old = state.bots.find(
        (b: Any) =>
          low(state.users.find((u: Any) => u.id === b.id)?.username) === low(words[0]) ||
          b.id === words[0],
      );
      const made = old
        ? { id: old.id, ...(await call("POST", "/app/token", { app_id: old.id })) }
        : await call("POST", "/app", { name: words[0] });
      for (const g of flags.server ? [server()] : state.guilds.slice(0, 1)) {
        if (
          !g.members.some((m: Any) => m.user.id === made.id) &&
          !(await call("GET", "/state")).guilds
            .find((x: Any) => x.id === g.id)
            .members.some((m: Any) => m.user.id === made.id)
        ) {
          await call("POST", "/join", { guild_id: g.id, user_id: made.id });
        }
      }
      show({ id: made.id, token: made.token }, [made.token]);
      return 0;
    }
    case "api": {
      need(2, "api GET /state");
      const path = words[1]!.startsWith("/") ? words[1]! : `/${words[1]}`;
      let body: unknown;
      if (words[2]) {
        try {
          body = JSON.parse(words[2]);
        } catch {
          throw new Stop("The third word must be JSON.");
        }
      }
      print(
        JSON.stringify(
          await call(
            words[0]!.toUpperCase(),
            flags.as ? `/as/${flags.as === "system" ? "system" : me().id}${path}` : path,
            body ?? (words[0]!.toUpperCase() === "POST" ? {} : undefined),
          ),
          null,
          2,
        ),
      );
      return 0;
    }
  }
  throw new Stop(`Unknown command "${name}". See sandcord help.`);
}
export const codeOf = (e: unknown) => (e instanceof Stop ? e.code : 1);
