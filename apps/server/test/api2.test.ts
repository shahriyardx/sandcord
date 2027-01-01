// The rest of the base API: channels, roles, server settings, pins, files, direct messages, voice, presence, audit log.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { P } from "../src/permissions.ts";
import { BOT, Client, setup, TOKEN } from "./helpers.ts";

const ALL_INTENTS = (1 << 22) - 1;
let s: ReturnType<typeof setup>;
beforeEach(() => {
  s = setup();
  s.world.ensureApp(BOT);
});
afterEach(() => s.stop());
const online = async () => {
  const c = await new Client(s.url).login(ALL_INTENTS);
  await c.event("GUILD_CREATE");
  return c;
};
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const g = () => `/guilds/${s.guildId}`;
const ch = () => `/channels/${s.channelId}`;

test("channels: create, change, move and delete", async () => {
  const c = await online();
  const cat = (await s.api("POST", `${g()}/channels`, { name: "Info", type: 4 })).body;
  const made = await s.api("POST", `${g()}/channels`, {
    name: "My Rules",
    type: 0,
    topic: "read me",
    parent_id: cat.id,
  });
  expect(made.status).toBe(201);
  expect(made.body).toMatchObject({ name: "my-rules", topic: "read me", parent_id: cat.id });
  expect(
    (
      await s.api("PATCH", `/channels/${made.body.id}`, {
        name: "news",
        nsfw: true,
        rate_limit_per_user: 5,
      })
    ).body,
  ).toMatchObject({ name: "news", nsfw: true, rate_limit_per_user: 5 });
  expect((await c.event("CHANNEL_UPDATE")).d.name).toBe("news");
  expect(
    (await s.api("PATCH", `${g()}/channels`, [{ id: made.body.id, position: 0 }])).status,
  ).toBe(204);
  await s.api("DELETE", `/channels/${cat.id}`);
  expect((await c.event("CHANNEL_DELETE")).d.id).toBe(cat.id);
  expect((await s.api("GET", `/channels/${made.body.id}`)).body.parent_id).toBeNull();
  expect((await s.api("POST", `${g()}/channels`, { name: "" })).status).toBe(400);
  expect((await s.api("POST", `${g()}/channels`, { name: "x", type: 99 })).status).toBe(400);
});

test("channel permissions: set, use and remove", async () => {
  const path = `${ch()}/permissions/${s.guildId}`;
  expect(
    (await s.api("PUT", path, { type: 0, allow: "0", deny: P.SEND_MESSAGES.toString() })).status,
  ).toBe(204);
  expect(() => s.world.createMessage(s.userId("bob"), s.channelId, { content: "hi" })).toThrow(
    "Missing Permissions",
  );
  expect((await s.api("DELETE", path)).status).toBe(204);
  s.world.createMessage(s.userId("bob"), s.channelId, { content: "hi" });
  const role = s.world.rolesOf(s.guildId).find((r) => r.name === "Moderator")!;
  expect((await s.api("GET", `${g()}/permissions/role/${role.id}`)).status).toBe(200);
  expect((await s.api("GET", `${ch()}/permissions/member/${s.userId("bob")}`)).status).toBe(200);
});

test("roles: create, change, move and delete", async () => {
  const c = await online();
  // A new role starts at position 1, below the bot's own role.
  const role = (await s.api("POST", `${g()}/roles`, { name: "VIP", color: 0xff0000, hoist: true }))
    .body;
  expect(role).toMatchObject({ name: "VIP", color: 0xff0000, hoist: true });
  expect((await s.api("PATCH", `${g()}/roles/${role.id}`, { name: "VIP2" })).body.name).toBe(
    "VIP2",
  );
  await s.api("PUT", `${g()}/members/${s.userId("bob")}/roles/${role.id}`);
  expect((await s.api("GET", `${g()}/roles/member-counts`)).body[role.id]).toBe(1);
  expect((await s.api("PATCH", `${g()}/roles`, [{ id: role.id, position: 1 }])).status).toBe(200);
  expect((await s.api("DELETE", `${g()}/roles/${role.id}`)).status).toBe(204);
  expect((await c.event("GUILD_ROLE_DELETE")).d.role_id).toBe(role.id);
  expect(s.world.member(s.guildId, s.userId("bob"))!.roles).toEqual([]);
  const mod = s.world.rolesOf(s.guildId).find((r) => r.name === "Moderator")!;
  expect((await s.api("PATCH", `${g()}/roles/${mod.id}`, { name: "x" })).body.code).toBe(50013);
  expect((await s.api("DELETE", `${g()}/roles/${s.guildId}`)).status).toBe(400);
});

