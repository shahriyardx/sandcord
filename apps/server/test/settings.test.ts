// Slow mode, rate limits, and the server settings that Discord's own app has: safety, rules and boosts.

import { afterEach, beforeEach, expect, test } from "bun:test";
import { command } from "../src/client.ts";
import { P } from "../src/permissions.ts";
import { BOT, Client, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
beforeEach(() => {
  s = setup();
  s.world.ensureApp(BOT);
});
afterEach(() => s.stop());
const g = () => `/guilds/${s.guildId}`;
const ch = () => `/channels/${s.channelId}`;
const online = async () => {
  const c = await new Client(s.url).login((1 << 22) - 1);
  await c.event("GUILD_CREATE");
  return c;
};
const as = async (who: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.url}/sandcord/as/${who}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const slow = () => {
  const c = s.world.channels.get(s.channelId)!;
  s.world.channels.set(c.id, { ...c, rate_limit_per_user: 60 });
};
const say = (who: string, content: string) => s.world.createMessage(who, s.channelId, { content });

test("slow mode never stops a bot, whatever its permissions are", () => {
  const own = s.world.rolesOf(s.guildId).find((r) => r.bot_id === BOT)!;
  s.world.roles.set(own.id, { ...own, permissions: (P.VIEW_CHANNEL | P.SEND_MESSAGES).toString() });
  slow();
  say(BOT, "1");
  say(BOT, "2");
});

test("only the bypass permission lets a person skip slow mode", () => {
  const bob = s.userId("bob");
  const role = (permissions: bigint) =>
    s.world.setMemberRole(
      null,
      s.guildId,
      bob,
      s.world.createRole(s.guildId, "r", { permissions: permissions.toString() }).id,
      true,
    );
  slow();
  role(P.MANAGE_MESSAGES | P.MANAGE_CHANNELS);
  say(bob, "1");
  expect(() => say(bob, "2")).toThrow("slowmode");
  role(P.BYPASS_SLOWMODE);
  say(bob, "3");
});

test("a deleted message still counts for slow mode", () => {
  const bob = s.userId("bob");
  slow();
  s.world.removeMessage(say(bob, "1"));
  expect(() => say(bob, "2")).toThrow("slowmode");
});

test("slow mode counts new threads apart from messages", async () => {
  const bob = s.userId("bob");
  const thread = () => as(bob, "POST", `${ch()}/threads`, { name: "t", type: 11 });
  slow();
  say(bob, "1");
  expect((await thread()).status).toBe(201);
  const no = await thread();
  expect(no.status).toBe(429);
  expect(no.body).toMatchObject({ code: 20016, retry_after: expect.any(Number) });
});

test("rate limits: a bot can rename a channel twice in ten minutes", async () => {
  s.limits.on = true;
  for (const name of ["a", "b"]) {
    expect((await s.api("PATCH", ch(), { name })).status).toBe(200);
  }
  const no = await s.api("PATCH", ch(), { name: "c" });
  expect(no.status).toBe(429);
  expect(no.body.retry_after).toBeGreaterThan(500);
  // Other changes of the channel have their own limit.
  expect((await s.api("PATCH", ch(), { nsfw: true })).status).toBe(200);
});

test("rate limits: 50 requests in one second for the whole bot", async () => {
  s.limits.on = true;
  const all = await Promise.all(
    Array.from({ length: 60 }, (_, i) => s.api("GET", `/guilds/${s.guildId}/roles`)),
  );
  const no = all.filter((r) => r.status === 429);
  expect(no.length).toBeGreaterThan(0);
  expect(no[0]!.body.global).toBe(true);
  expect(no[0]!.headers.get("x-ratelimit-global")).toBe("true");
  expect(no[0]!.headers.get("x-ratelimit-scope")).toBe("global");
});

test("rate limits: a webhook has a limit, too", async () => {
  const hook = (await s.api("POST", `${ch()}/webhooks`, { name: "h" })).body;
  s.limits.on = true;
  const all = await Promise.all(
    Array.from({ length: 7 }, () =>
      s.api("POST", `/webhooks/${hook.id}/${hook.token}`, { content: "x" }),
    ),
  );
  expect(all.map((r) => r.status).sort()).toEqual([204, 204, 204, 204, 204, 429, 429]);
});

test("rate limits: the gateway closes after 120 payloads in a minute", async () => {
  const c = await online();
  s.limits.on = true;
  for (let i = 0; i < 125; i++) {
    c.send(1, null);
  }
  expect(await c.closed).toBe(4008);
});

test("safety settings: moderator 2FA, age limit and the alerts channel", async () => {
  const owner = s.world.guilds.get(s.guildId)!.owner_id;
  const c = await online();
  expect((await s.api("POST", `${g()}/mfa`, { level: 1 })).status).toBe(403);
  expect((await as(owner, "POST", `${g()}/mfa`, { level: 1 })).body).toEqual({ level: 1 });
  expect((await c.wait((p) => p.t === "GUILD_UPDATE" && p.d.mfa_level === 1)).d.id).toBe(s.guildId);
  expect(
    (await as(owner, "PATCH", g(), { nsfw_level: 3, safety_alerts_channel_id: s.channelId })).body,
  ).toMatchObject({
    nsfw_level: 3,
    nsfw: true,
    safety_alerts_channel_id: s.channelId,
    mfa_level: 1,
  });
  s.world.deleteChannel(null, s.channelId);
  expect((await s.api("GET", g())).body.safety_alerts_channel_id).toBeNull();
});

test("server rules: a new member is pending until they agree", async () => {
  const owner = s.world.guilds.get(s.guildId)!.owner_id;
  const c = await online();
  const set = await as(owner, "PATCH", `${g()}/member-verification`, {
    enabled: true,
    form_fields: [{ field_type: "TERMS", label: "Rules", values: ["Be kind"], required: true }],
  });
  expect(set.body.form_fields[0].values).toEqual(["Be kind"]);
  expect((await s.api("GET", g())).body.features).toContain("MEMBER_VERIFICATION_GATE_ENABLED");
  const dave = s.world.createUser("dave").id;
  s.world.join(s.guildId, dave);
  expect((await c.event("GUILD_MEMBER_ADD")).d.pending).toBe(true);
  expect(() => say(dave, "hi")).toThrow("Missing Permissions");
  expect((await as(dave, "PUT", `${g()}/requests/@me`, {})).status).toBe(201);
  expect(
    (await c.wait((p) => p.t === "GUILD_MEMBER_UPDATE" && p.d.user.id === dave)).d.pending,
  ).toBe(false);
  say(dave, "hi");
  // When the rules go away, nobody waits any more.
  const erin = s.world.createUser("erin").id;
  s.world.join(s.guildId, erin);
  await as(owner, "PATCH", `${g()}/member-verification`, { enabled: false });
  expect(s.world.member(s.guildId, erin)!.pending).toBeFalsy();
});

test("a boost gives the role, the message, the count and the level", async () => {
  const bob = s.userId("bob");
  const c = await online();
  s.world.boost(s.guildId, bob, 1);
  expect((await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.type === 8)).d.author.id).toBe(bob);
  const m = (await s.api("GET", `${g()}/members/${bob}`)).body;
  const role = (await s.api("GET", `${g()}/roles`)).body.find(
    (r: any) => r.tags && "premium_subscriber" in r.tags,
  );
  expect(Date.parse(m.premium_since)).toBeGreaterThan(0);
  expect(role.managed).toBe(true);
  expect(m.roles).toContain(role.id);
  s.world.boost(s.guildId, bob, 2);
  expect((await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.type === 9)).d.author.id).toBe(bob);
  expect((await s.api("GET", g())).body).toMatchObject({
    premium_tier: 1,
    premium_subscription_count: 2,
  });
  s.world.boost(s.guildId, bob, 0);
  const after = (await s.api("GET", `${g()}/members/${bob}`)).body;
  expect(after.premium_since).toBeNull();
  expect(after.roles).not.toContain(role.id);
  expect((await s.api("GET", g())).body.premium_tier).toBe(0);
  expect((await s.api("DELETE", `${g()}/roles/${role.id}`)).status).toBe(400);
});

