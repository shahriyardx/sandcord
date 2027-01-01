// Real bots while Discord fails: they must try again, wait, and come back after an outage.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { BOT, setup, TOKEN } from "@sandcord/server/test/helpers.ts";
import { python } from "./python.ts";

const bots: Record<string, string[]> = {
  "discord.js": ["node", join(import.meta.dir, "js/bot.mjs")],
  "discord.py": [python, join(import.meta.dir, "py/discordpy_bot.py")],
  hikari: [python, join(import.meta.dir, "py/hikari_bot.py")],
};
async function until<T>(what: string, find: () => T | undefined | false): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const hit = find();
    if (hit) {
      return hit;
    }
    await Bun.sleep(50);
  }
  throw new Error(`Timeout: ${what}`);
}
for (const [name, cmd] of Object.entries(bots)) {
  test.concurrent(`${name}: errors, a rate limit, a slow answer and an outage`, async () => {
    const s = setup();
    s.world.ensureApp(BOT);
    s.world.createRole(s.guildId, "Newbie");
    const bot = Bun.spawn(cmd, {
      env: { ...process.env, TOKEN, SANDCORD_URL: s.url },
      stdout: "pipe",
      stderr: "ignore",
    });
    const control = (path: string, body: object) =>
      fetch(`${s.url}/sandcord/${path}`, { method: "POST", body: JSON.stringify(body) }).then((r) =>
        expect(r.status).toBe(200),
      );
    const welcomes = (who: string) =>
      [...s.world.messages.values()].filter(
        (m) => m.author_id === BOT && m.content === `Welcome ${who}!`,
      ).length;
    const calls = () =>
      s.log.entries.filter(
        (e) =>
          e.kind === "rest" && e.method === "POST" && /^\/channels\/\d+\/messages$/.test(e.path),
      ) as any[];
    const welcome = async (who: string) => {
      const n = calls().length;
      const at = Date.now();
      s.world.join(s.guildId, s.world.createUser(who).id);
      await until(`welcome ${who}`, () => welcomes(who));
      return {
        took: Date.now() - at,
        status: calls()
          .slice(n)
          .map((e) => e.status),
      };
    };
    try {
      let out = "";
      (async () => {
        for await (const chunk of bot.stdout) {
          out += new TextDecoder().decode(chunk);
        }
      })();
      await until("READY", () => out.includes("READY"));
      const path = "/channels/*/messages";
      const method = "POST";
      await control("fault", { status: 500, method, path });
      expect((await welcome("anna")).status).toEqual([500, 200]);
      await control("fault", { status: 502, method, path });
      expect((await welcome("ben")).status).toEqual([502, 200]);
      await control("fault", { status: 429, retry_after: 1.5, method, path });
      const slow = await welcome("carl");
      expect(slow.status).toEqual([429, 200]);
      expect(slow.took).toBeGreaterThan(1400);
      await control("fault", { delay: 1, method, path });
      expect((await welcome("dora")).took).toBeGreaterThan(950);
      expect(welcomes("dora")).toBe(1);
      // The bot also gives a role. An outage in the middle of that is an error that our small bots do not catch, and they would stop.
      const dora = [...s.world.users.values()].find((u) => u.username === "dora")!.id;
      await until("role of dora", () => s.world.member(s.guildId, dora)!.roles.length > 0);
      // Nobody is welcomed while the server is down. After it, all is as before.
      await control("outage", { guild_id: s.guildId });
      s.world.join(s.guildId, s.world.createUser("ghost").id);
      await Bun.sleep(400);
      await control("outage", { guild_id: s.guildId, on: false });
      await Bun.sleep(400);
      expect((await welcome("emil")).status).toEqual([200]);
      expect(welcomes("ghost")).toBe(0);
      expect(bot.exitCode).toBe(null);
    } finally {
      bot.kill();
      await s.stop();
    }
  }, 60_000);
}

for (const [name, cmd] of Object.entries(bots)) {
  test.concurrent(`${name}: eight people come at once, with the real rate limits`, async () => {
    const s = setup();
    s.world.ensureApp(BOT);
    s.world.createRole(s.guildId, "Newbie");
    const bot = Bun.spawn(cmd, {
      env: { ...process.env, TOKEN, SANDCORD_URL: s.url },
      stdout: "pipe",
      stderr: "ignore",
    });
    try {
      let out = "";
      (async () => {
        for await (const chunk of bot.stdout) {
          out += new TextDecoder().decode(chunk);
        }
      })();
      await until("READY", () => out.includes("READY"));
      s.limits.on = true;
      const start = Date.now();
      const people = Array.from({ length: 8 }, (_, i) => {
        const u = s.world.createUser(`guest${i}`);
        s.world.join(s.guildId, u.id);
        return u;
      });
      const greeted = (who: string) =>
        [...s.world.messages.values()].filter(
          (m) => m.author_id === BOT && m.content === `Welcome ${who}!`,
        ).length;
      await until("all roles", () =>
        people.every((u) => s.world.member(s.guildId, u.id)!.roles.length > 0),
      );
      // Nobody is forgotten, nobody is greeted two times, and five at once is the most.
      expect(people.map((u) => greeted(u.username))).toEqual(people.map(() => 1));
      expect(Date.now() - start).toBeGreaterThan(1800);
      const refused = s.log.entries.filter((e) => e.kind === "rest" && e.status === 429).length;
      expect(refused).toBeLessThan(12);
    } finally {
      bot.kill();
      await s.stop();
    }
  }, 60_000);
}
