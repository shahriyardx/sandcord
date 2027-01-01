// Lobbies and accounts for games (Social SDK), and activities (small apps inside a channel).
import { createHash } from "node:crypto";
import { newId } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, json, type Kit, limitOf, list, none, object, type Router } from "../rest.ts";
import {
  type Activity,
  ApiError,
  type App,
  type ID,
  type Lobby,
  type LobbyMember,
  type User,
} from "../types.ts";
import * as wire from "../wire.ts";
import {
  int,
  invalidForm,
  missingAccess,
  missingPermissions,
  str,
  unknown,
  type World,
} from "../world.ts";
import { createInvite } from "./invites.ts";
import { clientOf, dropLogins, giveLogin, idToken, person } from "./oauth.ts";

type Fields = Record<string, any>;
const CAN_LINK = 1;
const AUTH = [
  "OIDC",
  "EPIC_ONLINE_SERVICES_ACCESS_TOKEN",
  "EPIC_ONLINE_SERVICES_ID_TOKEN",
  "STEAM_SESSION_TICKET",
  "UNITY_SERVICES_ID_TOKEN",
  "DISCORD_BOT_ISSUED_ACCESS_TOKEN",
  "APPLE_ID_TOKEN",
  "PLAYSTATION_NETWORK_ID_TOKEN",
];

/** Text values only. `total` is the limit for all of them together. */
function notes(v: unknown, path: string, total = 1000): Record<string, string> | null {
  if (v == null) {
    return null;
  }
  const all = Object.entries(object(v)).map(([k, x]) => {
    if (typeof x !== "string") {
      throw invalidForm(`${path}.${k}`, "STRING_TYPE_CONVERT", "Could not interpret as string.");
    }
    return [k, x] as const;
  });
  if (all.reduce((n, [k, x]) => n + k.length + x.length, 0) > total) {
    throw invalidForm(path, "BASE_TYPE_MAX_LENGTH", `Must be ${total} or fewer in length.`);
  }
  return Object.fromEntries(all);
}
/** What an app writes about a message after it checked it. */
function verdict(v: unknown): Record<string, string> {
  const x = notes(v, "_root", Infinity) ?? {};
  const all = Object.entries(x);
  if (all.length > 5 || all.some(([k, t]) => k.length > 1024 || t.length > 2000)) {
    throw invalidForm(
      "_root",
      "BASE_TYPE_MAX_LENGTH",
      "Use 5 or fewer keys, and values of 2000 or fewer letters.",
    );
  }
  return x;
}

export const lobby = (w: World, l: Lobby) => {
  const c = l.channel_id && w.channels.get(l.channel_id);
  return {
    id: l.id,
    application_id: l.app_id,
    metadata: l.metadata,
    members: l.members,
    flags: l.flags,
    ...(c ? { linked_channel: wire.channel(w, c) } : {}),
  };
};
/** Closes a lobby that asked for a time limit, when nothing happened for that time. */
// ponytail: real lobbies close after 5 minutes when no game is connected. We have no game client, so only an explicit limit counts.
export function endLobbies(w: World, now: number): void {
  for (const l of [...w.lobbies.values()]) {
    if (l.idle && l.used + l.idle * 1000 <= now) {
      w.lobbies.delete(l.id);
    }
  }
}

export function launch(w: World, appId: ID, channelId: ID, userId: ID): Activity {
  const c = w.channels.get(channelId);
  if (!c) {
    throw unknown("Channel", 10003);
  }
  const launch_id = newId();
  const same = [...w.activities.values()].find(
    (a) => a.application_id === appId && a.location.channel_id === c.id,
  );
  const a: Activity = same
    ? { ...same, users: [...new Set([...same.users, userId])] }
    : {
        application_id: appId,
        instance_id: `i-${launch_id}-${c.guild_id ? `gc-${c.guild_id}` : "pc"}-${c.id}`,
        launch_id,
        users: [userId],
        location: c.guild_id
          ? { id: `gc-${c.guild_id}-${c.id}`, kind: "gc", channel_id: c.id, guild_id: c.guild_id }
          : { id: `pc-${c.id}`, kind: "pc", channel_id: c.id },
      };
  w.activities.set(a.instance_id, a);
  return a;
}
/** A person joins or leaves an activity. It ends when nobody is left. */
export function setActivity(w: World, id: string, userId: ID, on: boolean): void {
  const a = w.activities.get(id);
  if (!a) {
    throw unknown("Activity Instance", 0);
  }
  if (on) {
    w.channel(w.requireUser(userId).id, a.location.channel_id);
  }
  const users = on ? [...new Set([...a.users, userId])] : a.users.filter((x) => x !== userId);
  if (users.length) {
    w.activities.set(id, { ...a, users });
  } else {
    w.activities.delete(id);
  }
}

