// Hikari bots that use every call with every option, hear every event, and also run in web mode and with several shards. See py/hikari_*.py.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { setup, TOKEN } from "@sandcord/server/test/helpers.ts";
import { python } from "./python.ts";

const run = async (file: string) => {
  const s = setup();
  try {
    const bot = Bun.spawn([python, join(import.meta.dir, "py", file)], {
      env: { ...process.env, TOKEN, SANDCORD_URL: s.url },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err] = await Promise.all([
      new Response(bot.stdout).text(),
      new Response(bot.stderr).text(),
    ]);
    const line = out.split("\n").find((x) => x.startsWith("REPORT "));
    if (!line) {
      throw new Error(`${file} gave no report: ${err.slice(-2000)}`);
    }
    return { ...JSON.parse(line.slice(7)), err } as {
      failed: Record<string, string>;
      "never used": string[];
      "events never came": string[];
      "options never used": Record<string, string[]>;
      err: string;
    };
  } finally {
    await s.stop();
  }
};
const FILES = [
  "hikari_every.py",
  "hikari_options.py",
  "hikari_web.py",
  "hikari_shards.py",
] as const;
let all: Record<string, Awaited<ReturnType<typeof run>>>;
beforeAll(async () => {
  all = Object.fromEntries(await Promise.all(FILES.map(async (f) => [f, await run(f)])));
}, 110_000);
afterAll(() => {});

for (const f of FILES) {
  test(`${f}: no step fails, and hikari can read each event`, () => {
    expect(all[f]!.failed).toEqual({});
    expect(all[f]!.err).not.toContain("raw event dispatch");
  });
}
test("every call, every option and every event was there", () => {
  const three = FILES.slice(0, 3).map((f) => all[f]!);
  const both = (k: "never used" | "events never came") =>
    three[0]![k].filter((x) => three.every((r) => r[k].includes(x)));
  // Bots can no longer delete a server.
  expect(both("never used")).toEqual(["delete_guild"]);
  const left = Object.keys(Object.assign({}, ...three.map((r) => r["options never used"]))).flatMap(
    (call) => {
      const users = three
        .filter((r) => !r["never used"].includes(call))
        .map((r) => r["options never used"][call] ?? []);
      return users[0]!.filter((o) => users.every((u) => u.includes(o))).map((o) => `${call}: ${o}`);
    },
  );
  expect(left).toEqual([]);
  // The first two need a right that nobody has in a private chat. Then come two names for a group of events, two faults, and an outage of Discord.
  expect(both("events never came")).toEqual([
    "DMReactionDeleteAllEvent",
    "DMReactionDeleteEmojiEvent",
    "EntitlementEvent",
    "ExceptionEvent",
    "GuildUnavailableEvent",
    "InteractionCreateEvent",
    "ShardRateLimitedEvent",
  ]);
});
