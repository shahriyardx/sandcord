// Newer or rare parts of Discord that a bot can meet.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createPublicKey, verify } from "node:crypto";
import { P } from "../src/permissions.ts";
import { BOT, Client, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
beforeEach(() => { s = setup(); s.world.ensureApp(BOT); });
afterEach(() => s.stop());
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const g = () => `/guilds/${s.guildId}`, owner = () => s.world.guilds.get(s.guildId)!.owner_id, seen = () => ({ id: s.guildId, type: 0 as const, allow: "0", deny: P.VIEW_CHANNEL.toString() });
const online = async () => { const c = await new Client(s.url).login((1 << 22) - 1); await c.event("GUILD_CREATE"); return c; };
const as = async (who: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.url}/sandcord/as/${who}${path}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const audit = (type: number) => [...s.world.audit.values()].filter((a) => a.action_type === type);
/** Takes the bot's own role away from all power, so that hidden channels are really hidden. */
const weak = () => { const r = s.world.rolesOf(s.guildId).find((x) => x.bot_id === BOT)!; s.world.roles.set(r.id, { ...r, permissions: (P.VIEW_CHANNEL | P.SEND_MESSAGES).toString() }); return r; };

test("a bot gets hidden channels without their name, until it can see them", async () => {
  const bot = weak(), secret = s.world.createChannel(s.guildId, "secret", { topic: "gold", overwrites: [seen()] });
  const c = await new Client(s.url).login((1 << 22) - 1), made = (await c.event("GUILD_CREATE")).d.channels.find((x: any) => x.id === secret.id);
  expect(made).toMatchObject({ name: "___hidden___", type: 0, position: secret.position, topic: null, flags: 1 << 17, permission_overwrites: [seen()] });
  expect((await s.api("GET", `${g()}/channels`)).body.some((x: any) => x.id === secret.id)).toBe(false);
  expect((await as("system", "GET", `${g()}/channels`)).body.some((x: any) => x.id === secret.id)).toBe(true);
  await as("system", "PATCH", `/channels/${secret.id}`, { topic: "silver" });
  expect((await c.wait((p) => p.t === "CHANNEL_UPDATE" && p.d.id === secret.id)).d.name).toBe("___hidden___");
  // A role change can open the channel. The bot then gets all of it.
  await as("system", "PATCH", `${g()}/roles/${bot.id}`, { permissions: P.ADMINISTRATOR.toString() });
  expect((await c.wait((p) => p.t === "CHANNEL_UPDATE" && p.d.name === "secret")).d.topic).toBe("silver");
});
test("a category stays visible while the bot sees a channel in it", async () => {
  weak();
  const cat = s.world.createChannel(s.guildId, "Staff", { type: 4, overwrites: [seen()] }), empty = s.world.createChannel(s.guildId, "Empty", { type: 4, overwrites: [seen()] });
  s.world.createChannel(s.guildId, "open", { parent_id: cat.id });
  const c = await new Client(s.url).login((1 << 22) - 1), list = (await c.event("GUILD_CREATE")).d.channels, name = (id: string) => list.find((x: any) => x.id === id).name;
  expect([name(cat.id), name(empty.id)]).toEqual(["Staff", "___hidden___"]);
});

test("prune can need an administrator", async () => {
  expect((await as(owner(), "PATCH", g(), { features: ["PRUNE_REQUIRES_ADMIN"] })).body.features).toContain("PRUNE_REQUIRES_ADMIN");
  expect((await s.api("GET", `${g()}/prune`)).status).toBe(403);
  // Only the owner can turn it off.
  await s.api("PATCH", g(), { features: [] });
  expect((await s.api("GET", g())).body.features).toContain("PRUNE_REQUIRES_ADMIN");
});

test("audit log: moves, voice status, onboarding questions, and entries that merge", async () => {
  const [a, b] = s.world.channelsOf(s.guildId).filter((c) => c.type === 0), voice = s.world.channelsOf(s.guildId).find((c) => c.type === 2)!;
  await s.api("PATCH", `${g()}/channels`, [{ id: a!.id, position: 3 }, { id: b!.id, position: 1 }]);
  expect(audit(16)[0]!.options).toMatchObject({ count: "2" });
  const role = s.world.createRole(s.guildId, "x"); s.world.createRole(s.guildId, "y");
  await s.api("PATCH", `${g()}/roles`, [{ id: role.id, position: 1 }]);
  expect(audit(33).length).toBe(1);
  await s.api("PUT", `/channels/${voice.id}/voice-status`, { status: "Chess" });
  await s.api("PUT", `/channels/${voice.id}/voice-status`, { status: null });
  expect([audit(192)[0]!.options, audit(193).length]).toEqual([{ status: "Chess" }, 1]);
  const ask = (prompts: object[]) => as(owner(), "PUT", `${g()}/onboarding`, { prompts });
  const q = (title: string, id = "0") => ({ id, title, type: 0, options: [{ title: "a", role_ids: [], channel_ids: [] }] });
  const id = (await ask([q("One")])).body.prompts[0].id;
  await ask([q("Two", id)]); await ask([]);
  expect([163, 164, 165].map((t) => audit(t).length)).toEqual([1, 1, 1]);
  const bob = s.userId("bob"), c = await online();
  for (const x of ["1", "2", "3"]) await s.api("DELETE", `/channels/${s.channelId}/messages/${s.world.createMessage(bob, s.channelId, { content: x }).id}`);
  expect(audit(72).map((e) => e.options!.count)).toEqual(["3"]);
  expect(c.got.filter((p) => p.t === "GUILD_AUDIT_LOG_ENTRY_CREATE" && p.d.action_type === 72).length).toBe(1);
});

test("the join message of a bot tells who added it", async () => {
  const app = s.world.createApp("helper");
  await fetch(`${s.url}/sandcord/oauth2/authorize`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_id: app.id, user_id: owner(), scope: "bot", permissions: "8", guild_id: s.guildId }) });
  const m = (await s.api("GET", `/channels/${s.channelId}/messages`)).body.find((x: any) => x.type === 7 && x.author.id === app.id);
  expect(m.actor.id).toBe(owner());
});

