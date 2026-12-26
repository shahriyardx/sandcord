// Mistakes that a review found. Each test failed before its fix.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/server.ts";
import { BOT, Client, setup, TOKEN } from "./helpers.ts";

const ALL_INTENTS = (1 << 22) - 1;
let s: ReturnType<typeof setup>;
beforeEach(() => { s = setup(); s.world.ensureApp(BOT); });
afterEach(() => s.stop());
const send = (body: unknown) => s.api("POST", `/channels/${s.channelId}/messages`, body);

test("strange JSON on the gateway closes that connection only", async () => {
  for (const p of ['{"op":2,"d":{"token":{"toString":1,"valueOf":1},"intents":1}}', '{"op":6,"d":{"session_id":{"toString":1}}}', '{"op":2,"d":7}', '[]', '{"op":2,"d":{"token":[[]],"intents":1,"shard":[{},1]}}']) {
    const c = new Client(s.url);
    await c.wait((x) => x.op === 10);
    c.ws.send(p);
    expect(await c.closed).toBeGreaterThanOrEqual(4000);
  }
  expect((await s.api("GET", "/users/@me")).status).toBe(200);
});

test("resume without a number is refused", async () => {
  const c = await new Client(s.url).login(ALL_INTENTS), ready = await c.event("READY");
  c.ws.close(4001);
  const d = new Client(s.url);
  await d.wait((p) => p.op === 10);
  d.send(6, { token: TOKEN, session_id: ready.d.session_id });
  expect(await d.closed).toBe(4007);
});

test("a wrong custom id is refused and breaks nothing", async () => {
  const r = await fetch(`${s.url}/fakecord/join`, { method: "POST", body: JSON.stringify({ guild_id: s.guildId, username: "x", id: "abc" }) });
  expect(r.status).toBe(400);
  expect((await s.api("GET", `/guilds/${s.guildId}/members?limit=10`)).status).toBe(200);
});

test("wrong bodies give 400, never 500", async () => {
  expect((await send({ content: { a: 1 } })).status).toBe(400);
  expect((await send({ embeds: [null] })).status).toBe(400);
  expect((await send({ embeds: [{}] })).status).toBe(400);
  for (const body of [{ content: "a", allowed_mentions: { parse: true } }, { content: "a", allowed_mentions: { users: {} } }, { content: "a", flags: {} }]) expect((await send(body)).status).toBe(200);
  const r = await fetch(`${s.url}/api/v10/channels/${s.channelId}/messages`, { method: "POST", body: "nonsense", headers: { authorization: `Bot ${TOKEN}`, "content-type": "multipart/form-data; boundary=x" } });
  expect(r.status).toBe(400);
});

test("an embed without the Embed Links permission is refused", async () => {
  s.world.setOverwrite(null, s.channelId, s.guildId, { type: 0, allow: "0", deny: String(1 << 14) });
  const bot = s.world.member(s.guildId, BOT)!;
  s.world.setOverwrite(null, s.channelId, bot.roles[0]!, { type: 0, allow: "0", deny: String(1 << 14) });
  expect((await send({ embeds: [{ title: "x" }] })).body.code).toBe(50013);
});

test("a password with special characters works in plain and in encoded form", async () => {
  const p = startServer({ port: 0, password: "p@ss/é" });
  for (const form of ["p%40ss%2F%C3%A9", "p@ss%2F%C3%A9"]) expect((await fetch(`${p.url}/${form}/api/v10/users/@me`, { headers: { authorization: `Bot ${TOKEN}` } })).status).toBe(200);
  expect((await fetch(`${p.url}/wrong/api/v10/users/@me`, { headers: { authorization: `Bot ${TOKEN}` } })).status).toBe(401);
  await p.stop();
});