test("a bot cannot give a role permission that it does not have", async () => {
  expect(
    (await s.api("POST", `${g()}/roles`, { name: "root", permissions: P.ADMINISTRATOR.toString() }))
      .body.code,
  ).toBe(50013);
});

test("server settings change and send an event", async () => {
  const c = await online();
  const icon = `data:image/png;base64,${PNG.toString("base64")}`;
  const r = await s.api("PATCH", g(), { name: "New name", icon, verification_level: 2 });
  expect(r.body).toMatchObject({ name: "New name", verification_level: 2 });
  expect((await c.event("GUILD_UPDATE")).d.name).toBe("New name");
  const img = await fetch(`${s.url}/cdn/icons/${s.guildId}/${r.body.icon}.png`);
  expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true);
});

test("pins on both addresses", async () => {
  const c = await online();
  const m = s.world.createMessage(s.userId("bob"), s.channelId, { content: "pin me" });
  expect((await s.api("PUT", `${ch()}/messages/pins/${m.id}`)).status).toBe(204);
  await c.event("CHANNEL_PINS_UPDATE");
  await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.type === 6);
  expect((await s.api("GET", `${ch()}/messages/pins`)).body.items[0].message).toMatchObject({
    id: m.id,
    pinned: true,
  });
  expect((await s.api("GET", `${ch()}/pins`)).body.length).toBe(1);
  expect((await s.api("DELETE", `${ch()}/pins/${m.id}`)).status).toBe(204);
  expect((await s.api("GET", `${ch()}/pins`)).body).toEqual([]);
});

test("bulk delete", async () => {
  const c = await online();
  const ids = [1, 2, 3].map(
    (n) => s.world.createMessage(s.userId("bob"), s.channelId, { content: `${n}` }).id,
  );
  expect((await s.api("POST", `${ch()}/messages/bulk-delete`, { messages: [ids[0]] })).status).toBe(
    400,
  );
  expect((await s.api("POST", `${ch()}/messages/bulk-delete`, { messages: ids })).status).toBe(204);
  expect((await c.event("MESSAGE_DELETE_BULK")).d.ids).toEqual(ids);
  const old = (BigInt(Date.now() - 15 * 86400_000 - 1420070400000) << 22n).toString();
  expect(
    (await s.api("POST", `${ch()}/messages/bulk-delete`, { messages: [old, ids[0]] })).body.code,
  ).toBe(50034);
});

test("reactions: list and clear", async () => {
  const c = await online();
  const bob = s.userId("bob");
  const m = s.world.createMessage(bob, s.channelId, { content: "x" });
  const base = `${ch()}/messages/${m.id}/reactions`;
  for (const e of ["👍", "🎉"]) {
    s.world.react(bob, s.channelId, m.id, e, true);
  }
  expect(
    (await s.api("GET", `${base}/${encodeURIComponent("👍")}`)).body.map((u: any) => u.id),
  ).toEqual([bob]);
  expect((await s.api("DELETE", `${base}/${encodeURIComponent("👍")}`)).status).toBe(204);
  await c.event("MESSAGE_REACTION_REMOVE_EMOJI");
  expect((await s.api("DELETE", base)).status).toBe(204);
  await c.event("MESSAGE_REACTION_REMOVE_ALL");
});

const upload = async (
  path: string,
  payload: object,
  files: [string, Blob, string][],
  method = "POST",
) => {
  const form = new FormData();
  form.set("payload_json", JSON.stringify(payload));
  for (const [k, b, n] of files) {
    form.set(k, b, n);
  }
  const r = await fetch(`${s.url}/api/v10${path}`, {
    method,
    body: form,
    headers: { authorization: `Bot ${TOKEN}` },
  });
  return { status: r.status, body: (await r.json()) as any };
};

