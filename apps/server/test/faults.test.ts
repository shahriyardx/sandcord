// "Make Discord fail": errors, slow answers, lost answers and servers that are down.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { parseArgs } from "node:util";
import { command, FLAGS } from "../src/client.ts";
import { SYSTEM } from "../src/world.ts";
import { BOT, Client, setup, TOKEN } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let clients: Client[] = [];
beforeEach(() => {
  s = setup();
  s.world.ensureApp(BOT);
});
afterEach(() => {
  for (const c of clients) {
    c.ws.close();
  }
  clients = [];
  s.stop();
});
const control = async (path: string, body: object = {}) => {
  const r = await fetch(`${s.url}/sandcord/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const list = async () => (await fetch(`${s.url}/sandcord/faults`)).json() as Promise<any>;
/** Not s.api, because made-up answers are not always JSON. */
const call = async (method: string, path: string, body?: unknown, token = TOKEN) => {
  const r = await fetch(`${s.url}/api/v10${path}`, {
    method,
    headers: { authorization: `Bot ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return {
    status: r.status,
    headers: r.headers,
    text,
    body: r.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null,
  };
};
const say = (content = "hi", token = TOKEN) =>
  call("POST", `/channels/${s.channelId}/messages`, { content }, token);
const said = () =>
  s.world
    .history(SYSTEM, s.channelId)
    .filter((m) => m.author_id === BOT && !m.type)
    .map((m) => m.content);
const bot = async (intents = 1 | 512) => {
  const c = new Client(s.url);
  clients.push(c);
  await c.login(intents);
  await c.event("GUILD_CREATE");
  return c;
};

test("the next request gets the error, and the one after it works", async () => {
  expect((await control("fault", { status: 500 })).body).toMatchObject({ status: 500, times: 1 });
  const bad = await say("one");
  expect([bad.status, bad.body]).toEqual([500, { message: "500: Internal Server Error", code: 0 }]);
  expect(said()).toEqual([]); // Discord did nothing.
  expect((await say("two")).status).toBe(200);
  expect(said()).toEqual(["two"]);
  expect((await list()).faults).toEqual([]);
});
test("a number of times, and only for one kind of request", async () => {
  await control("fault", { status: 403, method: "POST", path: "/channels/*/messages", times: 2 });
  expect((await call("GET", `/channels/${s.channelId}`)).status).toBe(200);
  expect((await call("GET", `/channels/${s.channelId}/messages`)).status).toBe(200);
  const r = await say();
  expect([r.status, r.body]).toEqual([403, { message: "Missing Permissions", code: 50013 }]);
  expect((await list()).faults[0]).toMatchObject({ times: 1, method: "POST" });
  expect((await say()).status).toBe(403);
  expect((await say()).status).toBe(200);
});
test("the end of a path can be open, and a * is only one part", async () => {
  await control("fault", { status: 404, path: `/channels/${s.channelId}/**`, times: null });
  expect((await call("GET", `/channels/${s.channelId}/messages?limit=1`)).status).toBe(404);
  expect((await call("GET", `/channels/${s.channelId}/pins`)).status).toBe(404);
  expect((await call("GET", `/channels/${s.channelId}`)).status).toBe(404);
  await control("fault/clear");
  await control("fault", { status: 404, path: "/channels/*", times: null });
  expect((await call("GET", `/channels/${s.channelId}/messages`)).status).toBe(200);
  expect((await call("GET", `/channels/${s.channelId}`)).status).toBe(404);
});
test("until you stop it, or for some seconds", async () => {
  const { id } = (await control("fault", { status: 500, times: null })).body;
  for (let i = 0; i < 4; i++) {
    expect((await say()).status).toBe(500);
  }
  await control("fault/clear", { id });
  expect((await say()).status).toBe(200);
  await control("fault", { status: 500, times: null, seconds: 0.15 });
  expect((await say()).status).toBe(500);
  await Bun.sleep(180);
  expect((await say()).status).toBe(200);
  expect((await list()).faults).toEqual([]);
});
test("the answers look like the ones of Discord", async () => {
  const get = async (body: object) => {
    await control("fault", body);
    return call("GET", "/users/@me");
  };
  // A 502 comes from the machine in front of Discord, and is not JSON.
  for (const status of [502, 503, 504]) {
    const r = await get({ status });
    expect([r.status, r.headers.get("content-type")]).toEqual([status, "text/html"]);
    expect(r.text).toContain(String(status));
  }
  expect((await get({ status: 401 })).body).toEqual({ message: "401: Unauthorized", code: 0 });
  expect((await get({ status: 404 })).body).toEqual({ message: "404: Not Found", code: 0 });
  expect((await get({ status: 400 })).body).toEqual({ message: "Invalid Form Body", code: 50035 });
  expect((await get({ status: 403, code: 50001, message: "Missing Access" })).body).toEqual({
    message: "Missing Access",
    code: 50001,
  });
  const slow = await get({ status: 429, retry_after: 2.5 });
  // The other numbers stay as they are, so a library must read retry_after. Without "via", discord.py thinks of a ban and gives up.
  expect([
    slow.status,
    slow.body,
    slow.headers.get("retry-after"),
    slow.headers.get("x-ratelimit-scope"),
    slow.headers.get("x-ratelimit-remaining"),
    slow.headers.get("via"),
  ]).toEqual([
    429,
    { message: "You are being rate limited.", retry_after: 2.5, global: false, code: 0 },
    "3",
    "user",
    "49",
    "1.1 google",
  ]);
  const all = await get({ status: 429, retry_after: 1, global: true });
  expect([
    all.body.global,
    all.headers.get("x-ratelimit-global"),
    all.headers.get("x-ratelimit-scope"),
  ]).toEqual([true, "true", "global"]);
});
test("a slow answer is right, but late", async () => {
  await control("fault", { delay: 0.2 });
  const start = Date.now();
  const r = await say("late");
  expect(r.status).toBe(200);
  expect(Date.now() - start).toBeGreaterThanOrEqual(190);
  expect(said()).toEqual(["late"]);
});
test("a lost answer: Discord did it, but the bot hears nothing", async () => {
  await control("fault", { lost: true, method: "POST" });
  expect(
    await say("ghost").then(
      () => "an answer",
      () => "nothing",
    ),
  ).toBe("nothing");
  expect(said()).toEqual(["ghost"]);
  expect((await say("next")).status).toBe(200);
}, 12_000);
test("only one bot, and never the people in the window", async () => {
  const other = "222222222222222222";
  const token = `${Buffer.from(other).toString("base64url")}.a.b`;
  s.world.ensureApp(other);
  await control("fault", { status: 500, app_id: other, times: null });
  expect((await say()).status).toBe(200);
  expect((await call("GET", "/users/@me", undefined, token)).status).toBe(500);
  await control("fault/clear");
  await control("fault", { status: 500, times: null });
  const page = await fetch(
    `${s.url}/sandcord/as/${s.userId("bob")}/channels/${s.channelId}/messages`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"content":"I am a person"}',
    },
  );
  expect(page.status).toBe(200);
});
test("answers to a command can fail, too", async () => {
  await call("PUT", `/applications/${BOT}/commands`, [{ name: "ping", description: "p" }]);
  const c = await bot(1);
  const [cmd] = (await call("GET", `/applications/${BOT}/commands`)).body;
  void control("interaction", {
    type: 2,
    app_id: BOT,
    command_id: cmd.id,
    user_id: s.userId("bob"),
    channel_id: s.channelId,
  }).catch(() => {});
  const i = (await c.event("INTERACTION_CREATE")).d;
  const answer = () =>
    call("POST", `/interactions/${i.id}/${i.token}/callback`, {
      type: 4,
      data: { content: "pong" },
    });
  await control("fault", { status: 500, path: "/interactions/*/*/callback", app_id: BOT });
  expect((await answer()).status).toBe(500);
  expect((await answer()).status).toBe(204);
});
test("the log says that the error is made up", async () => {
  await control("fault", { status: 500 });
  await say();
  const e = s.log.entries.findLast((x) => x.kind === "rest") as any;
  expect([e.status, e.made_up]).toEqual([500, true]);
  await say();
  expect((s.log.entries.findLast((x) => x.kind === "rest") as any).made_up).toBeUndefined();
});
test("wrong values get a clear answer", async () => {
  for (const bad of [
    {},
    { status: 200 },
    { status: 600 },
    { status: "x" },
    { status: 500, times: 0 },
    { status: 500, times: 1.5 },
    { delay: -1 },
    { delay: 999 },
    { status: 500, method: "FLY" },
    { status: 500, path: "channels" },
    { status: 500, lost: true },
    { status: 500, seconds: 0 },
    { status: 500, app_id: "1" },
    { status: 429, retry_after: -1 },
  ]) {
    const r = await control("fault", bad);
    expect([JSON.stringify(bad), r.status]).toEqual([JSON.stringify(bad), 400]);
    expect(r.body.message.length).toBeGreaterThan(5);
  }
  expect((await list()).faults).toEqual([]);
});

