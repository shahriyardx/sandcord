// Each way to start a bot must end at fakecord, also when the libraries load before connect().
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOT, setup, TOKEN } from "@fakecord/server/test/helpers.ts";

const app = join(import.meta.dir, "js/app");
for (const [runtime, exe] of [["Node", "node"], ["Bun", process.execPath]] as const) {
  test(`${runtime}: every way to start reaches fakecord`, async () => {
    const s = setup(), elsewhere = mkdtempSync(join(tmpdir(), "runner-"));
    writeFileSync(join(elsewhere, "runner.mjs"), `await import(process.env.APP);`);
    try {
      for (const cmd of [[exe, "index.mjs"], [exe, "."], [exe, join(elsewhere, "runner.mjs")]]) {
        const bot = Bun.spawn(cmd, { cwd: app, env: { ...process.env, TOKEN, FAKECORD_URL: s.url, APP: join(app, "index.mjs") }, stdout: "pipe", stderr: "pipe" });
        const [out, err] = await Promise.all([new Response(bot.stdout).text(), new Response(bot.stderr).text()]);
        expect([cmd[1], out.trim() || err]).toEqual([cmd[1], JSON.stringify([BOT, BOT, BOT, BOT])]);
      }
    } finally { await s.stop(); rmSync(elsewhere, { recursive: true }); }
  }, 30_000);
}