test("a file is stored, and an embed can show it", async () => {
  const r = await upload(
    `${ch()}/messages`,
    {
      embeds: [{ image: { url: "attachment://card.png" } }],
      attachments: [{ id: 0, description: "a card" }],
    },
    [["files[0]", new Blob([PNG], { type: "image/png" }), "card.png"]],
  );
  const a = r.body.attachments[0];
  expect(a).toMatchObject({
    filename: "card.png",
    size: PNG.length,
    width: 1,
    height: 1,
    content_type: "image/png",
    description: "a card",
  });
  expect(r.body.embeds[0].image.url).toBe(a.url);
  const file = await fetch(a.url);
  expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
  expect(file.headers.get("content-security-policy")).toContain("sandbox");
  // An edit that keeps no files removes the file.
  expect(
    (
      await upload(
        `${ch()}/messages/${r.body.id}`,
        { content: "no file", embeds: [], attachments: [] },
        [],
        "PATCH",
      )
    ).body.attachments,
  ).toEqual([]);
});

test("a file with HTML is a download, and a large file is refused", async () => {
  const r = await upload(`${ch()}/messages`, {}, [
    ["files[0]", new Blob(["<script>1</script>"], { type: "text/html" }), "../a b.html"],
  ]);
  expect(r.body.attachments[0].filename).toBe("a_b.html");
  expect((await fetch(r.body.attachments[0].url)).headers.get("content-disposition")).toContain(
    "attachment",
  );
  expect(
    await upload(`${ch()}/messages`, {}, [
      ["files[0]", new Blob([new Uint8Array(20 * 1024 * 1024 + 1)]), "big.bin"],
    ]),
  ).toMatchObject({ status: 413, body: { code: 40005 } });
});

test("embed limits", async () => {
  const send = async (e: object) =>
    (await s.api("POST", `${ch()}/messages`, { embeds: [e] })).status;
  expect(await send({ title: "x".repeat(257) })).toBe(400);
  expect(await send({ description: "x".repeat(4097) })).toBe(400);
  expect(
    await send({ fields: Array.from({ length: 26 }, () => ({ name: "a", value: "b" })) }),
  ).toBe(400);
  expect(await send({ fields: [{ name: "", value: "b" }] })).toBe(200); // Real Discord takes it.
  expect(
    await send({
      title: "ok",
      fields: [{ name: "a", value: "b", inline: true }],
      timestamp: new Date().toISOString(),
      color: 255,
      footer: { text: "f" },
    }),
  ).toBe(200);
});

test("direct messages, both ways", async () => {
  const c = await online();
  const bob = s.userId("bob");
  const dm = (await s.api("POST", "/users/@me/channels", { recipient_id: bob })).body;
  expect(dm).toMatchObject({ type: 1, recipients: [{ id: bob }] });
  expect((await s.api("POST", "/users/@me/channels", { recipient_id: bob })).body.id).toBe(dm.id);
  expect(
    (await s.api("POST", `/channels/${dm.id}/messages`, { content: "hello bob" })).status,
  ).toBe(200);
  s.world.createMessage(bob, dm.id, { content: "hello bot" });
  const e = await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.content === "hello bot");
  expect(e.d.guild_id).toBeUndefined();
  expect(() => s.world.createMessage(s.userId("alice"), dm.id, { content: "spy" })).toThrow(
    "Missing Access",
  );
});

test("a user with closed direct messages gives error 50007", async () => {
  const bob = s.userId("bob");
  const dm = (await s.api("POST", "/users/@me/channels", { recipient_id: bob })).body;
  s.world.editUser(bob, { dms_open: false });
  expect((await s.api("POST", `/channels/${dm.id}/messages`, { content: "hi" })).body.code).toBe(
    50007,
  );
});

test("voice: join, move, mute, limit and leave", async () => {
  const c = await online();
  const bob = s.userId("bob");
  const a = s.world.createChannel(s.guildId, "Lounge", { type: 2 });
  const b = s.world.createChannel(s.guildId, "Small", { type: 2, user_limit: 1 });
  s.world.setVoice(bob, s.guildId, { channel_id: a.id });
  expect((await c.event("VOICE_STATE_UPDATE")).d).toMatchObject({
    user_id: bob,
    channel_id: a.id,
    member: { user: { id: bob } },
  });
  expect((await s.api("GET", `${g()}/voice-states/${bob}`)).body.channel_id).toBe(a.id);
  expect(
    (await s.api("PATCH", `${g()}/members/${bob}`, { channel_id: b.id, mute: true })).status,
  ).toBe(200);
  expect(s.world.voice.get(`${s.guildId}:${bob}`)).toMatchObject({ channel_id: b.id, mute: true });
  expect(() => s.world.setVoice(s.userId("charlie"), s.guildId, { channel_id: b.id })).toThrow();
  expect((await s.api("PATCH", `${g()}/members/${bob}`, { channel_id: null })).status).toBe(200);
  await c.wait((p) => p.t === "VOICE_STATE_UPDATE" && p.d.channel_id === null);
  expect((await s.api("GET", `${g()}/voice-states/${bob}`)).body.code).toBe(10065);
  expect((await s.api("PATCH", `${g()}/members/${bob}`, { mute: false })).body.code).toBe(40032);
});