test("attachments: 20 MiB, and a spoiler that can change", async () => {
  const form = new FormData();
  form.set("payload_json", JSON.stringify({ attachments: [{ id: 0, filename: "a.txt", is_spoiler: true }] }));
  form.set("files[0]", new File([new Uint8Array(12 * 1024 * 1024)], "a.txt"));
  const path = `${s.url}/api/v10/channels/${s.channelId}/messages`, auth = { authorization: `Bot ${Buffer.from(BOT).toString("base64url")}.a.b` };
  const m: any = await (await fetch(path, { method: "POST", headers: auth, body: form })).json();
  expect(m.attachments[0].flags).toBe(8);
  const edit = (await s.api("PATCH", `/channels/${s.channelId}/messages/${m.id}`, { attachments: [{ id: m.attachments[0].id, is_spoiler: false, description: "text" }] })).body;
  expect(edit.attachments[0]).toMatchObject({ flags: 0, description: "text" });
});

test("role icons and more colors need boosts", async () => {
  const role = (await s.api("POST", `${g()}/roles`, { name: "Gold" })).body, change = (b: object) => s.api("PATCH", `${g()}/roles/${role.id}`, b);
  expect((await change({ unicode_emoji: "🔥" })).body.code).toBe(50101);
  expect((await change({ colors: { primary_color: 1, secondary_color: 2 } })).body.code).toBe(50101);
  s.world.boost(s.guildId, s.userId("bob"), 7);
  expect((await s.api("GET", g())).body.features).toEqual(expect.arrayContaining(["ROLE_ICONS", "BANNER", "ANIMATED_ICON", "ENHANCED_ROLE_COLORS"]));
  expect((await change({ unicode_emoji: "🔥" })).body.unicode_emoji).toBe("🔥");
  expect((await change({ colors: { primary_color: 1, secondary_color: 2 } })).body.colors).toEqual({ primary_color: 1, secondary_color: 2, tertiary_color: null });
  const icon = (await change({ icon: PNG })).body;
  expect(icon.unicode_emoji).toBeNull();
  expect((await fetch(`${s.url}/cdn/role-icons/${role.id}/${icon.icon}.png`)).status).toBe(200);
});

test("server banner and splash, a banner of a person, and a look for one server", async () => {
  expect((await s.api("PATCH", g(), { banner: PNG })).body.code).toBe(50101);
  s.world.boost(s.guildId, s.userId("bob"), 7);
  const guild = (await s.api("PATCH", g(), { banner: PNG, splash: PNG, discovery_splash: PNG })).body;
  for (const [kind, hash] of [["banners", guild.banner], ["splashes", guild.splash], ["discovery-splashes", guild.discovery_splash]]) expect((await fetch(`${s.url}/cdn/${kind}/${s.guildId}/${hash}.png`)).status).toBe(200);
  const me = (await s.api("PATCH", "/users/@me", { banner: PNG })).body;
  expect((await fetch(`${s.url}/cdn/banners/${BOT}/${me.banner}.png`)).status).toBe(200);
  const member = (await s.api("PATCH", `${g()}/members/@me`, { avatar: PNG, banner: PNG, bio: "hi" })).body;
  expect((await fetch(`${s.url}/cdn/guilds/${s.guildId}/users/${BOT}/avatars/${member.avatar}.png`)).status).toBe(200);
  expect((await fetch(`${s.url}/cdn/guilds/${s.guildId}/users/${BOT}/banners/${member.banner}.png`)).status).toBe(200);
  // Nobody can change the look of another person.
  await s.api("PATCH", `${g()}/members/${s.userId("bob")}`, { avatar: PNG });
  expect((await s.api("GET", `${g()}/members/${s.userId("bob")}`)).body.avatar).toBeNull();
});

