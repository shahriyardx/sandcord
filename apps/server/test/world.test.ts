import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { P } from "../src/permissions.ts";
import { openDb } from "../src/store.ts";
import type { WorldEvent } from "../src/types.ts";
import { SYSTEM, World } from "../src/world.ts";

const BOT = "111111111111111111";
let w: World;
let events: WorldEvent[];
let guildId: string;
let channelId: string;
const userId = (name: string) => [...w.users.values()].find((u) => u.username === name)!.id;
const code = (fn: () => unknown) => {
  try {
    fn();
    return 0;
  } catch (e) {
    return (e as { code: number }).code;
  }
};

beforeEach(() => {
  w = new World(openDb(":memory:"));
  events = [];
  w.onEvent((e) => events.push(e));
  const g = w.guilds.values().next().value!;
  guildId = g.id;
  channelId = g.system_channel_id!;
});

test("the first run has a server, channels, roles and members", () => {
  expect(w.guilds.size).toBe(1);
  expect(w.channelsOf(guildId).map((c) => c.type)).toEqual([4, 4, 0, 2, 0]);
  expect(w.rolesOf(guildId).map((r) => [r.name, r.position])).toEqual([
    ["@everyone", 0],
    ["Member", 1],
    ["Moderator", 2],
  ]);
  expect(w.membersOf(guildId).length).toBe(4);
});

test("a new bot joins the first server with its own role", () => {
  w.ensureApp(BOT);
  expect(events.map((e) => e.t)).toContain("GUILD_CREATE");
  expect(w.rolesOf(guildId).find((r) => r.bot_id === BOT)!.position).toBe(1);
  const n = events.length;
  w.ensureApp(BOT);
  expect(events.length).toBe(n);
});

test("join and leave send events, and a second join fails", () => {
  const u = w.createUser("dave");
  w.join(guildId, u.id);
  expect(events.at(-2)).toMatchObject({
    t: "GUILD_MEMBER_ADD",
    d: { guild_id: guildId, user: { username: "dave" } },
  });
  expect(code(() => w.join(guildId, u.id))).toBe(50035);
  w.leave(guildId, u.id);
  expect(events.at(-1)!.t).toBe("GUILD_MEMBER_REMOVE");
});

test("data is still there after a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "sandcord-"));
  const path = join(dir, "t.db");
  const db = openDb(path);
  const first = new World(db);
  const g = first.guilds.values().next().value!;
  const m = first.createMessage(g.owner_id, g.system_channel_id!, { content: "keep me" });
  db.close();
  const db2 = openDb(path);
  expect(new World(db2).message(g.system_channel_id!, m.id).content).toBe("keep me");
  db2.close();
  rmSync(dir, { recursive: true });
});

test("a bot cannot act on a member with a higher role", () => {
  w.ensureApp(BOT);
  expect(code(() => w.kick(BOT, guildId, userId("alice")))).toBe(50013);
  expect(code(() => w.kick(BOT, guildId, userId("you")))).toBe(50013);
  w.kick(BOT, guildId, userId("bob"));
  expect(w.member(guildId, userId("bob"))).toBeUndefined();
});

test("a bot can give a lower role only", () => {
  w.ensureApp(BOT);
  const role = (name: string) => w.rolesOf(guildId).find((r) => r.name === name)!;
  expect(code(() => w.setMemberRole(BOT, guildId, userId("bob"), role("Member").id, true))).toBe(
    50013,
  );
  const low = w.createRole(guildId, "low");
  w.setMemberRole(BOT, guildId, userId("bob"), low.id, true);
  expect(w.member(guildId, userId("bob"))!.roles).toContain(low.id);
  expect(code(() => w.setMemberRole(BOT, guildId, userId("bob"), "123456789012345678", true))).toBe(
    10011,
  );
});