test("file links are secret when there is a password", async () => {
  const p = startServer({ port: 0, password: "pw" }), g = p.world.guilds.values().next().value!;
  const m = p.world.createMessage(g.owner_id, g.system_channel_id!, {}, [{ key: "0", filename: "a.txt", type: "text/plain", bytes: new Uint8Array([104, 105]) }]);
  const url = `${p.url}/cdn/attachments/${m.channel_id}/${m.attachments![0]!.id}/a.txt`;
  expect((await fetch(url)).status).toBe(403);
  expect(await (await fetch(url + p.world.sign(`attachments/${m.channel_id}/${m.attachments![0]!.id}`))).text()).toBe("hi");
  await p.stop();
});

test("the owner cannot be banned, and nothing is saved", async () => {
  const owner = s.userId("you");
  expect(() => s.world.ban(null, s.guildId, owner)).toThrow();
  expect(s.world.bans.size).toBe(0);
});

test("a failed change is not saved half", () => {
  const dir = mkdtempSync(join(tmpdir(), "fakecord-")), a = startServer({ port: 0, dbPath: join(dir, "x.db") });
  expect(() => a.world.atomic(() => { a.world.createUser("half"); throw new Error("stop"); })).toThrow("stop");
  a.stop();
  const b = startServer({ port: 0, dbPath: join(dir, "x.db") });
  expect([...b.world.users.values()].some((u) => u.username === "half")).toBe(false);
  b.stop(); rmSync(dir, { recursive: true });
});

test("a bot that said goodbye gets no more events in the log", async () => {
  const c = await new Client(s.url).login(ALL_INTENTS);
  await c.event("GUILD_CREATE");
  c.ws.close(1000);
  await c.closed; await Bun.sleep(30);
  s.log.entries.length = 0;
  s.world.createMessage(s.userId("bob"), s.channelId, { content: "anyone?" });
  expect(s.log.entries).toEqual([]);
});

test("around gives the messages near one message", async () => {
  const ids = [1, 2, 3, 4, 5].map((n) => s.world.createMessage(s.userId("bob"), s.channelId, { content: `${n}` }).id);
  const get = async (n: number) => (await s.api("GET", `/channels/${s.channelId}/messages?around=${ids[1]}&limit=${n}`)).body.map((m: any) => m.content);
  expect(await get(1)).toEqual(["2"]);
  expect(await get(3)).toEqual(["3", "2", "1"]);
});

test("commands: no double names in one list, and names follow Discord's rules", async () => {
  const path = `/applications/${BOT}/commands`, one = { name: "ping", description: "x" };
  expect((await s.api("PUT", path, [one, one])).status).toBe(400);
  expect((await s.api("POST", path, { name: "Bad Name!", description: "x" })).status).toBe(400);
  expect((await s.api("POST", path, { name: "ping" })).status).toBe(400);
});

test("the nonce comes back in the event, and an edit keeps the reply ping", async () => {
  const c = await new Client(s.url).login(ALL_INTENTS);
  await c.event("GUILD_CREATE");
  const first = s.world.createMessage(s.userId("bob"), s.channelId, { content: "hi" });
  const reply = await send({ content: "yo", nonce: "n1", message_reference: { message_id: first.id } });
  expect((await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.id === reply.body.id)).d.nonce).toBe("n1");
  expect((await s.api("PATCH", `/channels/${s.channelId}/messages/${reply.body.id}`, { content: "yo!" })).body.mentions.length).toBe(1);
});

test("new members can be added in bulk, and the bot then sees them", async () => {
  const c = await new Client(s.url).login(ALL_INTENTS);
  await c.event("GUILD_CREATE");
  await fetch(`${s.url}/fakecord/populate`, { method: "POST", body: JSON.stringify({ guild_id: s.guildId, count: 250 }) });
  await c.closed;
  expect(c.got.some((p) => p.t === "GUILD_MEMBER_ADD")).toBe(false);
  const d = await new Client(s.url).login(ALL_INTENTS);
  expect((await d.event("GUILD_CREATE")).d.member_count).toBe(255);
});