export function lobbies(r: Router, { world: w, appOf, ownApp }: Kit): void {
  const find = (c: C): Lobby => {
    const l = w.lobbies.get(c.req.param("lobby")!);
    const app = c.get("login")?.app_id ?? c.get("app")?.id;
    if (!l || (app && l.app_id !== app)) {
      throw unknown("lobby", 10031);
    }
    return l;
  };
  const save = (l: Lobby) => {
    const n = { ...l, used: Date.now() };
    w.lobbies.set(l.id, n);
    return n;
  };
  const member = (b: Fields, old?: LobbyMember): LobbyMember => {
    const name =
      b.additional_name === undefined
        ? old?.additional_name
        : b.additional_name === null
          ? undefined
          : str(b.additional_name, "additional_name", 1, 80);
    return {
      id: w.requireUser(String(b.id)).id,
      metadata: b.metadata === undefined ? (old?.metadata ?? null) : notes(b.metadata, "metadata"),
      flags: b.flags === undefined ? (old?.flags ?? 0) : int(b.flags, "flags", 0, 2 ** 31 - 1),
      ...(name ? { additional_name: name } : {}),
    };
  };
  const put = (all: LobbyMember[], b: Fields) => {
    const at = all.findIndex((x) => x.id === String(b.id));
    const m = member(b, all[at]);
    if (at < 0 && all.length >= 1000) {
      throw invalidForm("members", "BASE_TYPE_MAX_LENGTH", "Must be 1000 or fewer in length.");
    }
    return at < 0 ? [...all, m] : all.map((x, i) => (i === at ? m : x));
  };
  const some = (v: unknown, min = 0) => {
    const all = list(v).map(object);
    if (all.length > 25 || all.length < min) {
      throw invalidForm("members", "BASE_TYPE_MAX_LENGTH", "Must be 25 or fewer in length.");
    }
    return all;
  };
  const fields = (b: Fields) => ({
    ...(b.metadata !== undefined ? { metadata: notes(b.metadata, "metadata") } : {}),
    ...(b.members !== undefined
      ? { members: some(b.members ?? []).reduce<LobbyMember[]>(put, []) }
      : {}),
    ...(b.idle_timeout_seconds != null
      ? { idle: int(b.idle_timeout_seconds, "idle_timeout_seconds", 5, 604800) }
      : {}),
    ...(b.flags != null ? { flags: int(b.flags, "flags", 0, 2 ** 31 - 1) } : {}),
  });
  const empty = (appId: ID): Lobby => ({
    id: newId(),
    app_id: appId,
    metadata: null,
    members: [],
    flags: 0,
    used: 0,
    messages: [],
  });
  /** The person must be in the lobby. */
  const inside = (c: C) => {
    const l = find(c);
    const m = l.members.find((x) => x.id === person(c));
    if (!m) {
      throw missingAccess();
    }
    return { l, m };
  };

  r.post("/lobbies", (c) =>
    json(lobby(w, save({ ...empty(appOf(c).id), ...fields(object(c.get("body"))) })), 201),
  );
  r.put("/lobbies", (c) => {
    const user = person(c);
    const appId = c.get("login")?.app_id;
    const b = object(c.get("body"));
    const secret = str(b.secret, "secret", 1, 250);
    if (!appId) {
      throw new ApiError(400, 0, "sandcord: use the token of a person");
    }
    const hash = createHash("sha256").update(secret).digest("base64url");
    const old = [...w.lobbies.values()].find((l) => l.app_id === appId && l.secret === hash) ?? {
      ...empty(appId),
      secret: hash,
    };
    const { members: _, ...more } = fields({ ...b, metadata: b.lobby_metadata });
    return json(
      lobby(
        w,
        save({
          ...old,
          ...more,
          members: put(old.members, { id: user, metadata: b.member_metadata }),
        }),
      ),
    );
  });
  const one = "/lobbies/:lobby";
  r.get(one, (c) => json(lobby(w, find(c))));
  r.patch(one, (c) => {
    const l = find(c);
    return json(lobby(w, save({ ...l, ...fields(object(c.get("body"))) })));
  });
  r.delete(one, (c) => {
    const a = appOf(c);
    const l = w.lobbies.get(c.req.param("lobby"));
    if (l?.app_id === a.id) {
      w.lobbies.delete(l.id);
    }
    return none();
  });
  r.post(`${one}/members/bulk`, (c) => {
    const l = find(c);
    const all = some(c.get("body"), 1);
    const kept = all.filter((b) => b.remove_member !== true);
    const gone = all.filter((b) => b.remove_member === true).map((b) => String(b.id));
    const n = save({
      ...l,
      members: kept.reduce<LobbyMember[]>(
        put,
        l.members.filter((m) => !gone.includes(m.id)),
      ),
    });
    return json(n.members.filter((m) => kept.some((b) => String(b.id) === m.id)));
  });
  r.put(`${one}/members/:user{\\d+}`, (c) => {
    const id = c.req.param("user");
    const l = find(c);
    const n = save({ ...l, members: put(l.members, { ...object(c.get("body")), id }) });
    return json(n.members.find((m) => m.id === id));
  });
  r.delete(`${one}/members/:user`, (c) => {
    const l = find(c);
    const id = c.req.param("user") === "@me" ? person(c) : c.req.param("user");
    save({ ...l, members: l.members.filter((m) => m.id !== id) });
    return none();
  });
  r.post(`${one}/members/:user/invites`, (c) => {
    const l = find(c);
    const id =
      c.req.param("user") === "@me" ? inside(c).m.id : w.requireUser(c.req.param("user")).id;
    if (!l.channel_id || !w.channels.has(l.channel_id)) {
      throw new ApiError(400, 0, "This lobby has no linked channel");
    }
    const i = createInvite(w, null, l.channel_id, { max_age: 3600, max_uses: 1, unique: true });
    w.invites.set(i.code, { ...i, target_ids: [id], targets_at: i.created_at });
    return json({ code: i.code });
  });
  r.patch(`${one}/channel-linking`, (c) => {
    const { l, m } = inside(c);
    const id = object(c.get("body")).channel_id;
    if (!(m.flags & CAN_LINK)) {
      throw missingPermissions();
    }
    const { channel_id: _, ...rest } = l;
    if (id == null) {
      return json(lobby(w, save(rest)));
    }
    const ch = w.guildChannel(m.id, String(id), P.MANAGE_CHANNELS);
    if (ch.type !== 0) {
      throw new ApiError(400, 50024, "Cannot execute action on this channel type");
    }
    if ([...w.lobbies.values()].some((x) => x.id !== l.id && x.channel_id === ch.id)) {
      throw invalidForm("channel_id", "BASE_TYPE_CHOICES", "This channel already has a lobby.");
    }
    return json(lobby(w, save({ ...rest, channel_id: ch.id })));
  });

  const shown = (l: Lobby, m: Lobby["messages"][number]) => ({
    id: m.id,
    type: 0,
    content: m.content,
    lobby_id: l.id,
    channel_id: l.id,
    author: wire.user(w.users.get(m.user_id)!),
    flags: m.flags,
    application_id: l.app_id,
    ...(m.additional_name ? { lobby_member: { additional_name: m.additional_name } } : {}),
    ...(m.metadata ? { metadata: m.metadata } : {}),
    ...(m.moderation ? { moderation_metadata: m.moderation } : {}),
  });
  r.get(`${one}/messages`, (c) => {
    const { l } = inside(c);
    return json(
      l.messages
        .slice(-limitOf(c, 200, 50))
        .reverse()
        .map((m) => shown(l, m)),
    );
  });
  r.post(`${one}/messages`, (c) => {
    const { l, m } = inside(c);
    const b = object(c.get("body"));
    const metadata = notes(b.metadata, "metadata");
    const x = {
      id: newId(),
      user_id: m.id,
      content: str(b.content, "content", 1, 2000),
      flags: Number(b.flags) & 4096 || 0,
      ...(m.additional_name ? { additional_name: m.additional_name } : {}),
    };
    save({ ...l, messages: [...l.messages, x].slice(-200) });
    // ponytail: one way only. Real Discord also sends the messages of the channel to the lobby.
    if (l.channel_id) {
      try {
        w.createMessage(m.id, l.channel_id, { content: x.content });
      } catch (e) {
        if (!(e instanceof ApiError)) {
          throw e;
        }
      }
    }
    w.tellApp(l.app_id, "LOBBY_MESSAGE_CREATE", {
      ...shown(l, { ...x, ...(metadata ? { metadata } : {}) }),
      timestamp: new Date().toISOString(),
    });
    return json(shown(l, { ...x, ...(metadata ? { metadata } : {}) }), 201);
  });
  r.put(`${one}/messages/:message/moderation-metadata`, (c) => {
    appOf(c);
    const l = find(c);
    const text = verdict(c.get("body"));
    if (!l.messages.some((m) => m.id === c.req.param("message"))) {
      throw unknown("Message", 10008);
    }
    save({
      ...l,
      messages: l.messages.map((m) =>
        m.id === c.req.param("message") ? { ...m, moderation: text } : m,
      ),
    });
    return none();
  });

  // ---- Accounts that a game makes for players without Discord ----
  r.put("/partner-sdk/dms/:one/:two/messages/:message/moderation-metadata", (c) => {
    const app = appOf(c);
    const pair = [c.req.param("one"), c.req.param("two")];
    const m = w.messages.get(c.req.param("message"));
    const people = m && w.channels.get(m.channel_id)?.recipient_ids;
    const text = verdict(c.get("body"));
    if (
      !m ||
      !people ||
      !pair.every((x) => people.includes(x)) ||
      pair.some((x) => x !== app.id && w.users.get(x)?.bot)
    ) {
      throw unknown("Message", 10008);
    }
    w.messages.set(m.id, { ...m, moderation: text });
    return none();
  });
  const player = (app: App, external: string): User | undefined =>
    [...w.users.values()].find((u) => u.external?.app_id === app.id && u.external.id === external);
  const tokenFor = (app: App, external: string, name?: string) => {
    let u = player(app, external);
    if (!u) {
      const made = w.createUser(
        `player_${createHash("sha256").update(external).digest("hex").slice(0, 10)}`,
        name ? { global_name: name } : {},
      );
      w.users.set(made.id, (u = { ...made, external: { app_id: app.id, id: external } }));
    } else if (name) {
      u = w.editUser(u.id, { global_name: name });
    }
    const scopes = ["identify", "openid", "sdk.social_layer"];
    const { refresh_token, ...t } = giveLogin(w, app.id, u.id, scopes);
    return json({
      ...t,
      refresh_token: null,
      id_token: idToken(w, app.id, u.id, scopes),
      scopes,
      expires_at_s: Math.floor(Date.now() / 1000) + t.expires_in,
    });
  };
  const forget = (app: App, external: string) => {
    const u = player(app, external);
    if (!u) {
      throw unknown("User", 10013);
    }
    dropLogins(w, app.id, u.id);
    const { external: _, ...rest } = u;
    w.users.set(u.id, rest);
    return none();
  };
  /** The game's own login. We do not check it, because we do not know the other company. */
  const outside = (c: C): [App, string] => {
    const b = object(c.get("body"));
    const who = clientOf(c, w);
    if (!who) {
      throw new ApiError(401, 0, "401: Unauthorized");
    }
    if (!AUTH.includes(b.external_auth_type)) {
      throw invalidForm(
        "external_auth_type",
        "BASE_TYPE_CHOICES",
        `Value must be one of (${AUTH.join(", ")}).`,
      );
    }
    const text = str(b.external_auth_token, "external_auth_token", 1, 10240);
    // An OpenID token names the player. For all others, the token itself is the name.
    try {
      const { sub } = JSON.parse(Buffer.from(text.split(".")[1]!, "base64url").toString());
      if (typeof sub === "string" && sub) {
        return [who.app, sub];
      }
    } catch {
      /* It is not an OpenID token. */
    }
    return [who.app, createHash("sha256").update(text).digest("hex")];
  };
  r.post("/partner-sdk/token", (c) => tokenFor(...outside(c)));
  r.post("/partner-sdk/provisional-accounts/unmerge", (c) => forget(...outside(c)));
  r.post("/partner-sdk/token/bot", (c) => {
    const app = appOf(c);
    const b = object(c.get("body"));
    return tokenFor(
      app,
      str(b.external_user_id, "external_user_id", 1, 1024),
      b.preferred_global_name
        ? str(b.preferred_global_name, "preferred_global_name", 1, 32)
        : undefined,
    );
  });
  r.post("/partner-sdk/provisional-accounts/unmerge/bot", (c) =>
    forget(appOf(c), str(object(c.get("body")).external_user_id, "external_user_id", 1, 1024)),
  );

  // ---- Activities ----
  r.get("/applications/:app/activity-instances/:instance", (c) => {
    const app = ownApp(c);
    const a = w.activities.get(c.req.param("instance"));
    if (!a || a.application_id !== app.id) {
      throw new ApiError(404, 0, "404: Not Found");
    }
    return json(a);
  });
  r.post("/applications/:app/attachment", (c) => {
    const app = ownApp(c);
    const file = c.get("uploads").find((x) => x.field === "file");
    if (!file) {
      throw invalidForm("file", "BASE_TYPE_REQUIRED", "This field is required");
    }
    return json({ attachment: wire.attachment(w, app.id, w.storeFiles(app.id, [file])[0]!) });
  });
}
