// What bots see (Windows has no signals, so a test cannot press Ctrl+C there) when sandcord stops. This needs the real program, because a test inside one process cannot stop it.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { Client } from "./helpers.ts";

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  test.skipIf(process.platform === "win32")(
    `${signal}: bots hear that they must connect again, and the program ends well`,
    async () => {
      const app = Bun.spawn(
        [process.execPath, join(import.meta.dir, "../src/cli.ts"), "start", "--temp"],
        { stdout: "pipe", stderr: "inherit" },
      );
      let text = "";
      for await (const part of app.stdout.pipeThrough(new TextDecoderStream() as any)) {
        text += part;
        if (text.includes("Ctrl+C")) {
          break;
        }
      }
      // One bot packs its data, because packed data goes out a moment later.
      const url = /http:\/\/127\.0\.0\.1:\d+/.exec(text)![0];
      const bots = [new Client(url), new Client(url, "zlib-stream")];
      for (const b of bots) {
        await b.login(1);
        await b.event("GUILD_CREATE");
      }
      app.kill(signal);
      // Without the close code, libraries count this as a fault and wait longer each time.
      expect(await Promise.all(bots.map((b) => b.closed))).toEqual([4000, 4000]);
      for (const b of bots) {
        await b.wait((p) => p.op === 7);
      }
      expect(await app.exited).toBe(0);
    },
  );
}
