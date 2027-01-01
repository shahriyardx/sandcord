import { expect, test } from "bun:test";
import { botIdFromToken, isId, makeToken, newId, parseJson } from "../src/ids.ts";
import { ALL, computePermissions, isAbove, P } from "../src/permissions.ts";
import type { Channel, Guild, Member, Role } from "../src/types.ts";

const guild: Guild = { id: "1", name: "g", owner_id: "9", system_channel_id: null };
const role = (id: string, permissions: bigint, position = 1): Role => ({
  id,
  guild_id: "1",
  name: id,
  color: 0,
  hoist: false,
  mentionable: false,
  permissions: permissions.toString(),
  position,
  bot_id: null,
});
const member = (roles: string[], extra: Partial<Member> = {}): Member => ({
  guild_id: "1",
  user_id: "5",
  nick: null,
  roles,
  joined_at: "",
  timeout_until: null,
  ...extra,
});
const channel = (overwrites: Channel["overwrites"]): Channel => ({
  id: "7",
  guild_id: "1",
  type: 0,
  name: "c",
  topic: null,
  position: 0,
  parent_id: null,
  overwrites,
  last_message_id: null,
});
const everyone = role("1", P.VIEW_CHANNEL | P.SEND_MESSAGES, 0);

test("ids are unique and go up", () => {
  const ids = Array.from({ length: 5000 }, newId);
  expect(ids.every(isId)).toBe(true);
  expect(ids.every((id, i) => i === 0 || BigInt(id) > BigInt(ids[i - 1]!))).toBe(true);
});

test("a token holds the bot id, and a bad token gives null", () => {
  expect(botIdFromToken(makeToken("111111111111111111"))).toBe("111111111111111111");
  for (const bad of [
    "",
    "x.y.z",
    "no-dots",
    `${Buffer.from("not-a-number-at-all").toString("base64url")}.a.b`,
  ]) {
    expect(botIdFromToken(bad)).toBeNull();
  }
});

test("large numbers in JSON keep all digits", () => {
  expect(
    parseJson('{"id":1586428927109234688,"n":5,"list":[1586428927109234689],"f":1.5}'),
  ).toEqual({ id: "1586428927109234688", n: 5, list: ["1586428927109234689"], f: 1.5 });
});

test("owner and administrator can do all things", () => {
  expect(computePermissions(guild, [everyone], member([], { user_id: "9" }))).toBe(ALL);
  expect(
    computePermissions(
      guild,
      [everyone, role("2", P.ADMINISTRATOR)],
      member(["2"]),
      channel([{ id: "1", type: 0, allow: "0", deny: ALL.toString() }]),
    ),
  ).toBe(ALL);
});

test("a role allow beats a role deny, and a member rule beats both", () => {
  const roles = [everyone, role("2", 0n), role("3", 0n)];
  const S = P.SEND_MESSAGES.toString();
  const roleRules: Channel["overwrites"] = [
    { id: "2", type: 0, allow: "0", deny: S },
    { id: "3", type: 0, allow: S, deny: "0" },
  ];
  expect(
    computePermissions(guild, roles, member(["2", "3"]), channel(roleRules)) & P.SEND_MESSAGES,
  ).toBe(P.SEND_MESSAGES);
  expect(
    computePermissions(
      guild,
      roles,
      member(["2", "3"]),
      channel([...roleRules, { id: "5", type: 1, allow: "0", deny: S }]),
    ) & P.SEND_MESSAGES,
  ).toBe(0n);
});

test("a hidden channel gives no permissions", () => {
  expect(
    computePermissions(
      guild,
      [everyone],
      member([]),
      channel([{ id: "1", type: 0, allow: "0", deny: P.VIEW_CHANNEL.toString() }]),
    ),
  ).toBe(0n);
});

test("a member in timeout can only read", () => {
  const soon = new Date(Date.now() + 60_000).toISOString();
  const past = new Date(Date.now() - 1).toISOString();
  expect(computePermissions(guild, [everyone], member([], { timeout_until: soon }))).toBe(
    P.VIEW_CHANNEL,
  );
  expect(
    computePermissions(guild, [everyone], member([], { timeout_until: past })) & P.SEND_MESSAGES,
  ).toBe(P.SEND_MESSAGES);
});

test("on equal positions the older role is higher", () => {
  expect(isAbove(role("2", 0n), role("3", 0n))).toBe(true);
  expect(isAbove(role("3", 0n, 2), role("2", 0n, 1))).toBe(true);
});
