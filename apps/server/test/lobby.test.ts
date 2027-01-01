// Lobbies, game accounts, activities and activity files.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { giveLogin } from "../src/features/oauth.ts";
import { BOT, Client, setup, TOKEN } from "./helpers.ts";
import { check } from "./spec.ts";

let s: ReturnType<typeof setup>;
let g: string;
let you: string;
let bob: string;
let alice: string;
let tokens: Record<string, string> = {};
beforeAll(() => {
  s = setup();
  g = s.guildId;
  s.world.ensureApp(BOT);
  you = s.world.guilds.get(g)!.owner_id;
  bob = s.userId("bob");
  alice = s.userId("alice");
  for (const u of [you, bob, alice]) {
    tokens[u] = giveLogin(s.world, BOT, u, ["identify", "sdk.social_layer"]).access_token;
  }
});
afterAll(() => s.stop());
const as = async (user: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.url}/api/v10${path}`, {
    method,
    headers: {
      authorization: `Bearer ${tokens[user] ?? user}`,
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const json = text ? JSON.parse(text) : null;
  if (r.ok) {
    expect(check(method, path, r.status, json)).toEqual([]);
  }
  return { status: r.status, body: json };
};

test("a bot makes a lobby and changes its members", async () => {
  const made = await s.api("POST", "/lobbies", {
    metadata: { map: "ice" },
    members: [
      { id: bob, flags: 1 },
      { id: alice, additional_name: "Al" },
    ],
  });
  const path = `/lobbies/${made.body.id}`;
  expect(made.status).toBe(201);
  expect(made.body).toMatchObject({
    application_id: BOT,
    metadata: { map: "ice" },
    members: [
      { id: bob, flags: 1, metadata: null },
      { id: alice, flags: 0, additional_name: "Al" },
    ],
  });
  expect(
    (await s.api("PATCH", path, { metadata: { map: "sand" }, members: [{ id: bob, flags: 1 }] }))
      .body.members,
  ).toHaveLength(1);
  expect(
    (await s.api("PUT", `${path}/members/${alice}`, { metadata: { team: "red" } })).body,
  ).toEqual({ id: alice, metadata: { team: "red" }, flags: 0 });
  expect(
    (
      await s.api("POST", `${path}/members/bulk`, [{ id: you }, { id: alice, remove_member: true }])
    ).body.map((m: any) => m.id),
  ).toEqual([you]);
  expect(
    (await s.api("POST", `${path}/members/bulk`, [{ id: "123456789012345678" }])).body.code,
  ).toBe(10013);
  expect((await s.api("DELETE", `${path}/members/${you}`)).status).toBe(204);
  expect((await s.api("GET", path)).body.members.map((m: any) => m.id)).toEqual([bob]);
  expect((await s.api("PATCH", path, { metadata: { a: "x".repeat(1001) } })).status).toBe(400);
  expect(
    (await s.api("POST", "/lobbies", { members: Array.from({ length: 26 }, () => ({ id: bob })) }))
      .status,
  ).toBe(400);
  expect((await s.api("DELETE", path)).status).toBe(204);
  expect((await s.api("DELETE", path)).status).toBe(204);
  expect((await s.api("GET", path)).body.code).toBe(10031);
});

test("people join with a secret, talk, and link a channel", async () => {
  const one = (await as(bob, "PUT", "/lobbies", { secret: "room-1", lobby_metadata: { a: "1" } }))
    .body;
  const path = `/lobbies/${one.id}`;
  expect((await as(alice, "PUT", "/lobbies", { secret: "room-1" })).body).toMatchObject({
    id: one.id,
    members: [{ id: bob }, { id: alice }],
  });
  expect((await s.api("PUT", "/lobbies", { secret: "room-1" })).status).toBe(403);
  expect((await as(you, "GET", `${path}/messages`)).status).toBe(403);
  expect(
    (await as(you, "PATCH", `${path}/channel-linking`, { channel_id: s.channelId })).status,
  ).toBe(403);
  await s.api("PUT", `${path}/members/${you}`, { flags: 1, additional_name: "Boss" });
  expect((await s.api("POST", `${path}/members/${alice}/invites`)).status).toBe(400); // No channel yet.
  expect(
    (await as(you, "PATCH", `${path}/channel-linking`, { channel_id: s.channelId })).body
      .linked_channel.id,
  ).toBe(s.channelId);
  const m = await as(you, "POST", `${path}/messages`, { content: "hello lobby" });
  expect(m.status).toBe(201);
  expect(m.body).toMatchObject({
    content: "hello lobby",
    lobby_id: one.id,
    channel_id: one.id,
    author: { id: you },
    lobby_member: { additional_name: "Boss" },
    application_id: BOT,
  });
  expect(s.world.history(null, s.channelId).some((x) => x.content === "hello lobby")).toBe(true);
  expect(
    (await s.api("PUT", `${path}/messages/${m.body.id}/moderation-metadata`, { verdict: "ok" }))
      .status,
  ).toBe(204);
  expect(
    (
      await s.api("PUT", `${path}/messages/${m.body.id}/moderation-metadata`, {
        a: "1",
        b: "1",
        c: "1",
        d: "1",
        e: "1",
        f: "1",
      })
    ).status,
  ).toBe(400);
  expect((await as(bob, "GET", `${path}/messages?limit=1`)).body[0].moderation_metadata).toEqual({
    verdict: "ok",
  });
  expect((await as(bob, "POST", `${path}/messages`, { content: "" })).status).toBe(400);
  const { code } = (await as(alice, "POST", `${path}/members/@me/invites`)).body;
  expect(s.world.invites.get(code)).toMatchObject({
    max_uses: 1,
    max_age: 3600,
    target_ids: [alice],
  });
  expect(
    (await as(you, "PATCH", `${path}/channel-linking`, {})).body.linked_channel,
  ).toBeUndefined();
  expect((await as(alice, "DELETE", `${path}/members/@me`)).status).toBe(204);
  expect(JSON.stringify(s.log.entries)).not.toContain("room-1");
});

test("a game makes an account for a player without Discord", async () => {
  const t = (
    await s.api("POST", "/partner-sdk/token/bot", {
      external_user_id: "player-7",
      preferred_global_name: "Player Seven",
    })
  ).body;
  expect((await as(t.access_token, "GET", "/users/@me")).body.global_name).toBe("Player Seven");
  const again = (await s.api("POST", "/partner-sdk/token/bot", { external_user_id: "player-7" }))
    .body;
  expect((await as(again.access_token, "GET", "/users/@me")).body.id).toBe(
    (await as(t.access_token, "GET", "/users/@me")).body.id,
  );
  expect(
    (
      await s.api("POST", "/partner-sdk/provisional-accounts/unmerge/bot", {
        external_user_id: "player-7",
      })
    ).status,
  ).toBe(204);
  expect((await as(t.access_token, "GET", "/users/@me")).status).toBe(401);
  const send = (path: string, body: object) =>
    fetch(`${s.url}/api/v10/partner-sdk/${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });
  const good = {
    client_id: BOT,
    client_secret: "x",
    external_auth_token: "abc",
    external_auth_type: "OIDC",
  };
  expect(((await (await send("token", good)).json()) as any).id_token).toBeString();
  expect((await send("token", { ...good, external_auth_type: "MAGIC" })).status).toBe(400);
  expect((await send("provisional-accounts/unmerge", good)).status).toBe(204);
  expect(JSON.stringify(s.log.entries)).not.toContain(t.access_token);
});

