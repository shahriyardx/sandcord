// Gaps that a bot found that uses every call of hikari (e2e/py/hikari_every.py), and a reading of Discord's change log.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { BOT, Client, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let g: string;
let ch: string;
let bob: string;
let you: string;
beforeEach(() => {
  s = setup();
  g = s.guildId;
  ch = s.channelId;
  s.world.ensureApp(BOT);
  bob = s.userId("bob");
  you = s.world.guilds.get(g)!.owner_id;
});
afterEach(() => s.stop());
const ok = async (method: string, path: string, body?: unknown) => {
  const r = await s.api(method, path, body);
  expect([path, r.status, r.status < 300 ? "" : r.body]).toEqual([path, r.status, ""]);
  return r.body;
};
const control = async (path: string, body: object) => {
  const r = await fetch(`${s.url}/sandcord/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  expect([path, r.status]).toEqual([path, 200]);
  return r.json().catch(() => null) as Promise<any>;
};
const bot = async () => {
  const c = await new Client(s.url).login(53608447);
  await c.event("GUILD_CREATE");
  return c;
};
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const audit = async (type: number) =>
  (await ok("GET", `/guilds/${g}/audit-logs?action_type=${type}`)).audit_log_entries[0];

test("a bot that joins a server later can see that it is new: the field 'unavailable' is not there", async () => {
  const c = await bot();
  expect((await c.event("GUILD_CREATE")).d.unavailable).toBe(false); // It was in this server before.
  const second = s.world.createGuild("Second", you);
  s.world.join(second.id, BOT);
  const joined = (await c.wait((p) => p.t === "GUILD_CREATE" && p.d.id === second.id)).d;
  expect("unavailable" in joined).toBe(false);
});
test("bots get no CHANNEL_CREATE for a private chat", async () => {
  const c = await bot();
  const dm = await ok("POST", "/users/@me/channels", { recipient_id: bob });
  await control("message", { user_id: bob, channel_id: dm.id, content: "hi" });
  await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.content === "hi");
  expect(c.got.filter((p) => p.t === "CHANNEL_CREATE")).toEqual([]);
});
test("the audit log has the fields of the documentation", async () => {
  const voice = s.world.channelsOf(g).find((x) => x.type === 2)!.id;
  const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  s.world.setMemberRole(null, g, BOT, s.world.createRole(g, "Boss", { permissions: "8" }).id, true);
  await ok("PUT", `/channels/${voice}/voice-status`, { status: "playing" });
  expect((await audit(192)).options).toEqual({ status: "playing", channel_id: voice });
  await ok("PUT", `/channels/${voice}/voice-status`, { status: null });
  expect((await audit(193)).options).toEqual({ channel_id: voice });
  const hook = await ok("POST", `/channels/${ch}/webhooks`, { name: "h" });
  await ok("PATCH", `/webhooks/${hook.id}`, { avatar: PNG });
  expect((await audit(51)).changes.map((x: any) => x.key)).toEqual(["avatar_hash"]);
  const e = await ok("POST", `/guilds/${g}/scheduled-events`, {
    name: "x",
    privacy_level: 2,
    entity_type: 3,
    entity_metadata: { location: "x" },
    scheduled_start_time: at(1),
    scheduled_end_time: at(2),
  });
  await ok("PATCH", `/guilds/${g}/scheduled-events/${e.id}`, { scheduled_start_time: at(1.5) });
  expect((await audit(101)).changes.map((x: any) => x.key)).toEqual(["scheduled_start_time"]);
  s.world.createApp("other bot"); // It joins the first server by itself.
  expect((await audit(80)).changes).toContainEqual({ key: "name", new_value: "other bot" });
});
test("sticker packs need no token", async () => {
  expect((await fetch(`${s.url}/api/v10/sticker-packs`)).status).toBe(200);
});
test("an app can change its cover picture and its ways to be installed", async () => {
  const a = await ok("PATCH", "/applications/@me", {
    cover_image: PNG,
    integration_types_config: {
      "0": { oauth2_install_params: { scopes: ["bot"], permissions: "8" } },
      "1": {},
    },
  });
  expect(a.cover_image).toMatch(/^[0-9a-f]{32}$/);
  expect((await fetch(`${s.url}/cdn/app-icons/${BOT}/${a.cover_image}.png`)).status).toBe(200);
  expect(a.integration_types_config).toEqual({
    "0": { oauth2_install_params: { scopes: ["bot"], permissions: "8" } },
    "1": {},
  });
  expect(
    (await s.api("PATCH", "/applications/@me", { integration_types_config: { "7": {} } })).status,
  ).toBe(400);
});
test("who reacted: super reactions are another list", async () => {
  const m = await ok("POST", `/channels/${ch}/messages`, { content: "x" });
  await ok("PUT", `/channels/${ch}/messages/${m.id}/reactions/${encodeURIComponent("👍")}/@me`);
  const of = (type: number) =>
    ok(
      "GET",
      `/channels/${ch}/messages/${m.id}/reactions/${encodeURIComponent("👍")}?type=${type}`,
    );
  expect([(await of(0)).length, (await of(1)).length]).toEqual([1, 0]);
});
test("a voice message can be the answer to a command", async () => {
  const [c, command] = [
    await bot(),
    await ok("POST", `/applications/${BOT}/commands`, { name: "sound", description: "x" }),
  ];
  void control("interaction", {
    type: 2,
    user_id: bob,
    channel_id: ch,
    app_id: BOT,
    command_id: command.id,
  });
  const i = (await c.event("INTERACTION_CREATE")).d;
  const form = new FormData();
  form.set(
    "payload_json",
    JSON.stringify({
      type: 4,
      data: {
        flags: 8192,
        attachments: [{ id: 0, filename: "voice.ogg", duration_secs: 1, waveform: "AAAA" }],
      },
    }),
  );
  form.set("files[0]", new File(["OggS"], "voice.ogg", { type: "audio/ogg" }));
  const r: any = await (
    await fetch(`${s.url}/api/v10/interactions/${i.id}/${i.token}/callback?with_response=true`, {
      method: "POST",
      body: form,
    })
  ).json();
  expect(r.resource.message.flags & 8192).toBe(8192);
});
test("a template names the picture of its server, as in the example of the documentation", async () => {
  s.world.setMemberRole(null, g, BOT, s.world.createRole(g, "Boss", { permissions: "8" }).id, true);
  expect(
    (await ok("POST", `/guilds/${g}/templates`, { name: "t" })).serialized_source_guild.icon_hash,
  ).toBe(s.world.guilds.get(g)!.icon ?? null);
});
test("an overflow menu can be next to buttons, but not next to a select menu", async () => {
  const menu = {
    type: 25,
    groups: [
      { label: "More", components: [{ type: 26, custom_id: "kick", label: "Kick", style: 1 }] },
    ],
  };
  const send = (parts: object[]) =>
    s.api("POST", `/channels/${ch}/messages`, {
      flags: 1 << 15,
      components: [{ type: 1, components: parts }],
    });
  const m = await send([{ type: 2, custom_id: "a", label: "A", style: 1 }, menu]);
  expect(m.body.components[0].components[1].groups[0].components[0].custom_id).toBe("kick");
  expect((await send([{ type: 5, custom_id: "u" }, menu])).status).toBe(400);
  const nine = Array.from({ length: 5 }, (_, i) => ({
    type: 26,
    custom_id: `x${i}`,
    label: "x",
    style: 1,
  }));
  expect(
    (
      await send([
        {
          type: 25,
          groups: [
            { components: nine },
            { components: nine.map((x) => ({ ...x, custom_id: `y${x.custom_id}` })) },
          ],
        },
      ])
    ).status,
  ).toBe(400);
});
test("an invite can name its people in the request", async () => {
  const i = await ok("POST", `/channels/${ch}/invites`, { target_user_ids: [bob] });
  expect((await fetch(`${s.url}/sandcord/as/${s.userId("alice")}/invites/${i.code}`)).status).toBe(
    404,
  );
  expect((await fetch(`${s.url}/sandcord/as/${bob}/invites/${i.code}`)).status).toBe(200);
});
test("the permissions of a member in a hidden channel are 0, or the real ones with implicit=false", async () => {
  const hidden = s.world.createChannel(g, "hidden", {
    overwrites: [
      { id: g, type: 0, deny: "1024", allow: "0" },
      { id: BOT, type: 1, allow: "1024", deny: "0" },
    ],
  }).id;
  const of = async (q: string) =>
    BigInt((await ok("GET", `/channels/${hidden}/permissions/member/${bob}${q}`)).permissions);
  expect(await of("")).toBe(0n);
  expect((await of("?implicit=false")) & 2048n).toBe(2048n);
});
test("the list of my servers has their features", async () => {
  s.world.editGuild(null, g, {
    features: ["COMMUNITY"],
    rules_channel_id: ch,
    public_updates_channel_id: ch,
    verification_level: 1,
    explicit_content_filter: 2,
  });
  expect((await ok("GET", "/users/@me/guilds"))[0].features).toContain("COMMUNITY");
});
test("an invite that names an event shows the event", async () => {
  const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  const i = await ok("POST", `/channels/${ch}/invites`, {});
  const e = await ok("POST", `/guilds/${g}/scheduled-events`, {
    name: "Party",
    privacy_level: 2,
    entity_type: 3,
    entity_metadata: { location: "x" },
    scheduled_start_time: at(1),
    scheduled_end_time: at(2),
  });
  expect(
    (await ok("GET", `/invites/${i.code}?guild_scheduled_event_id=${e.id}`)).guild_scheduled_event,
  ).toMatchObject({ id: e.id, name: "Party" });
  expect((await ok("GET", `/invites/${i.code}`)).guild_scheduled_event).toBeUndefined();
});
test("an answer to a command keeps all flags that a bot can set", async () => {
  const [c, command] = [
    await bot(),
    await ok("POST", `/applications/${BOT}/commands`, { name: "new", description: "x" }),
  ];
  void control("interaction", {
    type: 2,
    user_id: bob,
    channel_id: ch,
    app_id: BOT,
    command_id: command.id,
  });
  const i = (await c.event("INTERACTION_CREATE")).d;
  const flags = (1 << 15) | 4096 | 64;
  await fetch(`${s.url}/api/v10/interactions/${i.id}/${i.token}/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: 4, data: { flags, components: [{ type: 10, content: "hi" }] } }),
  });
  expect((await ok("GET", `/webhooks/${BOT}/${i.token}/messages/@original`)).flags & flags).toBe(
    flags,
  );
});
test("the audit log has no change without a value", async () => {
  const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  await ok("POST", `/guilds/${g}/scheduled-events`, {
    name: "x",
    privacy_level: 2,
    entity_type: 3,
    entity_metadata: { location: "x" },
    scheduled_start_time: at(1),
    scheduled_end_time: at(2),
  });
  s.world.setMemberRole(null, g, BOT, s.world.createRole(g, "Boss", { permissions: "8" }).id, true);
  for (const x of (await audit(100)).changes) {
    expect([x.key, "new_value" in x || "old_value" in x]).toEqual([x.key, true]);
  }
});
test("search: channels for adults stay out if nobody asks for them, and a pin is not a reply", async () => {
  const adult = s.world.createChannel(g, "adult", { nsfw: true }).id;
  await ok("POST", `/channels/${adult}/messages`, { content: "needle" });
  const count = async (q: string) =>
    (await ok("GET", `/guilds/${g}/messages/search?${q}`)).total_results;
  expect([await count("content=needle"), await count("content=needle&include_nsfw=true")]).toEqual([
    0, 1,
  ]);
  const m = await ok("POST", `/channels/${ch}/messages`, { content: "a" });
  await ok("PUT", `/channels/${ch}/messages/pins/${m.id}`);
  expect(await count(`replied_to_message_id=${m.id}`)).toBe(0);
  await ok("POST", `/channels/${ch}/messages`, {
    content: "b",
    message_reference: { message_id: m.id },
  });
  expect(await count(`replied_to_message_id=${m.id}`)).toBe(1);
});
test("an app can add a person who is muted from the start", async () => {
  const second = s.world.createGuild("Second", s.userId("alice"));
  s.world.join(second.id, BOT);
  s.world.setMemberRole(
    null,
    second.id,
    BOT,
    s.world.createRole(second.id, "Boss", { permissions: "8" }).id,
    true,
  );
  const back = await control("oauth2/authorize", {
    user_id: bob,
    client_id: BOT,
    redirect_uri: "http://localhost/cb",
    response_type: "token",
    scope: "guilds.join",
    authorize: true,
  });
  const m = await ok("PUT", `/guilds/${second.id}/members/${bob}`, {
    access_token: /access_token=([^&]+)/.exec(back.location)![1],
    mute: true,
    deaf: true,
  });
  expect([m.mute, m.deaf]).toEqual([true, true]);
  const voice = s.world.channelsOf(second.id).find((x) => x.type === 2)!.id;
  expect(s.world.setVoice(bob, second.id, { channel_id: voice })).toMatchObject({
    mute: true,
    deaf: true,
  });
  // The mute stays when the person leaves the voice channel.
  await ok("PATCH", `/guilds/${second.id}/members/${bob}`, { deaf: false });
  s.world.setVoice(bob, second.id, { channel_id: null });
  expect(await ok("GET", `/guilds/${second.id}/members/${bob}`)).toMatchObject({
    mute: true,
    deaf: false,
  });
});
test("a mute counts also when the same request takes the person out of voice", async () => {
  s.world.setMemberRole(null, g, BOT, s.world.createRole(g, "Boss", { permissions: "8" }).id, true);
  const voice = s.world.channelsOf(g).find((x) => x.type === 2)!.id;
  s.world.setVoice(bob, g, { channel_id: voice });
  await ok("PATCH", `/guilds/${g}/members/${bob}`, { mute: true, channel_id: null });
  expect(await ok("GET", `/guilds/${g}/members/${bob}`)).toMatchObject({ mute: true });
  expect(s.world.setVoice(bob, g, { channel_id: voice })!.mute).toBe(true);
});
test("a web address that believes a wrong signature is refused", async () => {
  const site = Bun.serve({ port: 0, fetch: () => Response.json({ type: 1 }) });
  try {
    expect(
      (
        await s.api("PATCH", "/applications/@me", {
          interactions_endpoint_url: `http://localhost:${site.port}/`,
        })
      ).status,
    ).toBe(400);
  } finally {
    site.stop(true);
  }
});
test("a published message: the copies have its files, and follow its edits and its end", async () => {
  s.world.setMemberRole(null, g, BOT, s.world.createRole(g, "Boss", { permissions: "8" }).id, true);
  const news = s.world.createChannel(g, "news", { type: 5 }).id;
  const to = s.world.createChannel(g, "copy").id;
  await ok("POST", `/channels/${news}/followers`, { webhook_channel_id: to });
  const form = new FormData();
  form.set("payload_json", JSON.stringify({ content: "one" }));
  form.set("files[0]", new File(["hello"], "a.txt", { type: "text/plain" }));
  const m: any = await (
    await fetch(`${s.url}/api/v10/channels/${news}/messages`, {
      method: "POST",
      headers: { authorization: `Bot ${Buffer.from(BOT).toString("base64url")}.a.b` },
      body: form,
    })
  ).json();
  await ok("POST", `/channels/${news}/messages/${m.id}/crosspost`);
  const copy = async () =>
    (await ok("GET", `/channels/${to}/messages`)).find(
      (x: any) => x.message_reference?.message_id === m.id,
    );
  const first = await copy();
  expect([first.content, first.attachments[0].filename]).toEqual(["one", "a.txt"]);
  expect(await (await fetch(first.attachments[0].url)).text()).toBe("hello");
  await ok("PATCH", `/channels/${news}/messages/${m.id}`, { content: "two" });
  expect((await copy()).content).toBe("two");
  await ok("DELETE", `/channels/${news}/messages/${m.id}`);
  const last = await copy();
  expect([last.flags & 8, last.content, last.attachments]).toEqual([
    8,
    "[Original Message Deleted]",
    [],
  ]);
});
test("a voice message can be the late answer to a command", async () => {
  const [c, command] = [
    await bot(),
    await ok("POST", `/applications/${BOT}/commands`, { name: "later", description: "x" }),
  ];
  void control("interaction", {
    type: 2,
    user_id: bob,
    channel_id: ch,
    app_id: BOT,
    command_id: command.id,
  });
  const i = (await c.event("INTERACTION_CREATE")).d;
  const form = new FormData();
  await fetch(`${s.url}/api/v10/interactions/${i.id}/${i.token}/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"type":5}',
  });
  form.set(
    "payload_json",
    JSON.stringify({
      flags: 8192,
      attachments: [{ id: 0, filename: "voice.ogg", duration_secs: 1, waveform: "AAAA" }],
    }),
  );
  form.set("files[0]", new File(["OggS"], "voice.ogg", { type: "audio/ogg" }));
  const m: any = await (
    await fetch(`${s.url}/api/v10/webhooks/${BOT}/${i.token}/messages/@original`, {
      method: "PATCH",
      body: form,
    })
  ).json();
  expect([m.flags & 8192, m.flags & 128]).toEqual([8192, 0]);
});
