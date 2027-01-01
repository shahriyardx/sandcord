// Real bots against the real server. Run "bun run setup" one time first.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { flat } from "@sandcord/server/src/components.ts";
import { vote } from "@sandcord/server/src/features/polls.ts";
import { buy, createSku } from "@sandcord/server/src/features/shop.ts";
import { BOT, setup, TOKEN } from "@sandcord/server/test/helpers.ts";
import { python } from "./python.ts";

const dir = import.meta.dir;
const bots: Record<string, string[]> = {
  "discord.js": ["node", join(dir, "js/bot.mjs")],
  "discord.js on Bun": [process.execPath, join(dir, "js/bot.mjs")],
  "discord.py": [python, join(dir, "py/discordpy_bot.py")],
  hikari: [python, join(dir, "py/hikari_bot.py")],
};

async function until<T>(what: string, find: () => T | undefined | false): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const hit = find();
    if (hit) {
      return hit;
    }
    await Bun.sleep(50);
  }
  throw new Error(`Timeout: ${what}`);
}

for (const [name, cmd] of Object.entries(bots)) {
  test.concurrent(`${name}: welcome, role, reaction, permission error, reconnect`, async () => {
    const s = setup();
    s.world.ensureApp(BOT);
    const newbie = s.world.createRole(s.guildId, "Newbie");
    const bot = Bun.spawn(cmd, {
      env: { ...process.env, TOKEN, SANDCORD_URL: s.url },
      stdout: "pipe",
      stderr: "pipe",
    });
    const says = (text: string) =>
      until(`${name} says "${text}"`, () =>
        [...s.world.messages.values()].find((m) => m.author_id === BOT && m.content === text),
      );
    const loggedIn = (text: string) =>
      until(`${name} ${text}`, () =>
        s.log.entries.some((e) => e.kind === "gateway" && e.text === text),
      );
    try {
      let out = "";
      (async () => {
        for await (const chunk of bot.stdout) {
          out += new TextDecoder().decode(chunk);
        }
      })();
      await until("READY", () => out.includes("READY"));

      const dave = s.world.createUser("dave");
      s.world.join(s.guildId, dave.id);
      const welcome = await says("Welcome dave!");
      await until("reaction", () =>
        s.world.message(s.channelId, welcome.id).reactions.some((r) => r.emoji === "👋"),
      );
      await until("role", () => s.world.member(s.guildId, dave.id)!.roles.includes(newbie.id));

      s.world.createMessage(s.userId("bob"), s.channelId, { content: "!kick alice" });
      await says("error 50013");

      const ask = s.world.createMessage(s.userId("bob"), s.channelId, { content: "!card" });
      await says("hello in private");
      const card = [...s.world.messages.values()].find((m) => m.attachments?.length)!;
      expect(card).toMatchObject({
        channel_id: s.channelId,
        attachments: [{ filename: "card.png", width: 128, content_type: "image/png" }],
      });
      await until("channel", () =>
        s.world.channelsOf(s.guildId).some((c) => c.name === "made-by-bot"),
      );
      await until("pin", () => s.world.message(s.channelId, ask.id).pinned_at);

      // Slash command, suggestion, button, menu, form, user command, new components.
      const alice = s.userId("alice");
      const bob = s.userId("bob");
      const known = s.world.apps.get(BOT)!.commands;
      const use = async (body: object) => {
        const r = (await fetch(`${s.url}/sandcord/interaction`, {
          method: "POST",
          body: JSON.stringify({ user_id: alice, channel_id: s.channelId, app_id: BOT, ...body }),
        }).then((x) => x.json())) as any;
        if (!r.result || r.result === "failed") {
          throw new Error(`${JSON.stringify(body)} gave ${JSON.stringify(r)}`);
        }
        return r;
      };
      const id = (command: string) => known.find((c) => c.body.name === command)!.id;
      expect(
        (
          await use({
            type: 4,
            command_id: id("panel"),
            options: [{ name: "topic", value: "tea", focused: true }],
          })
        ).choices,
      ).toMatchObject([{ name: "TEA", value: "tea" }]);
      const panel = await use({
        type: 2,
        command_id: id("panel"),
        options: [
          { name: "topic", value: "tea" },
          { name: "who", value: bob },
        ],
      });
      expect(panel.result).toBe("deferred");
      await says("tea bob");
      await says("followed");
      const press = (custom_id: string, more: object = {}) =>
        use({
          type: 3,
          message_id: panel.message_id,
          custom_id: flat(s.world.messages.get(panel.message_id)!.components as any[]).find((x) =>
            x.custom_id?.endsWith(custom_id),
          )!.custom_id,
          ...more,
        });
      const form = await press("open");
      const fields = flat(form.modal.components);
      const values = Object.fromEntries(
        fields.filter((f) => f.custom_id).map((f) => [f.custom_id, f.type === 4 ? "Ann" : ["red"]]),
      );
      const sent = s.world.messages.get(
        (await use({ type: 5, parent_id: form.id, values })).message_id,
      )!;
      expect(sent.content).toStartWith("hi Ann");
      expect(sent.ephemeral_to).toBe(alice);
      await press("pick", { values: ["b"] });
      await says("picked b");
      await use({ type: 2, command_id: id("Info"), target_id: bob });
      await says("info bob");
      const fancy = await use({ type: 2, command_id: id("fancy") });
      expect(s.world.messages.get(fancy.message_id)!.components).toMatchObject([
        { type: 17, accent_color: 255, components: [{ content: "fancy text" }] },
      ]);

      // Test purchases: a premium button, a test entitlement and a plan.
      if (name !== "hikari") {
        const sku = createSku(s.world, { app_id: BOT, name: "VIP", type: 5 });
        s.world.createMessage(bob, s.channelId, { content: "!shop" });
        const shop = await until("shop", () =>
          [...s.world.messages.values()].find(
            (m) => m.author_id === BOT && m.content.startsWith("shop"),
          ),
        );
        expect(shop.content).toBe("shop ok");
        expect(flat(shop.components as any[]).find((x) => x.style === 6)!.sku_id).toBe(sku.id);
        buy(s.world, { user_id: bob, sku_id: sku.id });
        await says("plan VIP 1 active");
      }

      // Threads, webhooks, invites, emoji, stickers, forums, events, automod and polls.
      s.world.createMessage(bob, s.channelId, { content: "!extras" });
      const done = await until("extras", () =>
        [...s.world.messages.values()].find(
          (m) => m.author_id === BOT && m.content.startsWith("extras"),
        ),
      );
      expect(done.content).toBe("extras ok");
      expect(
        [...s.world.messages.values()].find((m) => m.content === "by hook 2")!.webhook_author!
          .username,
      ).toBe("Robo");
      vote(s.world, bob, s.channelId, [...s.world.messages.values()].find((m) => m.poll)!.id, [1]);
      expect(() => s.world.createMessage(bob, s.channelId, { content: "badword" })).toThrow(
        "automatic moderation",
      );
      await Bun.sleep(300);
      s.world.createMessage(bob, s.channelId, { content: "!heard" });
      const heard = await until("heard", () =>
        [...s.world.messages.values()].find((m) => m.content.startsWith("heard")),
      );
      expect(heard.content).toMatch(/^heard (10 of 10|8 of 8)/); // hikari knows no automod events.

      // A second bot in the server must not disturb the first.
      s.world.createApp("other-bot");
      await says("Welcome other-bot!");
      s.world.createMessage(bob, s.channelId, { content: "!heard" });
      await until(
        "still here",
        () =>
          [...s.world.messages.values()].filter((m) => m.content.startsWith("heard")).length > 1,
      );

      expect(s.gateway.disconnect(BOT, true)).toBe(1);
      await until("bot is offline", () =>
        s.log.entries.some((e) => e.kind === "gateway" && e.text === "disconnected"),
      );
      // The missed event is a message. discord.js ignores a missed GUILD_MEMBER_ADD while it resumes.
      s.world.createMessage(s.userId("bob"), s.channelId, { content: "!ping" });
      await loggedIn("resumed");
      await says("pong");
      await Bun.sleep(200);
      s.world.join(s.guildId, s.world.createUser("erin").id);
      await says("Welcome erin!");
    } catch (e) {
      bot.kill();
      throw new Error(
        `${(e as Error).message}\n${await new Response(bot.stderr).text()}\n${s.log.entries
          .slice(-6)
          .map((x) => JSON.stringify(x).slice(0, 600))
          .join("\n")}`,
      );
    } finally {
      bot.kill();
      await bot.exited;
      await s.stop();
    }
  }, 40_000);
}