test("no boost message, if the server does not want it", () => {
  s.world.editGuild(null, s.guildId, { system_channel_flags: 2 });
  s.world.boost(s.guildId, s.userId("bob"), 1);
  expect([...s.world.messages.values()].some((m) => m.type === 8)).toBe(false);
});
test("the command sandcord boost", async () => {
  const out: string[] = [];
  const run = (...words: string[]) => command("boost", words, { url: s.url }, (t) => out.push(t));
  const bob = () => s.world.member(s.guildId, s.userId("bob"))!;
  await run("bob");
  expect([bob().boosts, out.pop()]).toEqual([
    1,
    "bob gives 1 boost. The server has 1 boost and level 0",
  ]);
  await run("bob", "7");
  expect([bob().boosts, out.pop()]).toEqual([
    7,
    "bob gives 7 boosts. The server has 7 boosts and level 2",
  ]);
  // Our own window shows who gives how many.
  const view = (await (await fetch(`${s.url}/sandcord/view/${s.userId("bob")}`)).json()) as any;
  expect(view.guilds[0].members.find((m: any) => m.user.username === "bob").boosts).toBe(7);
  await run("bob", "0");
  expect([bob().boosts, out.pop()]).toEqual([
    0,
    "bob gives 0 boosts. The server has 0 boosts and level 0",
  ]);
  await expect(run("bob", "many")).rejects.toThrow("number");
});
