// Each way to start a bot must end at sandcord, also when the libraries load before connect().
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOT, setup, TOKEN } from "@sandcord/server/test/helpers.ts";
import { python } from "./python.ts";

const app = join(import.meta.dir, "js/app");
for (const [runtime, exe] of [
  ["Node", "node"],
  ["Bun", process.execPath],
] as const) {
  test(`${runtime}: every way to start reaches sandcord`, async () => {
    const s = setup();
    const elsewhere = mkdtempSync(join(tmpdir(), "runner-"));
    writeFileSync(join(elsewhere, "runner.mjs"), `await import(process.env.APP);`);
    try {
      for (const cmd of [
        [exe, "index.mjs"],
        [exe, "."],
        [exe, join(elsewhere, "runner.mjs")],
      ]) {
        const bot = Bun.spawn(cmd, {
          cwd: app,
          env: { ...process.env, TOKEN, SANDCORD_URL: s.url, APP: join(app, "index.mjs") },
          stdout: "pipe",
          stderr: "pipe",
        });
        const [out, err] = await Promise.all([
          new Response(bot.stdout).text(),
          new Response(bot.stderr).text(),
        ]);
        expect([cmd[1], out.trim() || err]).toEqual([cmd[1], JSON.stringify([BOT, BOT, BOT, BOT])]);
      }
    } finally {
      await s.stop();
      rmSync(elsewhere, { recursive: true });
    }
  }, 30_000);
}

test("Python: a bot with voice code of its own reaches the voice server", async () => {
  // The library is loaded before connect() in one case and after it in the other.
  const code = (first: boolean) => `
import asyncio, os
${first ? "import aiohttp" : ""}
import sandcord; sandcord.connect()
import aiohttp
async def main():
    async with aiohttp.ClientSession() as http, http.ws_connect(os.environ["SANDCORD_URL"].replace("http", "wss") + "/voice/?v=8") as ws:
        print((await ws.receive_json())["op"])
asyncio.run(main())`;
  const s = setup();
  try {
    for (const first of [true, false]) {
      const p = Bun.spawn([python, "-c", code(first)], {
        env: {
          ...process.env,
          SANDCORD_URL: s.url,
          PYTHONPATH: join(import.meta.dir, "../packages/pypi/src"),
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [out, err] = await Promise.all([
        new Response(p.stdout).text(),
        new Response(p.stderr).text(),
      ]);
      expect(out.trim() || err).toBe("8");
    }
  } finally {
    await s.stop();
  }
}, 20_000);
