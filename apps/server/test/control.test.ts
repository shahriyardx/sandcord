import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/server.ts";
import { setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
beforeEach(() => { s = setup(); });
afterEach(() => s.stop());
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${s.url}/fakecord${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("a new fake user joins with a chosen id", async () => {
  const id = "123456789012345678";
  const r = await post("/join", { guild_id: s.guildId, username: "dave", id });
  expect((await r.json()).user).toMatchObject({ id, username: "dave" });
  expect((await post("/join", { guild_id: s.guildId, username: "copy", id })).status).toBe(400);
});

test("a fake user sends a message, and the page sees it live", async () => {
  const ws = new WebSocket(`${s.url.replace("http", "ws")}/fakecord/live`);
  await new Promise((f) => { ws.onopen = f; });
  const live = new Promise<any>((f) => { ws.onmessage = (e) => f(JSON.parse(String(e.data))); });
  await post("/message", { user_id: s.userId("bob"), channel_id: s.channelId, content: "hi" });
  expect(await live).toMatchObject({ type: "event", t: "MESSAGE_CREATE", d: { content: "hi" } });
  ws.close();
});

test("bad input gives a clear error", async () => {
  expect(await (await post("/leave", {})).json()).toMatchObject({ message: "guild_id is required" });
  expect((await fetch(`${s.url}/fakecord/join`, { method: "POST", body: "{" })).status).toBe(400);
});

test("other websites cannot use the control API", async () => {
  expect((await post("/reset", {}, { origin: "https://evil.example" })).status).toBe(403);
  expect((await fetch(`${s.url}/fakecord/state`, { headers: { host: "evil.example" } })).status).toBe(403);
  expect((await post("/reset", {}, { origin: s.url })).status).toBe(200);
});

test("the admin page opens with no login", async () => {
  const r = await fetch(`${s.url}/admin`);
  expect(r.status).toBe(200);
  expect(await r.text()).toContain("Member joins");
});

test("an open address needs a password", async () => {
  expect(() => startServer({ port: 0, host: "0.0.0.0" })).toThrow("FAKECORD_PASSWORD");
  const open = startServer({ port: 0, host: "0.0.0.0", password: "pw" });
  const at = open.url.replace("0.0.0.0", "127.0.0.1");
  expect((await fetch(`${at}/fakecord/state`)).status).toBe(401);
  expect((await fetch(`${at}/fakecord/state`, { headers: { authorization: `Basic ${btoa("fakecord:pw")}` } })).status).toBe(200);
  expect((await fetch(`${at}/fakecord/health`)).status).toBe(200);
  await open.stop();
});

test("a busy port gives a clear message", () => {
  const dir = mkdtempSync(join(tmpdir(), "fakecord-"));
  const r = Bun.spawnSync([process.execPath, join(import.meta.dir, "../src/cli.ts"), "start"], {
    env: { ...process.env, FAKECORD_PORT: new URL(s.url).port, FAKECORD_DATA: dir },
  });
  rmSync(dir, { recursive: true });
  expect(r.exitCode).toBe(1);
  expect(r.stderr.toString()).toContain("fakecord could not start");
});