test("a member who leaves the server also leaves voice", () => {
  const bob = s.userId("bob");
  const a = s.world.createChannel(s.guildId, "Lounge", { type: 2 });
  s.world.setVoice(bob, s.guildId, { channel_id: a.id });
  s.world.leave(s.guildId, bob);
  expect(s.world.voice.size).toBe(0);
});

test("a bot joins voice through the gateway", async () => {
  const c = await online();
  const a = s.world.createChannel(s.guildId, "Lounge", { type: 2 });
  c.send(4, { guild_id: s.guildId, channel_id: a.id, self_mute: false, self_deaf: true });
  expect((await c.event("VOICE_STATE_UPDATE")).d).toMatchObject({ user_id: BOT, self_deaf: true });
  expect((await c.event("VOICE_SERVER_UPDATE")).d.guild_id).toBe(s.guildId);
});

test("presence: users and bots", async () => {
  const c = await online();
  const bob = s.userId("bob");
  s.world.setPresence(bob, { status: "idle", activities: [{ name: "Chess", type: 0 }] });
  expect((await c.wait((p) => p.t === "PRESENCE_UPDATE" && p.d.user.id === bob)).d).toMatchObject({
    status: "idle",
    activities: [{ name: "Chess" }],
  });
  c.send(3, { since: null, afk: false, status: "dnd", activities: [{ name: "you", type: 3 }] });
  await c.wait((p) => p.t === "PRESENCE_UPDATE" && p.d.user.id === BOT && p.d.status === "dnd");
  c.ws.close();
  await c.closed;
  await Bun.sleep(20);
  expect(s.world.presence(BOT).status).toBe("offline");
});

test("the audit log has who, what and why", async () => {
  const c = await online();
  const bob = s.userId("bob");
  await s.api("DELETE", `${g()}/members/${bob}`, undefined, { "x-audit-log-reason": "spam" });
  expect((await c.event("GUILD_AUDIT_LOG_ENTRY_CREATE")).d).toMatchObject({
    action_type: 20,
    user_id: BOT,
    target_id: bob,
    reason: "spam",
    guild_id: s.guildId,
  });
  await s.api("PATCH", g(), { name: "Renamed" });
  const log = (await s.api("GET", `${g()}/audit-logs?limit=1`)).body;
  expect(log.audit_log_entries).toMatchObject([
    { action_type: 1, changes: [{ key: "name", old_value: "Test Server", new_value: "Renamed" }] },
  ]);
  expect(
    (await s.api("GET", `${g()}/audit-logs?action_type=20`)).body.audit_log_entries.length,
  ).toBe(1);
});

test("the bot changes its own name, picture and nickname", async () => {
  const c = await online();
  const me = (
    await s.api("PATCH", "/users/@me", {
      username: "Helper",
      avatar: `data:image/png;base64,${PNG.toString("base64")}`,
    })
  ).body;
  expect(me.username).toBe("Helper");
  expect((await fetch(`${s.url}/cdn/avatars/${BOT}/${me.avatar}.png?size=64`)).status).toBe(200);
  await c.event("USER_UPDATE");
  expect((await s.api("PATCH", `${g()}/members/@me`, { nick: "H" })).body.nick).toBe("H");
  expect(
    (await s.api("PATCH", "/applications/@me", { description: "I help" })).body.description,
  ).toBe("I help");
  expect((await s.api("PATCH", "/users/@me", { avatar: "not an image" })).status).toBe(400);
});