test("a server that is down: the bot hears it, gets nothing from it, and it comes back", async () => {
  const c = await bot();
  const n = c.got.length;
  expect((await control("outage", { guild_id: s.guildId })).status).toBe(200);
  expect((await c.event("GUILD_DELETE")).d).toEqual({ id: s.guildId, unavailable: true });
  await control("message", {
    user_id: s.userId("bob"),
    channel_id: s.channelId,
    content: "anybody?",
  });
  for (const path of [`/guilds/${s.guildId}`, `/channels/${s.channelId}`]) {
    expect((await call("GET", path)).status).toBe(500);
  }
  expect((await say()).status).toBe(500);
  expect((await call("GET", "/users/@me")).status).toBe(200);
  expect(c.got.slice(n).some((p) => p.t === "MESSAGE_CREATE")).toBe(false);
  // A bot that connects now sees the server as not available, and gets no GUILD_CREATE.
  const late = new Client(s.url);
  clients.push(late);
  await late.login(1);
  expect((await late.event("READY")).d.guilds).toEqual([{ id: s.guildId, unavailable: true }]);
  await Bun.sleep(60);
  expect(late.got.some((p) => p.t === "GUILD_CREATE")).toBe(false);
  expect((await list()).outages).toEqual([{ guild_id: s.guildId, until: null }]);
  await control("outage", { guild_id: s.guildId, on: false });
  const back = await c.wait((p) => p.t === "GUILD_CREATE" && p.s > n);
  expect([back.d.id, back.d.unavailable]).toEqual([s.guildId, false]);
  await late.event("GUILD_CREATE");
  expect((await say()).status).toBe(200);
});
test("an outage can end by itself", async () => {
  const c = await bot();
  await control("outage", { guild_id: s.guildId, seconds: 0.1 });
  await c.event("GUILD_DELETE");
  await c.wait((p) => p.t === "GUILD_CREATE" && p.s > 2);
  expect((await list()).outages).toEqual([]);
  expect((await control("outage", { guild_id: "1" })).status).toBe(404);
});
test("a reset ends all failures", async () => {
  await control("fault", { status: 500, times: null });
  await control("outage", { guild_id: s.guildId });
  await control("reset");
  expect(await list()).toEqual({ faults: [], outages: [] });
});

