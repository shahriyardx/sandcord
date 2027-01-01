// Real voice libraries: a bot joins, plays a file, and hears a person.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { BOT, setup, TOKEN } from "@sandcord/server/test/helpers.ts";
import { python } from "./python.ts";

const js = join(import.meta.dir, "js/bot.mjs");
const bots: Record<string, string[]> = {
  "discord.js": ["node", js],
  "discord.js on Bun": [process.execPath, js],
  "discord.py": [python, join(import.meta.dir, "py/discordpy_bot.py")],
};

for (const [name, cmd] of Object.entries(bots)) {
  test.concurrent(`${name}: voice`, async () => {
    const s = setup();
    const bob = s.userId("bob");
    const voice = s.world.channelsOf(s.guildId).find((c) => c.type === 2)!.id;
    s.world.ensureApp(BOT);
    s.world.setVoice(bob, s.guildId, { channel_id: voice });
    const page = new WebSocket(`${s.url.replace("http", "ws")}/sandcord/live`);
    const sounds: string[] = [];
    page.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "sound" && m.user_id === BOT) {
        sounds.push(m.data);
      }
    };
    const bot = Bun.spawn(cmd, {
      env: { ...process.env, TOKEN, SANDCORD_URL: s.url },
      stdout: "pipe",
      stderr: "pipe",
    });
    const says = async (start: string) => {
      for (let i = 0; i < 300; i++) {
        const m = [...s.world.messages.values()].find(
          (x) =>
            x.author_id === BOT &&
            (x.content.startsWith(start) || x.content.startsWith("sound failed")),
        );
        if (m) {
          return m.content;
        }
        await Bun.sleep(50);
      }
      throw new Error(
        `Timeout: ${start}\n${bot.kill() ?? ""}${await new Response(bot.stderr).text()}\n${s.log.entries
          .slice(-8)
          .map((x) => JSON.stringify(x).slice(0, 400))
          .join("\n")}`,
      );
    };
    try {
      for (let out = ""; !out.includes("READY"); ) {
        for await (const chunk of bot.stdout) {
          out += new TextDecoder().decode(chunk);
          if (out.includes("READY")) {
            break;
          }
        }
      }
      s.world.createMessage(bob, s.channelId, { content: "!sound" });
      expect(await says("played")).toBe("played");
      expect(sounds.length).toBeGreaterThan(45); // One second has 50 packets.
      if (name.startsWith("discord.js")) {
        const talk = setInterval(
          () =>
            page.send(
              JSON.stringify({
                type: "say",
                user_id: bob,
                guild_id: s.guildId,
                data: Buffer.from("hello").toString("base64"),
              }),
            ),
          20,
        );
        try {
          expect(await says("you said")).toBe("you said hello");
        } finally {
          clearInterval(talk);
        }
      }
      for (let i = 0; i < 100 && s.world.voice.has(`${s.guildId}:${BOT}`); i++) {
        await Bun.sleep(20);
      }
      expect(s.world.voice.has(`${s.guildId}:${BOT}`)).toBe(false);
    } finally {
      bot.kill();
      await bot.exited;
      page.close();
      await s.stop();
    }
  }, 40_000);
}
