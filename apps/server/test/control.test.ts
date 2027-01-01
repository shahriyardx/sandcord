import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/server.ts";
import { Client, setup, TOKEN } from "./helpers.ts";

let s: ReturnType<typeof setup>;
beforeEach(() => {
  s = setup();
});
afterEach(() => s.stop());
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${s.url}/sandcord${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

test("a new test user joins with a chosen id", async () => {
  const id = "123456789012345678";
  const r = await post("/join", { guild_id: s.guildId, username: "dave", id });
  expect((await r.json()).user).toMatchObject({ id, username: "dave" });
  expect((await post("/join", { guild_id: s.guildId, username: "copy", id })).status).toBe(400);
});

test("a test user sends a message, and the page sees it live", async () => {
  const ws = new WebSocket(`${s.url.replace("http", "ws")}/sandcord/live`);
  await new Promise((f) => {
    ws.onopen = f;
  });
  const live = new Promise<any>((f) => {
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.type !== "page") {
        f(m);
      }
    };
  });
  await post("/message", { user_id: s.userId("bob"), channel_id: s.channelId, content: "hi" });
  expect(await live).toMatchObject({ type: "event", t: "MESSAGE_CREATE", d: { content: "hi" } });
  ws.close();
});

test("bad input gives a clear error", async () => {
  expect(await (await post("/leave", {})).json()).toMatchObject({
    message: "guild_id is required",
  });
  expect((await fetch(`${s.url}/sandcord/join`, { method: "POST", body: "{" })).status).toBe(400);
});

test("other websites cannot use the control API", async () => {
  expect((await post("/reset", {}, { origin: "https://evil.example" })).status).toBe(403);
  expect(
    (await fetch(`${s.url}/sandcord/state`, { headers: { host: "evil.example" } })).status,
  ).toBe(403);
  expect((await post("/reset", {}, { origin: s.url })).status).toBe(200);
});

test("all three pages open with no login, and other sites cannot put them in a frame", async () => {
  for (const path of ["/", "/admin", "/developers"]) {
    const r = await fetch(s.url + path);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('<script type="module" crossorigin src="/assets/app.js">');
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  }
  expect((await fetch(`${s.url}/assets/app.js`)).status).toBe(200);
});

test("other websites cannot use the bot API or the bot socket", async () => {
  const upgrade = {
    connection: "Upgrade",
    upgrade: "websocket",
    "sec-websocket-version": "13",
    "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
  };
  const get = (path: string, headers: Record<string, string>) =>
    fetch(`${s.url}${path}`, { headers });
  expect((await get("/gateway", { ...upgrade, origin: "https://evil.example" })).status).toBe(403);
  expect((await get("/gateway", { ...upgrade, host: "evil.example" })).status).toBe(403);
  expect(
    (await get("/api/v10/users/@me", { authorization: `Bot ${TOKEN}`, host: "evil.example" }))
      .status,
  ).toBe(403);
});

test("in a container the server can listen for the host computer, but still answers only for localhost", async () => {
  const c = startServer({ port: 0, host: "0.0.0.0", container: true });
  try {
    const local = `http://127.0.0.1:${c.url.split(":").pop()}`;
    expect((await fetch(`${local}/`)).status).toBe(200);
    expect((await fetch(`${local}/`, { headers: { host: "192.168.1.9:4500" } })).status).toBe(403);
  } finally {
    await c.stop();
  }
});

test("an open address needs a password, for pages and for bots", async () => {
  expect(() => startServer({ port: 0, host: "0.0.0.0" })).toThrow("SANDCORD_PASSWORD");
  const open = startServer({ port: 0, host: "0.0.0.0", password: "p w/1" });
  const at = open.url.replace("0.0.0.0", "127.0.0.1");
  const secret = `${at}/${encodeURIComponent("p w/1")}`;
  const bot = { headers: { authorization: `Bot ${TOKEN}` } };
  try {
    expect((await fetch(`${at}/sandcord/state`)).status).toBe(401);
    expect(
      (
        await fetch(`${at}/sandcord/state`, {
          headers: { authorization: `Basic ${btoa("sandcord:p w/1")}` },
        })
      ).status,
    ).toBe(200);
    // Bots use the Authorization header for their token, so the password is part of their address.
    expect((await fetch(`${at}/api/v10/users/@me`, bot)).status).toBe(401);
    expect((await fetch(`${at}/gateway`)).status).toBe(401);
    expect((await fetch(`${secret}/sandcord/health`)).status).toBe(200);
    expect((await fetch(`${secret}/api/v10/users/@me`, bot)).status).toBe(200);
    const { url } = (await (await fetch(`${secret}/api/v10/gateway/bot`, bot)).json()) as {
      url: string;
    };
    expect(url).toBe(`${secret.replace("http", "ws")}/gateway`);
    const c = await new Client(secret).login(1);
    expect((await c.event("READY")).d.resume_gateway_url).toBe(url);
    expect(JSON.stringify(open.log.entries)).not.toContain(encodeURIComponent("p w/1"));
  } finally {
    await open.stop();
  }
});

test("a busy port gives a clear message", () => {
  const dir = mkdtempSync(join(tmpdir(), "sandcord-"));
  const r = Bun.spawnSync([process.execPath, join(import.meta.dir, "../src/cli.ts"), "start"], {
    env: { ...process.env, SANDCORD_PORT: new URL(s.url).port, SANDCORD_DATA: dir },
  });
  rmSync(dir, { recursive: true });
  expect(r.exitCode).toBe(1);
  expect(r.stderr.toString()).toContain("sandcord could not start");
});

test("the live line starts with the version of the page, so an old page can load itself again", async () => {
  const js = await (await fetch(`${s.url}/assets/app.js`)).arrayBuffer();
  const ws = new WebSocket(`${s.url.replace("http", "ws")}/sandcord/live`);
  const first: any = await new Promise((done) => {
    ws.onmessage = (e) => done(JSON.parse(String(e.data)));
    setTimeout(() => done(null), 1000);
  });
  ws.close();
  expect(first).toEqual({ type: "page", version: Bun.hash(js).toString(36) });
});

test("a status with a time ends by itself, and a new status takes the time away", async () => {
  const alice = s.userId("alice");
  const now = () => s.world.presence(alice).status;
  await post("/presence", { user_id: alice, status: "dnd", minutes: 60 });
  s.world.tick(Date.now() + 59 * 60_000);
  expect(now()).toBe("dnd");
  s.world.tick(Date.now() + 61 * 60_000);
  expect(now()).toBe("online");
  await post("/presence", { user_id: alice, status: "idle", minutes: 60 });
  await post("/presence", { user_id: alice, status: "dnd" });
  s.world.tick(Date.now() + 999 * 60_000);
  expect(now()).toBe("dnd");
  // An activity alone does not touch the time.
  await post("/presence", { user_id: alice, status: "invisible", minutes: 15 });
  await post("/presence", { user_id: alice, activities: [{ name: "Chess", type: 0 }] });
  s.world.tick(Date.now() + 16 * 60_000);
  expect(now()).toBe("online");
});
