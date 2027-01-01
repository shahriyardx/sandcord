// Every library can get the address with its own settings. The guide says so, so it must work.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { startServer } from "@sandcord/server/src/server.ts";
import { BOT, TOKEN } from "@sandcord/server/test/helpers.ts";
import { python } from "./python.ts";

const py = (f: string) => join(import.meta.dir, "py", f);
/** uv keeps the forks in its own folder, because py-cord and discord.py have the same name. */
const fork = (version: string) => [
  "uv",
  "run",
  "-q",
  "--no-project",
  "-p",
  "3.13",
  "--with",
  version,
  "--with",
  "audioop-lts",
  py("plain_dpy.py"),
];
const bots: Record<string, [string[], string?]> = {
  "discord.js": [["node", join(import.meta.dir, "js/plain_bot.mjs")]],
  hikari: [[python, py("plain_hikari.py")]],
  "discord.py": [[python, py("plain_dpy.py")], "discord"],
  "py-cord": [fork("py-cord==2.8.1"), "discord"],
  disnake: [fork("disnake==2.12.2"), "disnake"],
  nextcord: [fork("nextcord==3.2.0"), "nextcord"],
};
for (const [name, [cmd, LIB = ""]] of Object.entries(bots)) {
  for (const password of ["", "pass word"]) {
    test.concurrent(`${name} with only its own address option${password && ", with a password"}`, async () => {
      const s = startServer({ port: 0, password });
      const g = s.world.guilds.values().next().value!;
      const bob = [...s.world.users.values()].find((u) => u.username === "bob")!.id;
      s.world.ensureApp(BOT);
      const bot = Bun.spawn(cmd, {
        env: {
          ...process.env,
          LIB,
          TOKEN,
          SANDCORD_URL: `${s.url}${password && `/${encodeURIComponent(password)}`}`,
        },
        stdout: "ignore",
        stderr: "pipe",
      });
      try {
        for (
          let i = 0;
          i < 200 &&
          !s.log.entries.some(
            (e) =>
              (e.kind === "gateway" && e.text === "logged in") ||
              (e.kind === "event" && e.t === "GUILD_CREATE"),
          );
          i++
        ) {
          await Bun.sleep(50);
        }
        await Bun.sleep(300);
        s.world.createMessage(bob, g.system_channel_id!, { content: "!ping" });
        let answer: string | undefined;
        for (let i = 0; i < 100 && !answer; i++) {
          await Bun.sleep(50);
          answer = [...s.world.messages.values()].find(
            (m) => m.author_id === BOT && m.content.startsWith("pong"),
          )?.content;
        }
        if (!answer) {
          bot.kill();
          throw new Error(await new Response(bot.stderr).text());
        }
        expect(answer).toBe("pong 200");
      } finally {
        bot.kill();
        await bot.exited;
        await s.stop();
      }
    }, 30_000);
  }
}
