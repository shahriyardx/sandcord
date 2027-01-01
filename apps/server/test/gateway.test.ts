import { afterEach, beforeEach, expect, test } from "bun:test";
import { P } from "../src/permissions.ts";
import { BOT, Client, setup } from "./helpers.ts";

const GUILDS = 1;
const MEMBERS = 2;
const MESSAGES = 512;
const CONTENT = 1 << 15;
let s: ReturnType<typeof setup>;
beforeEach(() => {
  s = setup();
});
afterEach(() => s.stop());
const addMember = (name: string) => s.world.join(s.guildId, s.world.createUser(name).id);

for (const compress of [undefined, "zlib-stream", "zstd-stream"] as const) {
  test(`login, server and join event with compression ${compress ?? "off"}`, async () => {
    const c = await new Client(s.url, compress).login(GUILDS | MEMBERS);
    expect((await c.event("READY")).d.user.id).toBe(BOT);
    expect((await c.event("GUILD_CREATE")).d).toMatchObject({ id: s.guildId, member_count: 5 });
    addMember("dave");
    expect((await c.event("GUILD_MEMBER_ADD")).d.user.username).toBe("dave");
    expect(c.got.filter((p) => p.s).map((p) => p.s)).toEqual([1, 2, 3]);
  });
}

test("identify compression works", async () => {
  const c = await new Client(s.url).login(GUILDS | MEMBERS, { compress: true });
  expect((await c.event("GUILD_CREATE")).d.id).toBe(s.guildId);
});

test("a heartbeat gets an answer", async () => {
  const c = new Client(s.url);
  await c.wait((p) => p.op === 10);
  c.send(1, null);
  await c.wait((p) => p.op === 11);
});

test("without the members intent the bot gets no join, and the log says why", async () => {
  const c = await new Client(s.url).login(GUILDS);
  expect((await c.event("GUILD_CREATE")).d.members.map((m: any) => m.user.id)).toEqual([BOT]);
  addMember("dave");
  expect(s.log.entries.find((e) => e.kind === "event" && e.t === "GUILD_MEMBER_ADD")).toMatchObject(
    { skipped: "missing intent GUILD_MEMBERS" },
  );
});

test("without the content intent text is hidden, but not when the bot is mentioned", async () => {
  const c = await new Client(s.url).login(GUILDS | MESSAGES);
  await c.event("GUILD_CREATE");
  const bob = s.userId("bob");
  s.world.createMessage(bob, s.channelId, { content: "secret" });
  expect((await c.event("MESSAGE_CREATE")).d.content).toBe("");
  s.world.createMessage(bob, s.channelId, { content: `<@${BOT}> hi` });
  await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.content.endsWith("hi"));
});

test("a bot gets no messages from a channel that it cannot see", async () => {
  await (await new Client(s.url).login(GUILDS | MESSAGES | CONTENT)).event("GUILD_CREATE");
  const c = s.world.channels.get(s.channelId)!;
  const role = s.world.rolesOf(s.guildId).find((r) => r.bot_id === BOT)!;
  s.world.channels.set(c.id, {
    ...c,
    overwrites: [{ id: role.id, type: 0, allow: "0", deny: P.VIEW_CHANNEL.toString() }],
  });
  s.world.createMessage(s.userId("bob"), s.channelId, { content: "hidden" });
  expect(s.log.entries.at(-1)).toMatchObject({
    t: "MESSAGE_CREATE",
    skipped: "bot cannot see this channel",
  });
});

test("bad logins get Discord's close codes", async () => {
  expect(await (await new Client(s.url).login(GUILDS, {}, "x.y.z")).closed).toBe(4004);
  s.world.ensureApp(BOT);
  const app = s.world.apps.get(BOT)!;
  s.world.apps.set(BOT, { ...app, privileged_intents: 0 });
  expect(await (await new Client(s.url).login(GUILDS | MEMBERS)).closed).toBe(4014);
  const c = new Client(s.url);
  await c.wait((p) => p.op === 10);
  c.ws.send("not json");
  expect(await c.closed).toBe(4002);
});

test("a dropped bot resumes and gets what it missed", async () => {
  const a = await new Client(s.url).login(GUILDS | MEMBERS);
  const { session_id } = (await a.event("READY")).d;
  await a.event("GUILD_CREATE");
  s.gateway.disconnect(BOT, true);
  await a.closed;
  addMember("missed");
  const b = new Client(s.url);
  await b.wait((p) => p.op === 10);
  b.send(6, { token: `${Buffer.from(BOT).toString("base64url")}.a.b`, session_id, seq: 2 });
  await b.event("RESUMED");
  expect(b.got.filter((p) => p.t).map((p) => p.t)).toEqual(["GUILD_MEMBER_ADD", "RESUMED"]);
});

test("a wrong session cannot resume", async () => {
  const c = new Client(s.url);
  await c.wait((p) => p.op === 10);
  c.send(6, { token: "x", session_id: "nope", seq: 1 });
  expect((await c.wait((p) => p.op === 9)).d).toBe(false);
});

test("the bot can ask for members", async () => {
  const c = await new Client(s.url).login(GUILDS | MEMBERS);
  await c.event("GUILD_CREATE");
  c.send(8, { guild_id: s.guildId, query: "", limit: 0, nonce: "q" });
  const d = (await c.event("GUILD_MEMBERS_CHUNK")).d;
  expect([d.members.length, d.nonce, d.chunk_count]).toEqual([5, "q", 1]);
});

test("a reset moves an online bot to the new server", async () => {
  const c = await new Client(s.url).login(GUILDS);
  await c.event("GUILD_CREATE");
  s.world.reset();
  expect((await c.event("GUILD_DELETE")).d.id).toBe(s.guildId);
  await c.wait(
    (p) => p.t === "GUILD_CREATE" && p.d.id !== s.guildId && p.d.members[0].user.id === BOT,
  );
});