const sandcord = async (line: string) => {
  const [name, ...rest] = line.split(" ");
  const out: string[] = [];
  const { values, positionals } = parseArgs({ args: rest, options: FLAGS, allowPositionals: true });
  const code = await command(name!, positionals, { ...values, url: s.url }, (t) => out.push(t));
  return { code, text: out.join("\n") };
};
test("the command sandcord fail", async () => {
  expect((await sandcord("fail")).text).toContain("Nothing fails");
  expect((await sandcord("fail 500 post /channels/*/messages --times 2")).text).toBe(
    "1: 500 for the next 2 requests POST /channels/*/messages",
  );
  expect((await sandcord("fail slow 1.5 --times all --bot " + BOT)).text).toContain(
    "slow by 1.5 seconds for all requests of",
  );
  expect((await sandcord("fail 429 --retry-after 3 --for 60")).text).toContain(
    "429, wait 3 seconds, for all requests, for 60 seconds",
  );
  expect((await sandcord("fail lost /users/@me")).text).toBe(
    "4: no answer for the next request /users/@me",
  );
  expect((await list()).faults).toMatchObject([
    { status: 500, method: "POST", path: "/channels/*/messages", times: 2 },
    { delay: 1.5, times: null, app_id: BOT },
    { status: 429, retry_after: 3, times: null },
    { lost: true, times: 1, path: "/users/@me" },
  ]);
  expect((await sandcord("fail")).text.split("\n").length).toBe(4);
  await sandcord("fail stop 1");
  expect((await list()).faults.length).toBe(3);
  await sandcord("fail stop");
  expect((await list()).faults).toEqual([]);
  for (const bad of [
    "fail maybe",
    "fail slow",
    "fail 500 what",
    "fail 500 --times x",
    "fail stop 99",
  ]) {
    await expect(sandcord(bad)).rejects.toThrow();
  }
});
test("the command sandcord outage", async () => {
  const name = s.world.guilds.get(s.guildId)!.name;
  expect((await sandcord("outage 30")).text).toBe(`${name} is down for 30 seconds.`);
  expect((await sandcord("fail")).text).toContain(`${name} is down`);
  expect((await sandcord("outage stop")).text).toBe(`${name} is back.`);
  expect((await sandcord("outage")).text).toContain("until sandcord outage stop");
  await expect(sandcord("outage soon")).rejects.toThrow();
});