test("bulk ban and prune", async () => {
  const bob = s.userId("bob");
  const alice = s.userId("alice");
  expect((await s.api("POST", `${g()}/bulk-ban`, { user_ids: [bob, alice] })).body).toEqual({
    banned_users: [bob],
    failed_users: [alice],
  });
  expect((await s.api("GET", `${g()}/prune?days=7`)).body.pruned).toBe(0);
  const id = s.userId("charlie");
  const m = s.world.member(s.guildId, id)!;
  s.world.members.set(`${s.guildId}:${id}`, {
    ...m,
    joined_at: new Date(Date.now() - 9 * 86400_000).toISOString(),
  });
  expect((await s.api("POST", `${g()}/prune`, { days: 7 })).body.pruned).toBe(1);
});

test("a ban can delete recent messages", async () => {
  const bob = s.userId("bob");
  s.world.createMessage(bob, s.channelId, { content: "spam" });
  await s.api("PUT", `${g()}/bans/${bob}`, { delete_message_seconds: 3600 });
  expect((await s.api("GET", `${ch()}/messages`)).body.some((m: any) => m.author.id === bob)).toBe(
    false,
  );
});

test("slow mode stops a normal user, not a moderator", () => {
  const c = s.world.channels.get(s.channelId)!;
  const bob = s.userId("bob");
  s.world.channels.set(c.id, { ...c, rate_limit_per_user: 60 });
  s.world.createMessage(bob, c.id, { content: "1" });
  expect(() => s.world.createMessage(bob, c.id, { content: "2" })).toThrow("slowmode");
  s.world.createMessage(BOT, c.id, { content: "1" });
  s.world.createMessage(BOT, c.id, { content: "2" });
});

test("a new member makes a system message, if the server wants it", () => {
  const texts = () => [...s.world.messages.values()].filter((m) => m.type === 7).length;
  const before = texts();
  s.world.join(s.guildId, s.world.createUser("dave").id);
  expect(texts()).toBe(before + 1);
  s.world.editGuild(null, s.guildId, { system_channel_flags: 1 });
  s.world.join(s.guildId, s.world.createUser("erin").id);
  expect(texts()).toBe(before + 1);
});

test("real 429 errors, only when the switch is on", async () => {
  for (let i = 0; i < 8; i++) {
    expect((await s.api("GET", "/users/@me")).status).toBe(200);
  }
  s.limits.on = true;
  let last = await s.api("GET", `${ch()}/messages`);
  for (let i = 0; i < 5; i++) {
    last = await s.api("GET", `${ch()}/messages`);
  }
  expect(last.status).toBe(429);
  expect(last.body).toMatchObject({ global: false, message: "You are being rate limited." });
  expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(last.headers.get("x-ratelimit-remaining")).toBe("0");
});

