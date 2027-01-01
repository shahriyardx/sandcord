// Problems that a review found. Each test failed before its fix.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { launch } from "../src/features/lobbies.ts";
import { giveLogin } from "../src/features/oauth.ts";
import { startServer } from "../src/server.ts";
import { openDb } from "../src/store.ts";
import { World } from "../src/world.ts";
import { BOT, Client, setup, TOKEN } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let g: string;
let bob: string;
let alice: string;
beforeEach(() => {
  s = setup();
  g = s.guildId;
  s.world.ensureApp(BOT);
  bob = s.userId("bob");
  alice = s.userId("alice");
  s.world.setMemberRole(null, g, BOT, admin(), true);
});
afterEach(() => s.stop());
const admin = () => s.world.createRole(g, "Admin", { permissions: "8" }).id;
const control = (path: string, body: object) =>
  fetch(`${s.url}/sandcord/${path}`, { method: "POST", body: JSON.stringify(body) }).then(
    async (r) => ({ status: r.status, body: (await r.json()) as any }),
  );
const voice = () => s.world.channelsOf(g).find((c) => c.type === 2)!;

test("an invite with an unknown target is refused and leaves nothing behind", async () => {
  expect((await s.api("POST", `/channels/${s.channelId}/invites`, { target_type: 3 })).status).toBe(
    400,
  );
  expect((await s.api("GET", `/guilds/${g}/invites`)).status).toBe(200);
});

test("the login page also opens at /api/oauth2/authorize", async () => {
  for (const at of ["/oauth2/authorize", "/api/oauth2/authorize", "/api/v10/oauth2/authorize"]) {
    const r = await fetch(`${s.url}${at}?client_id=${BOT}`);
    expect([at, r.status, r.headers.get("content-type")]).toEqual([
      at,
      200,
      "text/html; charset=utf-8",
    ]);
  }
});

test("a failed step leaves the same data in memory and in the file", () => {
  const w = new World(openDb(":memory:"));
  const before = [...w.users.keys()];
  const first = w.users.get(before[0]!)!;
  expect(() =>
    w.atomic(() => {
      w.createUser("ghost");
      w.users.set(first.id, { ...first, username: "changed" });
      w.users.delete(before[1]!);
      throw new Error("no");
    }),
  ).toThrow("no");
  expect([...w.users.keys()].sort()).toEqual(before.sort());
  expect(w.users.get(first.id)!.username).toBe(first.username);
});

test("a person does not join when the rest of the request is wrong", async () => {
  const carl = s.world.createUser("carl");
  const { access_token } = giveLogin(s.world, BOT, carl.id, ["guilds.join"]);
  const seen: string[] = [];
  s.world.onEvent((e) => seen.push(e.t));
  expect(
    (
      await s.api("PUT", `/guilds/${g}/members/${carl.id}`, {
        access_token,
        roles: ["123456789012345678"],
      })
    ).status,
  ).toBe(404);
  expect([s.world.member(g, carl.id), seen]).toEqual([undefined, []]);
  const app = s.world.createApp("late").id;
  s.world.leave(g, app);
  seen.length = 0;
  const r = await control("oauth2/authorize", {
    user_id: s.world.guilds.get(g)!.owner_id,
    client_id: app,
    scope: "bot webhook.incoming",
    guild_id: g,
    channel_id: "123456789012345678",
    response_type: "code",
    redirect_uri: "http://localhost:3000/",
  });
  expect([r.status, s.world.member(g, app), seen]).toEqual([404, undefined, []]);
});

test("a refused list of role data does not become active", async () => {
  const x = { type: 1, key: "a", name: "A", description: "a" };
  const path = `/applications/${BOT}/role-connections/metadata`;
  expect((await s.api("PUT", path, [x, x])).status).toBe(400);
  expect((await s.api("GET", path)).body).toEqual([]);
});

