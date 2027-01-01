// The "sandcord" command, as a person types it.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";

const dir = mkdtempSync(join(tmpdir(), "sandcord-cli-"));
const cli = join(import.meta.dir, "../src/cli.ts");
const run = (args: string[], env: Record<string, string> = {}) =>
  Bun.spawn([process.execPath, cli, ...args], {
    env: { PATH: process.env.PATH!, HOME: dir, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
const end = async (args: string[], env = {}) => {
  const p = run(args, env);
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { out, err, code };
};
const free = () => {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = s;
  s.stop(true);
  return String(port);
};
/** Starts it, waits until it runs, and gives its text. */
const start = async (args: string[], env = {}) => {
  const p = run(args, env);
  let text = "";
  for await (const part of p.stdout.pipeThrough(new TextDecoderStream() as any)) {
    text += part;
    if (text.includes("Ctrl+C")) {
      break;
    }
  }
  p.kill();
  await p.exited;
  return text;
};
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("flags choose the port, the host, the folder and the password", async () => {
  const port = free();
  const text = await start([
    "start",
    "--port",
    port,
    "--host",
    "0.0.0.0",
    "--password",
    "x",
    "--data",
    join(dir, "mine"),
  ]);
  expect(text).toContain(`http://localhost:${port}/`);
  expect(readdirSync(join(dir, "mine"))).toContain("sandcord.db");
});
test("a flag wins over the environment, and short flags work", async () => {
  const port = free();
  expect(await start(["start", "-p", port, "-d", dir], { SANDCORD_PORT: "1" })).toContain(
    `:${port}/`,
  );
  expect(await start(["start"], { SANDCORD_PORT: port })).toContain(`:${port}/`);
});
test("help, version and mistakes", async () => {
  expect(await end(["--version"])).toMatchObject({ out: `${version}\n`, code: 0 });
  // Alone, the command explains itself and starts nothing.
  for (const args of [[], ["help"]]) {
    expect(await end(args)).toMatchObject({
      code: 0,
      out: expect.stringContaining("sandcord start"),
    });
  }
  expect(await end(["strat"])).toMatchObject({ code: 1, err: expect.stringContaining("strat") });
  expect((await end(["--help"])).out).toContain("--port");
  expect(await end(["start", "--prot", "1"])).toMatchObject({
    code: 1,
    err: expect.stringContaining("--help"),
  });
  expect(await end(["start", "--port", "abc"])).toMatchObject({
    code: 1,
    err: expect.stringContaining("--port"),
  });
  expect(await end(["start", "--host", "0.0.0.0"])).toMatchObject({
    code: 1,
    err: expect.stringContaining("--password"),
  });
});
test("a port that is in use gives a tip", async () => {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const r = await end(["start", "-p", String(s.port), "-d", dir]);
  s.stop(true);
  expect(r).toMatchObject({ code: 1, err: expect.stringContaining("--port") });
});
