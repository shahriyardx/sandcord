// sandcord must answer as real Discord did. See real/record.ts for how the answers were recorded.
import { expect, test } from "bun:test";
import answers from "./real/answers.json";
import { compare } from "./real/compare.ts";
import type { Answer } from "./real/run.ts";
import { BOT, Client, setup } from "./helpers.ts";
import { onSandcord } from "./real/sandcord.ts";

test("330 requests get the same answers as from real Discord", async () => {
  const different = compare(answers as Answer[], await onSandcord());
  expect(different.map((x) => `${x.step.slice(0, 200)}\n   ${x.differences.join("\n   ")}`)).toEqual([]);
}, 30_000);

test("a pin does not tell if a message exists where the bot cannot look", async () => {
  const s = setup();
  s.world.ensureApp(BOT);
  try {
    const hidden = s.world.addChannel(null, s.guildId, { name: "hidden", permission_overwrites: [{ id: s.guildId, type: 0, deny: "1024" }] }), m = s.world.createMessage(s.world.guilds.get(s.guildId)!.owner_id, hidden.id, { content: "secret" });
    const pin = async (id: string) => { const r = await s.api("PUT", `/channels/${hidden.id}/messages/pins/${id}`); return [r.status, r.body.code]; };
    expect(await pin(m.id)).toEqual([403, 50001]);
    expect(await pin("110000000000000001")).toEqual([403, 50001]);
  } finally { await s.stop(); }
});

test("times have the form of real Discord, which older Python versions need", async () => {
  const s = setup(), form = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}\+00:00$/;
  s.world.ensureApp(BOT);
  const c = new Client(s.url);
  try {
    await c.login(1);
    expect((await c.event("GUILD_CREATE")).d.joined_at).toMatch(form);
    const m = (await s.api("POST", `/channels/${s.channelId}/messages`, { content: "Say 2026-01-01T00:00:00.000Z" })).body;
    expect(m.timestamp).toMatch(form);
    expect(m.content).toBe("Say 2026-01-01T00:00:00.000Z");
    // The same time can come back in a request.
    expect((await s.api("PATCH", `/guilds/${s.guildId}/members/${s.userId("bob")}`, { communication_disabled_until: new Date(Date.now() + 60_000).toISOString().replace("Z", "000+00:00") })).status).toBe(200);
  } finally { c.ws.close(); await s.stop(); }
});
