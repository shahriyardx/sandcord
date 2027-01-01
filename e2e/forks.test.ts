// Libraries that started as a copy of discord.py. uv keeps them in its own folder, because two of them have the same name.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { BOT, setup, TOKEN } from "@sandcord/server/test/helpers.ts";

const helper = join(import.meta.dir, "../packages/pypi");
const file = join(import.meta.dir, "py/fork_bot.py");
for (const [lib, version] of [
  ["discord", "py-cord==2.8.1"],
  ["disnake", "disnake==2.12.2"],
  ["nextcord", "nextcord==3.2.0"],
] as const) {
  test.concurrent(`${version}: message, picture, join, slash command`, async () => {
    const s = setup();
    s.world.ensureApp(BOT);
    const bot = Bun.spawn(
      [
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
        "--with-editable",
        helper,
        file,
      ],
      {
        env: { ...process.env, LIB: lib, TOKEN, SANDCORD_URL: s.url },
        stdout: "ignore",
        stderr: "pipe",
      },
    );
    const until = async <T>(what: string, find: () => T | undefined | false): Promise<T> => {
      for (let i = 0; i < 1000 && bot.exitCode === null; i++) {
        const hit = find();
        if (hit) {
          return hit;
        }
        await Bun.sleep(50);
      }
      bot.kill();
      throw new Error(`No ${what}\n${await new Response(bot.stderr).text()}`);
    };
    const says = (text: string) =>
      until(text, () =>
        [...s.world.messages.values()].find((m) => m.author_id === BOT && m.content === text),
      );
    try {
      const command = await until("command", () =>
        s.world.apps.get(BOT)!.commands.find((c) => c.body.name === "hi"),
      );
      s.world.createMessage(s.userId("bob"), s.channelId, { content: "!ping" });
      await says("pong True");
      s.world.join(s.guildId, s.world.createUser("dave").id);
      await says("Welcome dave!");
      s.world.createApp("other-bot");
      await says("Welcome other-bot!");
      const r = (await fetch(`${s.url}/sandcord/interaction`, {
        method: "POST",
        body: JSON.stringify({
          user_id: s.userId("alice"),
          channel_id: s.channelId,
          app_id: BOT,
          type: 2,
          command_id: command.id,
        }),
      }).then((x) => x.json())) as any;
      if (!r.message_id) {
        throw new Error(
          `${JSON.stringify(r)}\n${s.log.entries
            .slice(-5)
            .map((x) => JSON.stringify(x).slice(0, 700))
            .join("\n")}`,
        );
      }
      expect(s.world.messages.get(r.message_id)!.content).toBe("hi from slash");
    } finally {
      bot.kill();
      await bot.exited;
      await s.stop();
    }
  }, 60_000);
}