test("a person can wear the tag of a server", async () => {
  const bob = s.userId("bob"), c = await online();
  s.world.setTag(s.guildId, "ACE");
  s.world.wearTag(bob, s.guildId);
  const u = (await c.wait((p) => p.t === "GUILD_MEMBER_UPDATE" && p.d.user.primary_guild)).d.user;
  expect(u.primary_guild).toMatchObject({ identity_guild_id: s.guildId, identity_enabled: true, tag: "ACE" });
  expect((await fetch(`${s.url}/cdn/guild-tag-badges/${s.guildId}/${u.primary_guild.badge}.png`)).status).toBe(200);
  s.world.setTag(s.guildId, "KING");
  expect((await s.api("GET", `/users/${bob}`)).body.primary_guild.tag).toBe("KING");
  s.world.leave(s.guildId, bob);
  expect((await s.api("GET", `/users/${bob}`)).body.primary_guild).toBeNull();
});

test("channels: region, video quality and the spoiler flag", async () => {
  const voice = s.world.channelsOf(s.guildId).find((c) => c.type === 2)!;
  expect((await s.api("PATCH", `/channels/${voice.id}`, { rtc_region: "rotterdam", video_quality_mode: 2 })).body).toMatchObject({ rtc_region: "rotterdam", video_quality_mode: 2 });
  expect((await s.api("PATCH", `/channels/${s.channelId}`, { flags: 1 << 21 })).body.flags).toBe(1 << 21);
  expect((await s.api("PATCH", `/channels/${s.channelId}`, { nsfw: true, flags: 1 << 21 })).status).toBe(400);
});

test("moderators get a message when somebody pauses the invites", async () => {
  await as(owner(), "PATCH", g(), { safety_alerts_channel_id: s.channelId });
  const until = new Date(Date.now() + 3600_000).toISOString(), put = (v: string | null) => as(owner(), "PUT", `${g()}/incident-actions`, { invites_disabled_until: v });
  await put(until); await put(null);
  const list = [...s.world.messages.values()].filter((m) => m.type === 36 || m.type === 37);
  expect(list.map((m) => [m.type, m.content, m.author_id])).toEqual([[36, until, owner()], [37, "", owner()]]);
});

test("webhook events: a signed ping, then the events that the app chose", async () => {
  const got: any[] = [], key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from((await s.api("GET", "/applications/@me")).body.verify_key, "hex")]), format: "der", type: "spki" });
  const site = Bun.serve({ port: 0, async fetch(r) {
    const text = await r.text(), ok = verify(null, Buffer.from(r.headers.get("x-signature-timestamp")! + text), key, Buffer.from(r.headers.get("x-signature-ed25519")!, "hex"));
    if (ok) got.push(JSON.parse(text));
    return new Response(null, { status: ok ? 204 : 401 });
  } });
  const until = async (n: number) => { for (let i = 0; i < 40 && got.length < n; i++) await Bun.sleep(25); return got; };
  const app = (await s.api("PATCH", "/applications/@me", { event_webhooks_url: `http://localhost:${site.port}/`, event_webhooks_status: 2, event_webhooks_types: ["APPLICATION_AUTHORIZED"] })).body;
  expect(app).toMatchObject({ event_webhooks_status: 2, event_webhooks_types: ["APPLICATION_AUTHORIZED"] });
  expect((await until(1))[0]).toEqual({ version: 1, application_id: BOT, type: 0 });
  await fetch(`${s.url}/sandcord/oauth2/authorize`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_id: BOT, user_id: owner(), scope: "bot", permissions: "0", guild_id: s.guildId }) });
  expect((await until(2))[1]).toMatchObject({ type: 1, event: { type: "APPLICATION_AUTHORIZED", timestamp: expect.any(String), data: { integration_type: 0, scopes: ["bot"], user: { id: owner() }, guild: { id: s.guildId } } } });
  expect((await s.api("PATCH", "/applications/@me", { event_webhooks_url: "http://localhost:1/" })).status).toBe(400);
  site.stop(true);
});
