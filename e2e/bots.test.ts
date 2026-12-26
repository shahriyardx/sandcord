// Real bots against the real server. Run "bun run setup" one time first.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { BOT, setup, TOKEN } from "@fakecord/server/test/helpers.ts";

const dir = import.meta.dir;
const python = join(dir, "py/.venv/bin/python");
const bots: Record<string, string[]> = {
  "discord.js": ["node", join(dir, "js/bot.mjs")],
  "discord.js on Bun": [process.execPath, join(dir, "js/bot.mjs")],
  "discord.py": [python, join(dir, "py/discordpy_bot.py")],
  "hikari": [python, join(dir, "py/hikari_bot.py")],
};

async function until<T>(what: string, find: () => T | undefined | false): Promise<T> {
  for (let i = 0; i < 300; i++) { const hit = find(); if (hit) return hit; await Bun.sleep(50); }
  throw new Error(`Timeout: ${what}`);
}

for (const [name, cmd] of Object.entries(bots)) {
  test.concurrent(`${name}: welcome, role, reaction, permission error, reconnect`, async () => {
    const s = setup();
    s.world.ensureApp(BOT);
    const newbie = s.world.createRole(s.guildId, "Newbie");
    const bot = Bun.spawn(cmd, { env: { ...process.env, TOKEN, FAKECORD_URL: s.url }, stdout: "pipe", stderr: "pipe" });
    const says = (text: string) => until(`${name} says "${text}"`, () => [...s.world.messages.values()].find((m) => m.author_id === BOT && m.content === text));
    const loggedIn = (text: string) => until(`${name} ${text}`, () => s.log.entries.some((e) => e.kind === "gateway" && e.text === text));
    try {
      let out = "";
      (async () => { for await (const chunk of bot.stdout) out += new TextDecoder().decode(chunk); })();
      await until("READY", () => out.includes("READY"));

      const dave = s.world.createUser("dave");
      s.world.join(s.guildId, dave.id);
      const welcome = await says("Welcome dave!");
      await until("reaction", () => s.world.message(s.channelId, welcome.id).reactions.some((r) => r.emoji === "👋"));
      await until("role", () => s.world.member(s.guildId, dave.id)!.roles.includes(newbie.id));

      s.world.createMessage(s.userId("bob"), s.channelId, { content: "!kick alice" });
      await says("error 50013");

      const ask = s.world.createMessage(s.userId("bob"), s.channelId, { content: "!card" });
      await says("hello in private");
      const card = [...s.world.messages.values()].find((m) => m.attachments?.length)!;
      expect(card).toMatchObject({ channel_id: s.channelId, attachments: [{ filename: "card.png", width: 128, content_type: "image/png" }] });
      await until("channel", () => s.world.channelsOf(s.guildId).some((c) => c.name === "made-by-bot"));
      await until("pin", () => s.world.message(s.channelId, ask.id).pinned_at);

      expect(s.gateway.disconnect(BOT, true)).toBe(1);
      await until("bot is offline", () => s.log.entries.some((e) => e.kind === "gateway" && e.text === "disconnected"));
      // The missed event is a message. discord.js ignores a missed GUILD_MEMBER_ADD while it resumes.
      s.world.createMessage(s.userId("bob"), s.channelId, { content: "!ping" });
      await loggedIn("resumed");
      await says("pong");
      await Bun.sleep(200);
      s.world.join(s.guildId, s.world.createUser("erin").id);
      await says("Welcome erin!");
    } catch (e) {
      bot.kill();
      throw new Error(`${(e as Error).message}\n${await new Response(bot.stderr).text()}\n${s.log.entries.slice(-8).map((x) => JSON.stringify(x).slice(0, 200)).join("\n")}`);
    } finally {
      bot.kill();
      await bot.exited;
      await s.stop();
    }
  }, 40_000);
}
