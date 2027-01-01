// Group chats. An app makes them for people who gave it the scope "gdm.join".
import { newId } from "../ids.ts";
import { type C, type Kit, list, none, object, type Router } from "../rest.ts";
import { ApiError, type Channel, type ID } from "../types.ts";
import * as wire from "../wire.ts";
import { missingPermissions, str, type World } from "../world.ts";
import { findLogin } from "./oauth.ts";

const MOST = 10;
/** The person of this token, who let the app do this. */
function personOf(w: World, app: ID, token: unknown): ID {
  const login = typeof token === "string" ? findLogin(w, token) : undefined;
  if (!login || login.app_id !== app) {
    throw new ApiError(400, 50025, "Invalid OAuth2 access token");
  }
  if (!login.scopes.includes("gdm.join")) {
    throw new ApiError(400, 50026, "Missing required OAuth2 scope");
  }
  return login.user_id;
}
const changed = (w: World, c: Channel) => {
  w.channels.set(c.id, c);
  w.emit({ t: "CHANNEL_UPDATE", guild_id: null, channel_id: c.id, d: wire.channel(w, c) });
  return c;
};

export function makeGroup(w: World, app: ID, b: Record<string, any>): Channel {
  const people = [...new Set(list(b.access_tokens).map((t) => personOf(w, app, t)))];
  if (people.length < 1 || people.length > MOST - 1) {
    throw new ApiError(400, 30004, `Maximum number of recipients reached (${MOST})`);
  }
  if (
    [...w.channels.values()].filter((c) => c.type === 3 && c.group!.owner_id === app).length >= 10
  ) {
    throw new ApiError(400, 30011, "Maximum number of group DMs reached (10)");
  }
  const nicks = Object.fromEntries(
    Object.entries(object(b.nicks ?? {}))
      .filter(([id]) => people.includes(id))
      .map(([id, n]) => [id, str(n, `nicks.${id}`, 1, 32)]),
  );
  const c: Channel = {
    id: newId(),
    guild_id: null,
    type: 3,
    name: "",
    topic: null,
    position: 0,
    parent_id: null,
    overwrites: [],
    last_message_id: null,
    recipient_ids: [app, ...people],
    group: { owner_id: app, icon: null, nicks },
  };
  w.channels.set(c.id, c);
  w.emit({ t: "CHANNEL_CREATE", guild_id: null, channel_id: c.id, d: wire.channel(w, c) });
  return c;
}
/** A person leaves, or somebody takes them out. The group ends with the last person. */
export function leaveGroup(w: World, c: Channel, user: ID, by: ID): void {
  if (!c.recipient_ids!.includes(user)) {
    throw new ApiError(404, 10013, "Unknown User");
  }
  w.post(c, by, { type: 2, mention_ids: [user] });
  const left = c.recipient_ids!.filter((id) => id !== user);
  w.emit({
    t: "CHANNEL_DELETE",
    guild_id: null,
    channel_id: c.id,
    only_app: user,
    d: wire.channel(w, c, user),
  });
  if (left.length) {
    changed(w, { ...w.channels.get(c.id)!, recipient_ids: left });
    return;
  }
  for (const m of [...w.messages.values()]) {
    if (m.channel_id === c.id) {
      w.forget(m);
    }
  }
  w.channels.delete(c.id);
}
export function editGroup(w: World, c: Channel, b: Record<string, any>): Channel {
  return changed(w, {
    ...c,
    ...(b.name !== undefined ? { name: b.name ? str(b.name, "name", 1, 100) : "" } : {}),
    ...(b.icon !== undefined
      ? { group: { ...c.group!, icon: w.files.putImage("channel-icons", c.id, b.icon) } }
      : {}),
  });
}

export function groups(r: Router, { world: w, me, self }: Kit): void {
  const find = (c: C) => {
    const x = w.channel(me(c), c.req.param("channel")!);
    if (x.type !== 3) {
      throw new ApiError(400, 50024, "Cannot execute action on this channel type");
    }
    return x;
  };
  r.put("/channels/:channel/recipients/:user", (c) => {
    const x = find(c);
    const user = c.req.param("user");
    const b = object(c.get("body"));
    if (personOf(w, self(c), b.access_token) !== user) {
      throw new ApiError(400, 50025, "Invalid OAuth2 access token");
    }
    if (x.recipient_ids!.includes(user)) {
      return none();
    }
    if (x.recipient_ids!.length >= MOST) {
      throw new ApiError(400, 30004, `Maximum number of recipients reached (${MOST})`);
    }
    const next = changed(w, {
      ...x,
      recipient_ids: [...x.recipient_ids!, user],
      group: {
        ...x.group!,
        nicks: { ...x.group!.nicks, ...(b.nick ? { [user]: str(b.nick, "nick", 1, 32) } : {}) },
      },
    });
    w.post(next, self(c), { type: 1, mention_ids: [user] });
    return none();
  });
  r.delete("/channels/:channel/recipients/:user", (c) => {
    const x = find(c);
    const user = c.req.param("user") === "@me" ? self(c) : c.req.param("user");
    if (user !== me(c) && x.group!.owner_id !== me(c)) {
      throw missingPermissions();
    }
    leaveGroup(w, x, user, self(c));
    return none();
  });
}