test("a person who leaves the server also leaves its threads", async () => {
  const t = (await s.api("POST", `/channels/${s.channelId}/threads`, { name: "talk", type: 12 }))
    .body;
  await s.api("PUT", `/channels/${t.id}/thread-members/${bob}`);
  const removed: any[] = [];
  s.world.onEvent((e) => {
    if (e.t === "THREAD_MEMBERS_UPDATE") {
      removed.push(e.d);
    }
  });
  await s.api("DELETE", `/guilds/${g}/members/${bob}`);
  expect(removed).toMatchObject([{ id: t.id, removed_member_ids: [bob] }]);
  const r = await s.api("GET", `/channels/${t.id}/thread-members?with_member=true`);
  expect([r.status, r.body.map((m: any) => m.user_id)]).toEqual([200, [BOT]]);
});

test("a browser app can log in from an address that the app has saved, and from no other", async () => {
  s.world.apps.get(BOT)!.redirect_uris = ["http://localhost:3000/callback"];
  const { access_token } = giveLogin(s.world, BOT, bob, ["identify"]);
  const mine = "http://localhost:3000";
  const ask = (path: string, origin: string, init: RequestInit = {}) =>
    fetch(`${s.url}${path}`, { ...init, headers: { origin, ...(init.headers as object) } });
  const pre = await ask("/api/v10/users/@me", mine, {
    method: "OPTIONS",
    headers: {
      "access-control-request-method": "GET",
      "access-control-request-headers": "authorization",
    },
  });
  expect([
    pre.status,
    pre.headers.get("access-control-allow-origin"),
    pre.headers.get("access-control-allow-headers"),
  ]).toEqual([204, mine, "authorization, content-type"]);
  const bearer = { headers: { authorization: `Bearer ${access_token}` } };
  const r = await ask("/api/v10/users/@me", mine, bearer);
  expect([
    r.status,
    r.headers.get("access-control-allow-origin"),
    ((await r.json()) as any).id,
  ]).toEqual([200, mine, bob]);
  expect(
    (
      await ask("/api/oauth2/token", mine, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: "x",
          client_secret: "x",
          client_id: BOT,
        }),
      })
    ).status,
  ).toBe(400);
  // Everything else stays closed.
  expect((await ask("/api/v10/users/@me", "https://evil.example", bearer)).status).toBe(403);
  expect((await ask("/api/oauth2/token", "https://evil.example", { method: "POST" })).status).toBe(
    403,
  );
  expect(
    (await ask("/api/v10/users/@me", mine, { headers: { authorization: `Bot ${TOKEN}` } })).status,
  ).toBe(403);
  expect((await ask("/sandcord/state", mine)).status).toBe(403);
  expect((await ask("/sandcord/reset", mine, { method: "OPTIONS" })).status).toBe(403);
});

