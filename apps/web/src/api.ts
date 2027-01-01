import { useEffect, useReducer, useState } from "react";
import {
  channelOf,
  get,
  isForum,
  isMuted,
  isText,
  type Message,
  notifyOf,
  type Server,
  set,
  toast,
  useStore,
  type View,
} from "./store.ts";

async function call(url: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(url, init);
  const text = await r.text();
  const body = text ? JSON.parse(text) : null;
  if (r.ok) {
    return body;
  }
  const details: string[] = [];
  const walk = (e: any, path: string) => {
    if (Array.isArray(e?._errors)) {
      details.push(`${path ? `${path}: ` : ""}${e._errors[0].message}`);
    } else if (e && typeof e === "object") {
      for (const k of Object.keys(e)) {
        walk(e[k], path ? `${path}.${k}` : k);
      }
    }
  };
  walk(body?.errors, "");
  throw Object.assign(new Error(details.join("\n") || body?.message || `Error ${r.status}`), {
    code: body?.code,
    body,
  });
}
const failed = (e: unknown) => {
  toast((e as Error).message, true);
  throw e;
};

/** Uses Discord's own API as the person that we play now, or as the admin when the shield is on. */
export function as(
  method: string,
  path: string,
  body?: unknown,
  opts: { files?: File[]; self?: boolean; quiet?: boolean; reason?: string } = {},
): Promise<any> {
  const who = get().power && !opts.self ? "system" : get().me;
  let init: RequestInit = { method };
  if (opts.files?.length) {
    const form = new FormData();
    form.set("payload_json", JSON.stringify(body ?? {}));
    opts.files.forEach((f, i) => form.set(`files[${i}]`, f));
    init.body = form;
  } else if (body !== undefined) {
    init = { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } };
  }
  if (opts.reason) {
    init.headers = { ...init.headers, "x-audit-log-reason": encodeURIComponent(opts.reason) };
  }
  const p = call(`/sandcord/as/${who}${path}`, init);
  return opts.quiet ? p : p.catch(failed);
}
/** Uses Discord's own API as a bot. */
export const asBot = (id: string, method: string, path: string, body?: unknown): Promise<any> =>
  call(`/sandcord/as/${id}${path}`, {
    method,
    ...(body
      ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } }
      : {}),
  }).catch(failed);
