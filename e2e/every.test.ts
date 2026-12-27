// A hikari bot that uses every call and hears every event that hikari knows. See py/hikari_every.py.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { setup, TOKEN } from "@sandcord/server/test/helpers.ts";
import { python } from "./python.ts";

test("hikari: every call and every event", async () => {
  const s = setup();
  try {
    const bot = Bun.spawn([python, join(import.meta.dir, "py/hikari_every.py")], { env: { ...process.env, TOKEN, SANDCORD_URL: s.url }, stdout: "pipe", stderr: "pipe" });
    const [out, err] = await Promise.all([new Response(bot.stdout).text(), new Response(bot.stderr).text()]), line = out.split("\n").find((x) => x.startsWith("REPORT "));
    expect(line ?? err.slice(-2000)).toStartWith("REPORT ");
    const report = JSON.parse(line!.slice(7));
    expect(report.failed).toEqual({});
    // Discord made group chats for one old kind of app, and bots can no longer delete a server.
    expect(report["never used"]).toEqual(["add_recipient_to_group_dm", "create_group_dm_channel", "delete_guild", "remove_recipient_from_group_dm"]);
    // The first two need a right that nobody has in a private chat. Then come two names for a group of events, two faults, and an outage of Discord.
    expect(report["events never came"]).toEqual(["DMReactionDeleteAllEvent", "DMReactionDeleteEmojiEvent", "EntitlementEvent", "ExceptionEvent", "GuildUnavailableEvent", "InteractionCreateEvent", "ShardRateLimitedEvent"]);
    // hikari writes here when it cannot read an event.
    expect(err).not.toContain("raw event dispatch");
  } finally { await s.stop(); }
}, 110_000);