test("a ban removes the member and stops a new join", () => {
  const bob = userId("bob");
  w.ban(SYSTEM, guildId, bob);
  expect(events.slice(-3, -1).map((e) => e.t)).toEqual(["GUILD_BAN_ADD", "GUILD_MEMBER_REMOVE"]);
  expect(code(() => w.join(guildId, bob))).toBe(40007);
  w.unban(SYSTEM, guildId, bob);
  w.join(guildId, bob);
});

test("message limits and permissions", () => {
  const bob = userId("bob");
  expect(code(() => w.createMessage(bob, channelId, { content: "  " }))).toBe(50006);
  expect(code(() => w.createMessage(bob, channelId, { content: "x".repeat(2001) }))).toBe(50035);
  w.createMessage(bob, channelId, { content: "x".repeat(2000) });
  const c = w.channels.get(channelId)!;
  w.channels.set(c.id, {
    ...c,
    overwrites: [{ id: guildId, type: 0, allow: "0", deny: P.SEND_MESSAGES.toString() }],
  });
  expect(code(() => w.createMessage(bob, channelId, { content: "hi" }))).toBe(50013);
  w.channels.set(c.id, {
    ...c,
    overwrites: [{ id: guildId, type: 0, allow: "0", deny: P.VIEW_CHANNEL.toString() }],
  });
  expect(code(() => w.createMessage(bob, channelId, { content: "hi" }))).toBe(50001);
});

test("mentions follow allowed_mentions, and only some members can ping everyone", () => {
  const bob = userId("bob");
  const alice = userId("alice");
  const you = userId("you");
  const text = `<@${alice}> @everyone`;
  expect(w.createMessage(bob, channelId, { content: text })).toMatchObject({
    mention_ids: [alice],
    mention_everyone: false,
  });
  expect(w.createMessage(you, channelId, { content: text }).mention_everyone).toBe(true);
  expect(
    w.createMessage(you, channelId, { content: text, allowed_mentions: { parse: [] } }),
  ).toMatchObject({ mention_ids: [], mention_everyone: false });
});

test("a reply pings the first author, and a reply to a deleted message fails", () => {
  const bob = userId("bob");
  const alice = userId("alice");
  const m = w.createMessage(alice, channelId, { content: "question" });
  expect(
    w.createMessage(bob, channelId, { content: "answer", message_reference: { message_id: m.id } })
      .mention_ids,
  ).toEqual([alice]);
  w.deleteMessage(alice, channelId, m.id);
  expect(
    code(() =>
      w.createMessage(bob, channelId, { content: "late", message_reference: { message_id: m.id } }),
    ),
  ).toBe(50035);
});

test("reactions count each user one time", () => {
  const bob = userId("bob");
  const alice = userId("alice");
  const m = w.createMessage(bob, channelId, { content: "vote" });
  w.react(bob, channelId, m.id, "👍", true);
  w.react(bob, channelId, m.id, "👍", true);
  w.react(alice, channelId, m.id, "👍", true);
  expect(w.message(channelId, m.id).reactions).toEqual([{ emoji: "👍", user_ids: [bob, alice] }]);
  w.react(bob, channelId, m.id, "👍", false);
  w.react(alice, channelId, m.id, "👍", false);
  expect(w.message(channelId, m.id).reactions).toEqual([]);
  expect(code(() => w.react(bob, channelId, m.id, "nope", true))).toBe(10014);
});

test("history gives the newest messages first and can page", () => {
  const you = userId("you");
  const ids = Array.from(
    { length: 5 },
    (_, i) => w.createMessage(you, channelId, { content: `${i}` }).id,
  );
  const text = (q: object) =>
    w
      .history(you, channelId, q)
      .map((m) => m.content)
      .join("");
  expect(text({ limit: 2 })).toBe("43");
  expect(text({ limit: 2, before: ids[3] })).toBe("21");
  expect(text({ limit: 2, after: ids[1] })).toBe("32");
});

test("reset keeps the bot and puts it in the new server", () => {
  w.ensureApp(BOT);
  w.reset();
  expect(w.guildsOf(BOT).length).toBe(1);
  expect(w.guilds.has(guildId)).toBe(false);
});