test("a person can use every route through the control API, with their own rights", async () => {
  const as = async (who: string, method: string, path: string, body?: unknown) => {
    const r = await fetch(`${s.url}/sandcord/as/${who}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: r.status === 204 ? null : ((await r.json()) as any) };
  };
  const bob = s.userId("bob");
  const alice = s.userId("alice");
  const you = s.userId("you");
  expect((await as(bob, "POST", `${ch()}/messages`, { content: "I am bob" })).body.author.id).toBe(
    bob,
  );
  expect((await as(bob, "DELETE", `${g()}/members/${alice}`)).body.code).toBe(50013);
  expect((await as(alice, "DELETE", `${g()}/members/${bob}`)).status).toBe(204);
  expect((await as(you, "POST", `${g()}/channels`, { name: "by-owner" })).status).toBe(201);
  expect((await as("system", "PATCH", g(), { name: "By admin" })).body.name).toBe("By admin");
  expect((await as("123456789012345678", "GET", "/users/@me")).status).toBe(404);
});

test("the view shows only what the person can see", async () => {
  const bob = s.userId("bob");
  const secret = s.world.createChannel(s.guildId, "secret", {
    overwrites: [{ id: s.guildId, type: 0, allow: "0", deny: P.VIEW_CHANNEL.toString() }],
  });
  const view = async (id: string) =>
    ((await (await fetch(`${s.url}/sandcord/view/${id}`)).json()) as any).guilds[0].channels.map(
      (c: any) => c.id,
    );
  expect(await view(bob)).not.toContain(secret.id);
  expect(await view(s.userId("you"))).toContain(secret.id);
});

test("the flags of an app say which privileged intents are on", async () => {
  // Presence, members and message content, each as "limited": the app is in fewer than 100 servers.
  const flags = async () => (await s.api("GET", "/applications/@me")).body.flags;
  expect(await flags()).toBe((1 << 13) | (1 << 15) | (1 << 19));
  const off = await s.api("PATCH", "/applications/@me", { flags: 1 << 19 });
  expect(off.body).toMatchObject({ flags: 1 << 19, flags_new: String(1 << 19) });
  expect(s.world.apps.get(BOT)!.privileged_intents).toBe(1 << 15);
  await s.api("PATCH", "/applications/@me", { flags: (1 << 13) | (1 << 15) | (1 << 19) });
  expect(await flags()).toBe((1 << 13) | (1 << 15) | (1 << 19));
});

test("what a bot may allow or deny in a channel comes from the server, its category, or its own right there", async () => {
  const S = 1n << 11n;
  const G = s.guildId;
  const role = s.world.rolesOf(G).find((r) => r.bot_id === BOT)!;
  const put = (id: string, body: object, c = s.channelId) =>
    s.api("PUT", `/channels/${c}/permissions/${id}`, body);
  s.world.roles.set(role.id, {
    ...role,
    permissions: (P.VIEW_CHANNEL | P.MANAGE_ROLES | P.MANAGE_CHANNELS | S).toString(),
  });
  // The bot locks a channel. It can then not write there itself, but it can open the channel again.
  expect((await put(G, { type: 0, deny: S.toString() })).status).toBe(204);
  expect((await s.api("POST", `/channels/${s.channelId}/messages`, { content: "x" })).status).toBe(
    403,
  );
  expect((await put(G, { type: 0, allow: "0", deny: "0" })).status).toBe(204);
  // A right that it has nowhere stays closed, until the channel gives it "Manage Permissions".
  expect((await put(G, { type: 0, deny: P.KICK_MEMBERS.toString() })).status).toBe(403);
  s.world.setOverwrite(null, s.channelId, role.id, {
    type: 0,
    allow: P.MANAGE_ROLES.toString(),
    deny: "0",
  });
  expect((await put(G, { type: 0, deny: P.KICK_MEMBERS.toString() })).status).toBe(204);
});

test("the people of a reaction come in the order of their ids, so each page has new people", async () => {
  const m = (await s.api("POST", `/channels/${s.channelId}/messages`, { content: "vote" })).body;
  const ids = ["charlie", "alice", "bob"].map((n) => s.userId(n));
  for (const id of ids) {
    s.world.react(id, s.channelId, m.id, "👍", true);
  }
  const page = async (after: string) =>
    (
      await s.api(
        "GET",
        `/channels/${s.channelId}/messages/${m.id}/reactions/%F0%9F%91%8D?limit=2&after=${after}`,
      )
    ).body.map((u: any) => u.id);
  const one = await page("0");
  const two = await page(one[1]);
  expect([...one, ...two]).toEqual([...ids].sort());
});

test("a time with no time zone is UTC, also when this computer has another one", async () => {
  // hikari sends such times for datetime.utcnow().
  const zone = process.env.TZ;
  const bare = new Date(Date.now() + 600_000).toISOString().slice(0, 19);
  const charlie = s.userId("charlie");
  process.env.TZ = "Asia/Dhaka";
  try {
    expect(new Date("2026-01-01T00:00:00").getTimezoneOffset()).toBe(-360);
    const until = (
      await s.api("PATCH", `/guilds/${s.guildId}/members/${charlie}`, {
        communication_disabled_until: bare,
      })
    ).body.communication_disabled_until;
    expect(Date.parse(until)).toBe(Date.parse(`${bare}Z`));
    const sent = await s.api("POST", `/channels/${s.channelId}/messages`, {
      embeds: [{ title: "x", timestamp: bare }],
    });
    expect(Date.parse(sent.body.embeds[0].timestamp)).toBe(Date.parse(`${bare}Z`));
    const event = await s.api("POST", `/guilds/${s.guildId}/scheduled-events`, {
      name: "x",
      privacy_level: 2,
      entity_type: 3,
      entity_metadata: { location: "x" },
      scheduled_start_time: bare,
      scheduled_end_time: new Date(Date.now() + 7200_000).toISOString(),
    });
    expect(Date.parse(event.body.scheduled_start_time)).toBe(Date.parse(`${bare}Z`));
  } finally {
    if (zone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = zone;
    }
  }
});
