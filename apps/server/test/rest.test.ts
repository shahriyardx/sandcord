import { afterEach, beforeEach, expect, test } from "bun:test";
import { BOT, setup, TOKEN } from "./helpers.ts";

let s: ReturnType<typeof setup>;
beforeEach(() => {
  s = setup();
});
afterEach(() => s.stop());

test("a bot logs in, and JSON has the exact type that discord.py needs", async () => {
  const r = await s.api("GET", "/users/@me");
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ id: BOT, bot: true });
  expect(r.headers.get("content-type")).toBe("application/json");
  expect(r.headers.get("x-ratelimit-remaining")).toBe("49");
  expect((await s.api("GET", "/gateway/bot")).body.url).toBe(
    `${s.url.replace("http", "ws")}/gateway`,
  );
});

test("a bad token gives 401", async () => {
  expect((await s.api("GET", "/users/@me", undefined, { authorization: "Bot x.y.z" })).status).toBe(
    401,
  );
});

test("an unknown route says that it is not supported", async () => {
  const r = await s.api("GET", "/guilds/1/no-such-thing");
  expect(r.status).toBe(404);
  expect(r.body.message).toBe("sandcord: GET /guilds/1/no-such-thing is not supported yet");
});

test("send, read, edit and delete a message", async () => {
  const path = `/channels/${s.channelId}/messages`;
  const sent = await s.api("POST", path, { content: "hello", nonce: "n1" });
  expect(sent.body).toMatchObject({
    content: "hello",
    nonce: "n1",
    author: { id: BOT },
    channel_id: s.channelId,
  });
  expect(
    (await s.api("PATCH", `${path}/${sent.body.id}`, { content: "changed" })).body.content,
  ).toBe("changed");
  expect((await s.api("GET", `${path}?limit=1`)).body[0].content).toBe("changed");
  expect((await s.api("DELETE", `${path}/${sent.body.id}`)).status).toBe(204);
  expect((await s.api("GET", `${path}/${sent.body.id}`)).body.code).toBe(10008);
});

test("a bot sends an embed through a form", async () => {
  const form = new FormData();
  form.set("payload_json", JSON.stringify({ embeds: [{ title: "Hi" }] }));
  const r = await fetch(`${s.url}/api/v10/channels/${s.channelId}/messages`, {
    method: "POST",
    body: form,
    headers: { authorization: `Bot ${TOKEN}` },
  });
  expect((await r.json()).embeds).toEqual([{ type: "rich", title: "Hi" }]);
});

test("a message also works as a plain web form, as py-cord sends it", async () => {
  const r = await fetch(`${s.url}/api/v10/channels/${s.channelId}/messages`, {
    method: "POST",
    body: new URLSearchParams({ payload_json: JSON.stringify({ content: "hi" }) }),
    headers: { authorization: `Bot ${TOKEN}` },
  });
  expect((await r.json()).content).toBe("hi");
});

test("bad input gives a Discord error, not a crash", async () => {
  const path = `/channels/${s.channelId}/messages`;
  expect((await s.api("POST", path, "{broken")).body.code).toBe(50109);
  expect((await s.api("POST", path, [])).body.code).toBe(50035);
  expect((await s.api("POST", path, {})).body.code).toBe(50006);
  expect(
    (await s.api("POST", path, { content: "x".repeat(2001) })).body.errors.content._errors[0].code,
  ).toBe("BASE_TYPE_MAX_LENGTH");
  expect((await s.api("GET", `${path}?limit=0`)).status).toBe(400);
  expect((await s.api("GET", `${path}?before=abc`)).status).toBe(400);
  expect((await s.api("GET", "/channels/123")).body.code).toBe(10003);
});

test("an emoji in the address works", async () => {
  const m = s.world.createMessage(s.userId("bob"), s.channelId, { content: "vote" });
  const path = `/channels/${s.channelId}/messages/${m.id}/reactions/${encodeURIComponent("👍")}/@me`;
  expect((await s.api("PUT", path)).status).toBe(204);
  expect(
    (await s.api("GET", `/channels/${s.channelId}/messages/${m.id}`)).body.reactions[0],
  ).toMatchObject({ emoji: { name: "👍" }, count: 1, me: true });
  expect((await s.api("DELETE", path)).status).toBe(204);
});

test("role order gives 403 with code 50013", async () => {
  const r = await s.api("DELETE", `/guilds/${s.guildId}/members/${s.userId("alice")}`);
  expect([r.status, r.body.code]).toEqual([403, 50013]);
  expect((await s.api("GET", `/guilds/${s.guildId}/members/${BOT}`)).body.user.id).toBe(BOT);
});

test("the ban reason is decoded", async () => {
  const bob = s.userId("bob");
  await s.api(
    "PUT",
    `/guilds/${s.guildId}/bans/${bob}`,
    {},
    { "x-audit-log-reason": encodeURIComponent("spam é") },
  );
  expect((await s.api("GET", `/guilds/${s.guildId}/bans/${bob}`)).body).toMatchObject({
    reason: "spam é",
    user: { id: bob },
  });
});

test("commands are saved and keep their ids", async () => {
  const path = `/applications/${BOT}/commands`;
  const first = await s.api("PUT", path, [{ name: "ping", description: "Pong" }]);
  const again = await s.api("PUT", path, [
    { name: "ping", description: "New" },
    { name: "help", description: "Help" },
  ]);
  expect(again.body[0]).toMatchObject({
    id: first.body[0].id,
    description: "New",
    application_id: BOT,
  });
  expect((await s.api("GET", path)).body.length).toBe(2);
  expect((await s.api("PUT", path, [{ description: "no name" }])).status).toBe(400);
  expect((await s.api("GET", path)).body.length).toBe(2);
});

test("the log has the call and never has the token", async () => {
  await s.api("POST", `/channels/${s.channelId}/messages`, { content: "hi" });
  expect(s.log.entries.at(-1)).toMatchObject({
    kind: "rest",
    app_id: BOT,
    method: "POST",
    status: 200,
  });
  expect(JSON.stringify(s.log.entries)).not.toContain(TOKEN);
});