/** Uses sandcord's own API, for things that Discord does not have. */
export const control = async (path: string, body: object = {}) => {
  const r = await call(`/sandcord/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  }).catch(failed);
  await refresh();
  return r;
};
/** Uses a command, a button, a menu or a form. It ends when the bot has answered. */
export const interact = (body: object): Promise<any> =>
  call("/sandcord/interaction", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
export async function loadCommands(): Promise<void> {
  const { me, channelId } = get();
  const commands =
    me && channelId ? await call(`/sandcord/commands/${channelId}?user=${me}`).catch(() => []) : [];
  if (get().me === me && get().channelId === channelId) {
    set({ commands });
  }
}
export const read = (path: string) => call(`/sandcord/${path}`);

// ---- Keeping the page up to date ----
export async function refresh(): Promise<void> {
  const was = get().me;
  const server: Server = await call("/sandcord/state");
  let me = was;
  if (!me || !server.users.some((u) => u.id === me && !u.bot)) {
    me = (server.users.find((u) => u.id === server.guilds[0]?.owner_id) ??
      server.users.find((u) => !u.bot))!.id;
  }
  const view: View = await call(`/sandcord/view/${me}`);
  const s = get();
  if (s.me !== was) {
    return; // The person changed while we loaded.
  }
  const guildId =
    s.guildId === "home" || view.guilds.some((g) => g.id === s.guildId)
      ? s.guildId
      : (view.guilds[0]?.id ?? "home");
  set({ server, view, me, guildId });
  const c = channelOf(get());
  if (!c || !(isText(c) || isForum(c))) {
    await openChannel(firstChannel());
  } else if (!s.view) {
    await openChannel(c.id);
  } else {
    await loadCommands();
  }
}
function firstChannel(): string | null {
  const s = get();
  const g = s.view?.guilds.find((x) => x.id === s.guildId);
  if (!g) {
    return null;
  }
  return (
    (
      g.channels.find((c) => c.id === g.system_channel_id) ??
      g.channels.filter(isText).sort((a, b) => a.position - b.position)[0]
    )?.id ?? null
  );
}
let timer: ReturnType<typeof setTimeout> | undefined;
const refreshSoon = () => {
  clearTimeout(timer);
  timer = setTimeout(() => refresh().catch(() => {}), 60);
};

export async function openGuild(id: string): Promise<void> {
  set({ guildId: id });
  await openChannel(id === "home" ? null : firstChannel());
}
const PAGE = 50;
export async function openChannel(id: string | null): Promise<void> {
  const { [id ?? ""]: _, ...unread } = get().unread;
  set({
    room: null,
    channelId: id,
    messages: [],
    hasMore: false,
    commands: [],
    typing: {},
    reply: null,
    editing: null,
    unread,
  });
  if (/^\/($|channels\/)/.test(globalThis.location?.pathname ?? "-")) {
    history.replaceState(null, "", linkTo(id));
  }
  void loadCommands();
  const c = channelOf(get());
  if (!id || (c && isForum(c))) {
    return;
  }
  const list: Message[] = await as("GET", `/channels/${id}/messages?limit=${PAGE}`, undefined, {
    self: true,
  });
  if (get().channelId === id) {
    set({ messages: list.reverse(), hasMore: list.length === PAGE });
  }
}
export async function loadOlder(): Promise<void> {
  const { channelId: id, messages } = get();
  if (!id || !messages[0]) {
    return;
  }
  const list: Message[] = await as(
    "GET",
    `/channels/${id}/messages?limit=${PAGE}&before=${messages[0].id}`,
    undefined,
    { self: true },
  );
  if (get().channelId === id) {
    set({ messages: [...list.reverse(), ...get().messages], hasMore: list.length === PAGE });
  }
}
/** The path of a channel or a message. */
export const linkTo = (channel: string | null, message?: string) => {
  const { guildId } = get();
  return `/channels/${guildId === "home" ? "@me" : guildId}${channel ? `/${channel}` : ""}${message ? `/${message}` : ""}`;
};
/** Opens the channel, goes to the message and lets it light up. */
// ponytail: it loads every page between now and the message, 1500 messages at most. Load around the message if servers get that long.
export async function jumpTo(channel: string, message: string): Promise<void> {
  if (get().channelId !== channel || get().room) {
    await openChannel(channel);
  }
  const there = () => get().messages.some((m) => m.id === message);
  for (let i = 0; i < 30 && !there() && get().hasMore; i++) {
    await loadOlder();
  }
  if (!there()) {
    return toast("I cannot find this message. It may be deleted.", true);
  }
  await new Promise((done) => setTimeout(done, 80));
  const el = document.getElementById(`m${message}`);
  el?.scrollIntoView({ block: "center" });
  el?.classList.add("flash");
  setTimeout(() => el?.classList.remove("flash"), 1600);
}
export async function become(id: string): Promise<void> {
  set({ me: id, view: null, room: null });
  await refresh();
  const c = channelOf(get());
  if (c) {
    await openChannel(c.id);
  }
}
export async function openDm(userId: string): Promise<void> {
  const dm = await as("POST", "/users/@me/channels", { recipient_id: userId }, { self: true });
  await refresh();
  set({ guildId: "home" });
  await openChannel(dm.id);
}

async function reload(id: string): Promise<void> {
  const s = get();
  const channel = s.channelId;
  if (!s.messages.some((m) => m.id === id)) {
    return;
  }
  const m: Message | null = await as("GET", `/channels/${channel}/messages/${id}`, undefined, {
    self: true,
    quiet: true,
  }).catch(() => null);
  if (m && get().channelId === channel) {
    set({ messages: get().messages.map((x) => (x.id === id ? m : x)) });
  }
}

export type LiveListener = (e: any) => void;
const live = new Set<LiveListener>();
export const onLive = (fn: LiveListener) => {
  live.add(fn);
  return () => {
    live.delete(fn);
  };
};

/** Loads something now, and again after each event that fits. The second value loads it again. */
export function useLoad<T = any>(
  path: string | null,
  on?: RegExp,
  fallback: T | null = null,
): [T | null, () => void] {
  const [value, setValue] = useState<T | null>(null);
  const [n, again] = useReducer((x: number) => x + 1, 0);
  const { power, me } = useStore();
  useEffect(() => {
    if (!path) {
      return;
    }
    let here = true;
    as("GET", path, undefined, { quiet: true }).then(
      (v) => here && setValue(v),
      () => here && setValue(fallback),
    );
    return () => {
      here = false;
    };
  }, [path, n, power, me]);
  useEffect(
    () =>
      on
        ? onLive((e) => {
            if (e.type === "event" && on.test(e.t)) {
              again();
            }
          })
        : undefined,
    [],
  );
  return [value, again];
}

let line: WebSocket | null = null;
let version: string | null = null;
/** After an update of sandcord, this tab still runs the old page. It loads the new one, but never throws away what a person writes. */
function newPage(): void {
  const writing =
    document.querySelector("[role=dialog], .command") ||
    document.querySelector(".composer .rich")?.textContent;
  if (writing) {
    toast("sandcord has a new version. Reload this page when you are ready.");
  } else {
    location.reload();
  }
}
export const sendLive = (message: object) => {
  if (line?.readyState === WebSocket.OPEN) {
    line.send(JSON.stringify(message));
  }
};
export function connectLive(): void {
  const ws = (line = new WebSocket(`${location.origin.replace(/^http/, "ws")}/sandcord/live`));
  ws.onopen = () => {
    const back = get().view !== null;
    set({ connected: true });
    refresh()
      .then(() => {
        if (back && get().channelId) {
          return openChannel(get().channelId);
        }
      })
      .catch(() => {});
  };
  ws.onclose = () => {
    set({ connected: false });
    setTimeout(connectLive, 1000);
  };
  ws.onmessage = (raw) => {
    const e = JSON.parse(raw.data);
    if (e.type === "page") {
      if (version && version !== e.version) {
        newPage();
      }
      version = e.version;
      return;
    }
    for (const fn of live) {
      fn(e);
    }
    if (e.type === "sound") {
      return;
    }
    if (e.type === "log") {
      if (e.kind === "gateway") {
        refreshSoon();
      }
      if (e.kind === "rest" && e.method !== "GET" && /\/commands(\/|$)/.test(e.path)) {
        void loadCommands();
      }
      return;
    }
    const s = get();
    const here = e.channel_id === s.channelId;
    if (e.only_user && e.only_user !== s.me) {
      return;
    }
    if (e.t === "MESSAGE_CREATE") {
      const { [e.d.author.id]: _, ...typing } = s.typing;
      if (here && !s.messages.some((m) => m.id === e.d.id)) {
        set({ messages: [...s.messages, { ...e.d, nonce: undefined }], typing });
      }
      if (e.guild_id === null && !s.view?.dms.some((c) => c.id === e.channel_id)) {
        refreshSoon();
      }
      // A direct message between two other people is not for us.
      const visible =
        e.guild_id === null
          ? e.d.author.id !== s.me && e.recipient_ids?.includes(s.me)
          : s.view?.guilds.some(
              (g) =>
                g.channels.some((c) => c.id === e.channel_id) ||
                g.threads.some((c) => c.id === e.channel_id && c.member),
            );
      if (!here && visible && e.d.author.id !== s.me) {
        const home = s.view?.guilds.find((g) => g.id === e.guild_id);
        const wants = home && notifyOf(s, home);
        const mine = home?.members.find((m) => m.user.id === s.me)?.roles ?? [];
        const ping =
          e.guild_id === null ||
          (e.d.mention_everyone && !wants?.everyone) ||
          e.d.mentions.some((u: any) => u.id === s.me) ||
          (!wants?.roles && e.d.mention_roles.some((r: string) => mine.includes(r)));
        // A muted channel stays quiet, but not when somebody mentions you.
        const at = s.view?.guilds
          .flatMap((g) => [...g.channels, ...g.threads])
          .find((c) => c.id === e.channel_id);
        if (ping || !at || !isMuted(s, at)) {
          set({
            unread: {
              ...s.unread,
              [e.channel_id]:
                (s.unread[e.channel_id] ?? 0) + (ping && wants?.level !== "none" ? 1 : 0),
            },
          });
        }
      }
    } else if (e.t === "MESSAGE_UPDATE") {
      if (here) {
        void reload(e.d.id);
      }
    } else if (e.t.startsWith("MESSAGE_REACTION") || e.t.startsWith("MESSAGE_POLL")) {
      if (here) {
        void reload(e.d.message_id);
      }
    } else if (e.t === "MESSAGE_DELETE") {
      if (here) {
        set({ messages: s.messages.filter((m) => m.id !== e.d.id) });
      }
    } else if (e.t === "MESSAGE_DELETE_BULK") {
      if (here) {
        set({ messages: s.messages.filter((m) => !e.d.ids.includes(m.id)) });
      }
    } else if (e.t === "TYPING_START") {
      if (here && e.d.user_id !== s.me) {
        set({ typing: { ...s.typing, [e.d.user_id]: Date.now() + 9000 } });
      }
    } else if (
      e.t !== "GUILD_AUDIT_LOG_ENTRY_CREATE" &&
      e.t !== "CHANNEL_PINS_UPDATE" &&
      e.t !== "VOICE_CHANNEL_EFFECT_SEND"
    ) {
      refreshSoon();
    }
  };
}
