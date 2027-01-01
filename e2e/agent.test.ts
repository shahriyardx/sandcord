// The commands, as an AI agent types them: a real sandcord, a real discord.py bot, and only the terminal.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { TOKEN } from "@sandcord/server/test/helpers.ts";
import { python } from "./python.ts";

const cli = [process.execPath, join(import.meta.dir, "../apps/server/src/cli.ts")];
const env = { ...process.env, SANDCORD_URL: "", SANDCORD_PASSWORD: "a b" };
let server: Bun.Subprocess<"ignore", "pipe", "pipe">;
let bot: Bun.Subprocess;
const run = async (...args: string[]) => {
  const p = Bun.spawn([...cli, ...args], { env, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { code, out: out.trim(), err: err.trim() };
};
/** The same with --json. */
const ask = async (...args: string[]) => {
  const r = await run(...args, "--json");
  return { code: r.code, ...(JSON.parse(r.out) as any) };
};
const said = (r: any) => r.messages.map((m: any) => m.content);

beforeAll(async () => {
  server = Bun.spawn([...cli, "start", "--temp"], { env, stdout: "pipe", stderr: "pipe" });
  let text = "";
  for await (const part of server.stdout.pipeThrough(new TextDecoderStream() as any)) {
    text += part;
    if (text.includes("Ctrl+C")) {
      break;
    }
  }
  env.SANDCORD_URL = /http:\/\/127\.0\.0\.1:\d+/.exec(text)![0];
  expect(text).toContain("temporary");
  bot = Bun.spawn([python, join(import.meta.dir, "py/discordpy_bot.py")], {
    env: { ...process.env, TOKEN, SANDCORD_URL: `${env.SANDCORD_URL}/a%20b` },
    stdout: "ignore",
    stderr: "ignore",
  });
  expect((await run("status", "--wait", "--bot", "bot-1111")).code).toBe(0);
  for (let i = 0; i < 50 && !(await run("commands")).out.includes("/panel"); i++) {
    await Bun.sleep(100);
  }
}, 60_000);
afterAll(async () => {
  bot?.kill();
  server?.kill("SIGINT");
  await server?.exited;
});

test("status shows servers, bots and people", async () => {
  const s = await ask("status");
  expect(s.servers[0]).toMatchObject({
    name: "Test Server",
    channels: expect.arrayContaining(["general"]),
  });
  expect(s.bots[0]).toMatchObject({
    name: "bot-1111",
    online: true,
    commands: expect.arrayContaining(["panel"]),
  });
  expect((await run("status")).out).toContain("People: you, alice");
});
test("send: a person writes, and the bot answers", async () => {
  const r = await ask("send", "#general", "!ping", "--as", "bob", "--wait");
  expect([r.code, r.ok, said(r)]).toEqual([0, true, ["pong"]]);
  expect((await run("send", "general", "!ping", "--expect", "pong")).code).toBe(0);
  const quiet = await run("send", "#general", "hello", "--wait", "--timeout", "0.5");
  expect([quiet.code, quiet.out]).toEqual([2, expect.stringContaining("did nothing")]);
  expect(
    (await run("send", "#general", "!ping", "--expect", "nope", "--timeout", "0.7")).code,
  ).toBe(2);
});
test("join: the welcome message, the reaction and the new role are all in the report", async () => {
  await run(
    "api",
    "POST",
    `/guilds/${(await ask("status")).servers[0].id}/roles`,
    '{"name":"Newbie"}',
    "--as",
    "system",
  );
  const r = await ask("join", "dave", "--wait");
  expect(said(r)).toEqual(["Welcome dave!"]);
  expect(r.actions.map((a: any) => a.method)).toEqual(["PUT", "PUT"]);
}, 15_000);
test("run, click, submit and choose: the whole way of a panel", async () => {
  const list = await run("commands");
  expect(list.out).toContain("/panel topic:<text> who:<user>");
  // hikari sends an empty list of choices for an option with none.
  await run(
    "api",
    "POST",
    `/applications/${(await ask("status")).bots[0].id}/commands`,
    '{"name":"empty","description":"x","options":[{"type":4,"name":"n","description":"x","choices":[]}]}',
    "--as",
    "bot-1111",
  );
  expect((await run("commands")).out).toContain("/empty [n:<number>]");
  const panel = await ask("run", "/panel", "topic:Big news", "who:alice", "--as", "bob");
  expect(said(panel)).toEqual(["Big news alice", "followed"]);
  expect(panel.messages[0].components).toEqual([
    { button: "Open", id: "open" },
    { menu: "pick", options: ["A", "B"], id: "pick" },
  ]);
  const form = await ask("click", "Open", "--as", "bob");
  expect(form.form).toEqual({
    title: "Form",
    fields: [
      { name: "Name", id: expect.any(String), required: true },
      { name: "Color", id: expect.any(String), required: true, options: ["Red"] },
    ],
  });
  const sent = await ask("submit", "name:Ann", "color:red", "--as", "bob");
  expect(sent.messages.at(-1)).toMatchObject({ content: "hi Ann red", private: true });
  expect(said(await ask("click", "pick", "B", "--as", "bob"))).toEqual(["picked b"]);
}, 20_000);
test("messages, react, roles, bans and names", async () => {
  await run("send", "#general", "hello @alice in #bot-commands", "--as", "bob");
  expect(
    JSON.parse((await run("messages", "#general", "--limit", "1", "--json")).out)[0].content,
  ).toMatch(/^hello <@\d+> in <#\d+>$/);
  expect((await run("react", "🔥", "--as", "alice")).code).toBe(0);
  expect((await run("messages", "--limit", "1")).out).toContain("🔥 1");
  expect((await run("role", "alice", "Member")).out).toContain("got the role Member");
  expect((await run("nick", "alice", "Al")).code).toBe(0);
  expect((await run("ban", "charlie", "--as", "alice")).code).toBe(0);
  expect((await run("timeout", "Al", "5")).code).toBe(0);
  // A person in timeout can do nothing.
  expect((await run("send", "general", "x", "--as", "Al")).err).toContain("50013");
  expect((await run("ban", "alice", "--as", "bob")).err).toContain("50013");
});
test("a message that the bot deletes is in the report", async () => {
  const r = await ask("send", "#general", "!gone", "--as", "bob", "--wait");
  expect(r.actions).toMatchObject([
    { method: "DELETE", path: expect.stringContaining(r.sent), status: 204 },
  ]);
});
test("a private message reaches a bot", async () => {
  expect(said(await ask("send", "@bot-1111", "!ping", "--as", "bob", "--wait"))).toEqual(["pong"]);
});
test("log, bot and api", async () => {
  expect((await run("log", "--bot", "bot-1111")).out).toContain(
    "-> POST /channels/general/messages 200",
  );
  expect((await run("bot", "Second")).out).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  expect(JSON.parse((await run("api", "GET", "/state")).out).users.length).toBeGreaterThan(3);
});
test("a mistake says what to do", async () => {
  expect(await run("send", "#nowhere", "x")).toMatchObject({
    code: 1,
    err: expect.stringContaining("general"),
  });
  expect(await run("click", "Nope")).toMatchObject({
    code: 1,
    err: expect.stringContaining("Open"),
  });
  expect(await run("send", "#general")).toMatchObject({
    code: 1,
    err: expect.stringContaining('send "#general" "hello"'),
  });
  expect(await ask("send", "#nowhere", "x")).toMatchObject({
    code: 1,
    ok: false,
    error: expect.stringContaining("general"),
  });
  expect(await run("status", "--url", "http://127.0.0.1:1")).toMatchObject({
    code: 1,
    err: expect.stringContaining("sandcord start"),
  });
  expect(await run("status", "--password", "no")).toMatchObject({
    code: 1,
    err: expect.stringContaining("password"),
  });
  expect((await run("start", "--as", "bob")).err).toContain("--as");
});