test("a browser login stays inside its own app, and the origin null is never good", async () => {
  const mine = "http://localhost:3000";
  const other = s.world.createApp("other");
  s.world.apps.get(BOT)!.redirect_uris = [`${mine}/callback`, "myapp://callback"];
  const token = (
    app: string,
    origin: string,
    body: Record<string, string>,
    headers: Record<string, string> = {},
  ) =>
    fetch(`${s.url}/api/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({ client_id: app, ...body }),
      headers: { origin, ...headers },
    }).then((r) => r.status);
  const get = (origin: string, app: string) =>
    fetch(`${s.url}/api/v10/users/@me`, {
      headers: {
        origin,
        authorization: `Bearer ${giveLogin(s.world, app, bob, ["identify"]).access_token}`,
      },
    }).then((r) => r.status);
  const code = { grant_type: "authorization_code", code: "x" };
  const refresh = { grant_type: "refresh_token", refresh_token: "x", client_secret: "x" };
  expect([await token(BOT, "null", code), await get("null", BOT)]).toEqual([403, 403]);
  expect([await token(other.id, mine, code), await get(mine, other.id)]).toEqual([403, 403]);
  // This grant gives a token of the owner with no consent, so a website cannot use it.
  expect(await token(BOT, mine, { grant_type: "client_credentials", client_secret: "x" })).toBe(
    403,
  );
  expect(await token(BOT, mine, code, { authorization: `Basic ${btoa(`${other.id}:x`)}` })).toBe(
    403,
  );
  // A person's token does not open the calls that read no token.
  const bearer = {
    authorization: `Bearer ${giveLogin(s.world, BOT, bob, ["identify"]).access_token}`,
  };
  for (const app of [BOT, other.id]) {
    expect(
      await token(app, mine, { grant_type: "client_credentials", client_secret: "x" }, bearer),
    ).toBe(403);
  }
  for (const path of ["%74oken", "token/", "/token"]) {
    const r = await fetch(`${s.url}/api/oauth2/${path}`, {
      method: "POST",
      body: new URLSearchParams({
        client_id: other.id,
        grant_type: "client_credentials",
        client_secret: "x",
      }),
      headers: { origin: mine, ...bearer },
    });
    expect([path, r.ok]).toEqual([path, false]);
  }
  expect(
    (
      await fetch(`${s.url}/api/v10/partner-sdk/token`, {
        method: "POST",
        body: "{}",
        headers: { origin: mine, ...bearer },
      })
    ).status,
  ).toBe(403);
  expect([await token(BOT, mine, refresh), await get(mine, BOT)]).toEqual([400, 200]);
});

test("a command with bad places is refused, and the menu still works", async () => {
  for (const bad of [{ contexts: 5 }, { contexts: [7] }, { integration_types: "0" }]) {
    expect(
      (
        await s.api("POST", `/applications/${BOT}/commands`, {
          name: "x",
          description: "x",
          ...bad,
        })
      ).status,
    ).toBe(400);
  }
  expect(
    (
      await s.api("POST", `/applications/${BOT}/commands`, {
        name: "ok",
        description: "x",
        contexts: [0, 1, 2],
        integration_types: [0, 1],
      })
    ).status,
  ).toBe(201);
  expect((await fetch(`${s.url}/sandcord/commands/${s.channelId}?user=${bob}`)).status).toBe(200);
});

test("the events and activities of a deleted channel end", async () => {
  const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  const c = voice();
  const e = (
    await s.api("POST", `/guilds/${g}/scheduled-events`, {
      name: "Talk",
      privacy_level: 2,
      entity_type: 2,
      channel_id: c.id,
      scheduled_start_time: at(1),
    })
  ).body;
  launch(s.world, BOT, c.id, bob);
  const seen: any[] = [];
  s.world.onEvent((x) => {
    if (x.t.startsWith("GUILD_SCHEDULED")) {
      seen.push([x.t, x.d.status]);
    }
  });
  await s.api("DELETE", `/channels/${c.id}`);
  expect(seen).toEqual([["GUILD_SCHEDULED_EVENT_UPDATE", 4]]);
  expect(
    (await s.api("GET", `/guilds/${g}/scheduled-events`)).body.map((x: any) => x.id),
  ).not.toContain(e.id);
  expect(s.world.activities.size).toBe(0);
  expect(() => launch(s.world, BOT, c.id, bob)).toThrow("Unknown Channel");
});

test("a bot that changes its voice channel gets one address, not two", async () => {
  const c = new Client(s.url);
  const other = s.world.createChannel(g, "two", { type: 2 });
  await c.login(1);
  await c.event("GUILD_CREATE");
  const join = (channel_id: string) =>
    c.send(4, { guild_id: g, channel_id, self_mute: false, self_deaf: false });
  const count = () => c.got.filter((p) => p.t === "VOICE_SERVER_UPDATE").length;
  join(voice().id);
  await c.event("VOICE_SERVER_UPDATE");
  join(other.id);
  await Bun.sleep(150);
  expect(count()).toBe(2);
  join(other.id);
  await Bun.sleep(150); // It asks again, so it needs a new address.
  expect(count()).toBe(3);
  c.ws.close();
});

test("with a password, the address of a webhook works", async () => {
  const p = startServer({ port: 0, password: "pass word" });
  const w = p.world;
  const api = `${p.url}/pass%20word/api/v10`;
  const at = w.guilds.values().next().value!.system_channel_id!;
  try {
    w.ensureApp(BOT);
    w.setMemberRole(
      null,
      w.guilds.values().next().value!.id,
      BOT,
      w.createRole(w.guilds.values().next().value!.id, "A", { permissions: "8" }).id,
      true,
    );
    const h = (await fetch(`${api}/channels/${at}/webhooks`, {
      method: "POST",
      body: '{"name":"hook"}',
      headers: { authorization: `Bot ${TOKEN}`, "content-type": "application/json" },
    }).then((r) => r.json())) as any;
    expect(
      (
        await fetch(h.url, {
          method: "POST",
          body: '{"content":"hi"}',
          headers: { "content-type": "application/json" },
        })
      ).status,
    ).toBe(204);
    const log = JSON.stringify(p.log.entries);
    expect([log.includes(h.token), log.includes("pass%20word")]).toEqual([false, false]);
  } finally {
    await p.stop();
  }
});

test("odd input gives 400, never 500", async () => {
  const h = (await s.api("POST", `/channels/${s.channelId}/webhooks`, { name: "h" })).body;
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const e = (await s.api("POST", `/guilds/${g}/emojis`, { name: "aa", image: png })).body;
  const m = s.world.createMessage(bob, s.channelId, { content: "x" });
  await s.api("PUT", `/channels/${s.channelId}/pins/${m.id}`);
  expect(
    (await s.api("POST", `/webhooks/${h.id}/${h.token}/slack`, { text: "a", attachments: "x" }))
      .status,
  ).toBe(400);
  expect((await s.api("PATCH", `/guilds/${g}/emojis/${e.id}`, { roles: 5 })).status).toBe(400);
  expect((await s.api("GET", `/channels/${s.channelId}/messages/pins?before=abc`)).status).toBe(
    400,
  );
  expect(
    (
      await fetch(`${s.url}/api/oauth2/token/revoke`, {
        method: "POST",
        body: "null",
        headers: { "content-type": "application/json", authorization: `Basic ${btoa(`${BOT}:x`)}` },
      })
    ).status,
  ).toBe(400);
});

test("a login code ends when all data is deleted", async () => {
  const r = await control("oauth2/authorize", {
    user_id: bob,
    client_id: BOT,
    scope: "openid identify",
    response_type: "code",
    redirect_uri: "http://localhost:3000/",
  });
  s.world.reset();
  const t = await fetch(`${s.url}/api/oauth2/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: new URL(r.body.location).searchParams.get("code")!,
      redirect_uri: "http://localhost:3000/",
    }),
    headers: { authorization: `Basic ${btoa(`${BOT}:x`)}` },
  });
  expect([t.status, ((await t.json()) as any).error]).toEqual([400, "invalid_grant"]);
});

test("a bot cannot mark messages in a private chat of another bot", async () => {
  const other = s.world.createApp("other").id;
  const dm = s.world.openDm(other, bob);
  const m = s.world.createMessage(other, dm.id, { content: "secret" });
  expect(
    (
      await s.api("PUT", `/partner-sdk/dms/${other}/${bob}/messages/${m.id}/moderation-metadata`, {
        a: "b",
      })
    ).status,
  ).toBe(404);
});

test("tokens of webhooks and interactions stay out of the log", async () => {
  const h = (await s.api("POST", `/channels/${s.channelId}/webhooks`, { name: "h" })).body;
  await s.api("GET", `/channels/${s.channelId}/webhooks`);
  await s.api("POST", `/webhooks/${h.id}/${h.token}`, { content: "x" });
  expect(JSON.stringify(s.log.entries)).not.toContain(h.token);
});