test("moderation notes on a private message", async () => {
  const dm = s.world.openDm(bob, alice);
  const m = s.world.createMessage(bob, dm.id, { content: "hi" });
  expect(
    (
      await s.api("PUT", `/partner-sdk/dms/${bob}/${alice}/messages/${m.id}/moderation-metadata`, {
        a: "b",
      })
    ).status,
  ).toBe(204);
  expect(
    (
      await s.api("PUT", `/partner-sdk/dms/${bob}/${you}/messages/${m.id}/moderation-metadata`, {
        a: "b",
      })
    ).status,
  ).toBe(404);
});

test("a button opens an activity, and the bot can read who plays", async () => {
  const bot = await new Client(s.url).login(1);
  await bot.event("GUILD_CREATE");
  s.world.apps.get(BOT)!.commands.push({
    id: "123456789012345678",
    guild_id: null,
    body: { name: "play", type: 1, description: "x" },
  } as any);
  const run = fetch(`${s.url}/sandcord/interaction`, {
    method: "POST",
    body: JSON.stringify({
      type: 2,
      user_id: bob,
      channel_id: s.channelId,
      app_id: BOT,
      command_id: "123456789012345678",
    }),
  }).then((r) => r.json() as any);
  const i = (await bot.event("INTERACTION_CREATE")).d;
  const answer = await fetch(
    `${s.url}/api/v10/interactions/${i.id}/${i.token}/callback?with_response=true`,
    {
      method: "POST",
      body: JSON.stringify({ type: 12 }),
      headers: { "content-type": "application/json" },
    },
  ).then((r) => r.json() as any);
  const id = answer.resource.activity_instance.id;
  expect((await run).activity.instance_id).toBe(id);
  expect((await s.api("GET", `/applications/${BOT}/activity-instances/${id}`)).body).toMatchObject({
    application_id: BOT,
    instance_id: id,
    location: { kind: "gc", channel_id: s.channelId, guild_id: g },
    users: [bob],
  });
  const change = (user_id: string, on: boolean) =>
    fetch(`${s.url}/sandcord/activity`, {
      method: "POST",
      body: JSON.stringify({ instance_id: id, user_id, on }),
    });
  await change(alice, true);
  expect((await s.api("GET", `/applications/${BOT}/activity-instances/${id}`)).body.users).toEqual([
    bob,
    alice,
  ]);
  await change(alice, false);
  await change(bob, false);
  expect((await s.api("GET", `/applications/${BOT}/activity-instances/${id}`)).status).toBe(404);
  bot.ws.close();
});

test("an activity uploads a file", async () => {
  const f = new FormData();
  f.set("file", new File(["picture"], "shot.png", { type: "image/png" }));
  const r = await fetch(`${s.url}/api/v10/applications/${BOT}/attachment`, {
    method: "POST",
    body: f,
    headers: { authorization: `Bot ${TOKEN}` },
  });
  const body = (await r.json()) as any;
  expect(check("POST", `/applications/${BOT}/attachment`, r.status, body)).toEqual([]);
  expect(await (await fetch(body.attachment.url)).text()).toBe("picture");
});
