// sandcord must answer as real Discord did. See real/record.ts for how the answers were recorded.
import { expect, test } from "bun:test";
import answers from "./real/answers.json";
import { compare } from "./real/compare.ts";
import type { Answer } from "./real/run.ts";
import { BOT, setup } from "./helpers.ts";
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
