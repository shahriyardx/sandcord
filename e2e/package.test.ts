// Installs the npm and the PyPI package as a user does, and starts "sandcord".
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const dir = mkdtempSync(join(tmpdir(), "sandcord-package-"));
let files: string[];
beforeAll(async () => {
  await Bun.$`bun run package`.cwd(root).quiet();
  files = readdirSync(join(root, "dist")).map((f) => join(root, "dist", f));
  mkdirSync(join(dir, "npm"));
  writeFileSync(join(dir, "npm/package.json"), "{}");
}, 120_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const works = async (name: string, cmd: string[]) => {
  const free = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = free.port;
  free.stop(true);
  const app = Bun.spawn(
    [...cmd, "start", "--port", String(port), "--data", join(dir, `${name}-data`)],
    { cwd: tmpdir(), stdout: "ignore", stderr: "pipe" },
  );
  const get = (path: string) =>
    fetch(`http://localhost:${port}${path}`).then(
      (r) => r.status,
      () => 0,
    );
  for (let i = 0; i < 100 && !(await get("/sandcord/health")); i++) {
    await Bun.sleep(100);
  }
  const got = [
    await get("/"),
    await get("/assets/app.js"),
    await get("/assets/app.css"),
    await get("/sandcord/state"),
  ];
  app.kill("SIGINT");
  await app.exited;
  await Bun.sleep(300);
  expect([...got, await get("/")]).toEqual([200, 200, 200, 200, 0]);
};
test("npm", async () => {
  await Bun.$`npm install --silent ${files.find((f) => f.endsWith(".tgz"))}`
    .cwd(join(dir, "npm"))
    .quiet();
  await works("npm", [join(dir, "npm/node_modules/.bin/sandcord")]);
}, 120_000);
test("PyPI", async () => {
  await works("pypi", ["uvx", "--from", files.find((f) => f.endsWith(".whl"))!, "sandcord"]);
}, 120_000);
