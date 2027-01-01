// sandcord must answer as real Discord did. See real/record.ts for how the answers were recorded.
import { expect, test } from "bun:test";
import { bucketOf, Limits, rateOf } from "../src/rest.ts";
import { BOT, Client, setup } from "./helpers.ts";
import answers from "./real/answers.json";
import { compare } from "./real/compare.ts";
import type { Answer } from "./real/run.ts";
import { onSandcord } from "./real/sandcord.ts";

test("330 requests get the same answers as from real Discord", async () => {
  const different = compare(answers as Answer[], await onSandcord());
  expect(
    different.map((x) => `${x.step.slice(0, 200)}\n   ${x.differences.join("\n   ")}`),
  ).toEqual([]);
}, 30_000);

test("a pin does not tell if a message exists where the bot cannot look", async () => {
  const s = setup();
  s.world.ensureApp(BOT);
  try {
    const hidden = s.world.addChannel(null, s.guildId, {
      name: "hidden",
      permission_overwrites: [{ id: s.guildId, type: 0, deny: "1024" }],
    });
    const m = s.world.createMessage(s.world.guilds.get(s.guildId)!.owner_id, hidden.id, {
      content: "secret",
    });
    const pin = async (id: string) => {
      const r = await s.api("PUT", `/channels/${hidden.id}/messages/pins/${id}`);
      return [r.status, r.body.code];
    };
    expect(await pin(m.id)).toEqual([403, 50001]);
    expect(await pin("110000000000000001")).toEqual([403, 50001]);
  } finally {
    await s.stop();
  }
});

test("times have the form of real Discord, which older Python versions need", async () => {
  const s = setup();
  const form = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}\+00:00$/;
  s.world.ensureApp(BOT);
  const c = new Client(s.url);
  try {
    await c.login(1);
    expect((await c.event("GUILD_CREATE")).d.joined_at).toMatch(form);
    const m = (
      await s.api("POST", `/channels/${s.channelId}/messages`, {
        content: "Say 2026-01-01T00:00:00.000Z",
      })
    ).body;
    expect(m.timestamp).toMatch(form);
    expect(m.content).toBe("Say 2026-01-01T00:00:00.000Z");
    // The same time can come back in a request.
    expect(
      (
        await s.api("PATCH", `/guilds/${s.guildId}/members/${s.userId("bob")}`, {
          communication_disabled_until: new Date(Date.now() + 60_000)
            .toISOString()
            .replace("Z", "000+00:00"),
        })
      ).status,
    ).toBe(200);
  } finally {
    c.ws.close();
    await s.stop();
  }
});

test("the rate limits are the ones that real Discord sent", () => {
  const wrong: string[] = [];
  const seen = new Set<string>();
  const id = "123456789012345678";
  for (const { step, status, limit } of answers as Answer[]) {
    const [method, path] = step.split(" ") as [string, string];
    const real = path
      .split("?")[0]!
      .replace(/\{hooktoken\}/g, "x".repeat(68))
      .replace(/\{invite\}/g, "abc")
      .replace(/\{\w+\}/g, id);
    const key = `${method} ${path.replace(/\d{17,}|\{m\d\}|\{h1\}/g, "ID")}`;
    // A wrong request often has another limit, or none.
    if (!limit || status >= 400 || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const [most, after] = limit.replace("s", "").split(" in ").map(Number) as [number, number];
    const ours = new Limits();
    ours.on = true;
    const got = ours.take("x", ...rateOf(bucketOf(method, real)));
    // The time can be shorter if the window began before our request.
    if (
      got.limit !== most ||
      (most < 1000 && (Math.round(got.wait) < after - 1 || (after > 5 && got.wait > after * 1.6)))
    ) {
      wrong.push(`${key}: Discord ${limit}, sandcord ${got.limit} in ${got.wait.toFixed(1)}s`);
    }
  }
  expect(seen.size).toBeGreaterThan(60);
  expect(wrong).toEqual([]);
});
test("a slow refill: five at once, and then one more after each part of the time", () => {
  let now = 1000;
  const l = new Limits(() => now);
  const go = () => l.take("k", 5, 20, true);
  l.on = true;
  expect(
    [1, 2, 3, 4, 5].map(() => {
      const x = go();
      return [x.ok, x.left, Math.round(x.wait)];
    }),
  ).toEqual([
    [true, 4, 4],
    [true, 3, 8],
    [true, 2, 12],
    [true, 1, 16],
    [true, 0, 20],
  ]);
  expect([go().ok, Math.round(go().wait)]).toEqual([false, 4]);
  now += 4.01;
  expect([go().ok, go().ok]).toEqual([true, false]);
  now += 100;
  expect(go().left).toBe(4);
});
