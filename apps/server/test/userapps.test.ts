// Apps that a person installs for themselves: they work in each server and chat of this person, and nobody else sees them.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { P } from "../src/permissions.ts";
import { BOT, Client, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let bob: string;
let alice: string;
let g: string;
let ch: string;
let bot: Client;
/** A server where the app is not. */
let away: string;
let there: string;
const control = async (path: string, body: object) => {
  const r = await fetch(`${s.url}/sandcord/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const install = (user_id: string, more: object = {}) =>
  control("oauth2/authorize", {
    user_id,
    client_id: BOT,
    integration_type: "1",
    scope: "applications.commands",
    authorize: true,
    ...more,
  });
const command = async (name: string, more: object = {}) =>
  (
    await s.api("POST", `/applications/${BOT}/commands`, {
      name,
      description: "x",
      integration_types: [1],
      contexts: [0, 1, 2],
      ...more,
    })
  ).body;
/** The answer can also come after the end of a test, when the server is gone. */
const quietly = (p: Promise<any>) => p.catch(() => ({ status: 0, body: null }));
const use = (c: any, channel_id = there, user_id = bob) =>
  quietly(control("interaction", { type: 2, user_id, channel_id, app_id: BOT, command_id: c.id }));
const next = async () => {
  const i = (await bot.event("INTERACTION_CREATE")).d;
  bot.got.length = 0;
  return i;
};
const answer = (i: any, data: object, type = 4) =>
  fetch(`${s.url}/api/v10/interactions/${i.id}/${i.token}/callback?with_response=true`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type, data }),
  }).then((r) => r.json() as any);
const seen = async (user: string, channel: string) =>
  ((await (await fetch(`${s.url}/sandcord/commands/${channel}?user=${user}`)).json()) as any[]).map(
    (x) => x.name,
  );
beforeEach(async () => {
  s = setup();
  g = s.guildId;
  ch = s.channelId;
  s.world.ensureApp(BOT);
  bob = s.userId("bob");
  alice = s.userId("alice");
  const x = s.world.createGuild("Away", alice);
  away = x.id;
  there = x.system_channel_id!;
  s.world.join(away, bob);
  bot = await new Client(s.url).login(1);
  await s.api("PATCH", "/applications/@me", {
    integration_types_config: {
      "0": {},
      "1": { oauth2_install_params: { scopes: ["applications.commands"], permissions: "0" } },
    },
  });
});
afterEach(() => s.stop());

test("a person installs an app, and its commands work in a server where the app is not", async () => {
  const c = await command("mine");
  expect([await seen(bob, there), (await use(c)).status]).toEqual([[], 404]);
  expect((await install(bob)).body).toEqual({ location: null });
  expect([await seen(bob, there), await seen(alice, there)]).toEqual([["mine"], []]);
  const r = use(c);
  const i = await next();
  expect([i.authorizing_integration_owners, i.context, i.guild_id, i.member.user.id]).toEqual([
    { "1": bob },
    0,
    away,
    bob,
  ]);
  const m = (await answer(i, { content: "hi" })).resource.message;
  expect([m.content, m.flags & 64, m.interaction_metadata.authorizing_integration_owners]).toEqual([
    "hi",
    0,
    { "1": bob },
  ]);
  expect((await r).body.result).toBe("message");
  // The app is still not in the server.
  expect((await s.api("GET", `/guilds/${away}`)).status).toBeGreaterThan(399);
  expect((await s.api("GET", "/applications/@me")).body.approximate_user_install_count).toBe(1);
});
test("in chats: with the app, and between people", async () => {
  const c = await command("mine");
  const only = await command("bot-dm", { contexts: [1] });
  await install(bob);
  const own = s.world.openDm(bob, BOT).id;
  const other = s.world.openDm(bob, alice).id;
  expect([await seen(bob, own), await seen(bob, other), await seen(alice, other)]).toEqual([
    ["mine", "bot-dm"],
    ["mine"],
    [],
  ]);
  void use(only, own);
  const a = await next();
  expect([a.context, a.authorizing_integration_owners, a.user.id]).toEqual([1, { "1": bob }, bob]);
  void use(c, other);
  const b = await next();
  expect([b.context, BigInt(b.app_permissions)]).toEqual([
    2,
    P.ATTACH_FILES | P.EMBED_LINKS | P.MENTION_EVERYONE,
  ]);
  await answer(b, { content: "between us" });
  expect(
    (
      (await (
        await fetch(`${s.url}/sandcord/as/${alice}/channels/${other}/messages`)
      ).json()) as any[]
    )[0].content,
  ).toBe("between us");
});
test("both ways at one time, and a command that is only for servers", async () => {
  const c = await command("both", { integration_types: [0, 1] });
  const server = await command("server", { integration_types: [0] });
  const mine = await command("mine");
  await install(bob);
  expect([await seen(bob, ch), await seen(alice, ch), await seen(bob, there)]).toEqual([
    ["both", "server", "mine"],
    ["both", "server"],
    ["both", "mine"],
  ]);
  void use(c, ch);
  expect((await next()).authorizing_integration_owners).toEqual({ "0": g, "1": bob });
  void use(server, ch);
  expect((await next()).authorizing_integration_owners).toEqual({ "0": g });
  void use(mine, ch);
  expect((await next()).authorizing_integration_owners).toEqual({ "1": bob });
});
test("without the right to use outside apps, only the person sees the answers", async () => {
  s.world.setOverwrite(null, there, away, {
    type: 0,
    allow: "0",
    deny: P.USE_EXTERNAL_APPS.toString(),
  });
  const c = await command("mine");
  await install(bob);
  void use(c);
  const i = await next();
  expect((await answer(i, { content: "x" })).resource.message.flags & 64).toBe(64);
});
test("an app that is not in the server can send 5 more messages for one command", async () => {
  const c = await command("mine");
  await install(bob);
  void use(c);
  const i = await next();
  await answer(i, { content: "x" });
  const more = async () =>
    (
      await fetch(`${s.url}/api/v10/webhooks/${BOT}/${i.token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"content":"more"}',
      })
    ).json() as any;
  for (let n = 0; n < 5; n++) {
    expect((await more()).content).toBe("more");
  }
  expect((await more()).code).toBe(40094);
});
test("a button on such an answer names the person who has the app", async () => {
  const c = await command("mine");
  await install(bob);
  void use(c);
  const m = (
    await answer(await next(), {
      content: "x",
      components: [{ type: 1, components: [{ type: 2, style: 1, label: "b", custom_id: "b" }] }],
    })
  ).resource.message;
  void quietly(
    control("interaction", {
      type: 3,
      user_id: alice,
      channel_id: there,
      message_id: m.id,
      custom_id: "b",
    }),
  );
  const i = await next();
  expect([i.member.user.id, i.authorizing_integration_owners]).toEqual([alice, { "1": bob }]);
});
test("the app can write to the person in private, until the person removes it", async () => {
  const lonely = s.world.createUser("lonely").id;
  const c = await command("mine");
  const dm = (await s.api("POST", "/users/@me/channels", { recipient_id: lonely })).body.id;
  expect((await s.api("POST", `/channels/${dm}/messages`, { content: "x" })).body.code).toBe(50278);
  await install(lonely);
  expect((await s.api("POST", `/channels/${dm}/messages`, { content: "x" })).status).toBe(200);
  expect((await control("app/uninstall", { app_id: BOT, user_id: lonely })).status).toBe(200);
  expect((await s.api("POST", `/channels/${dm}/messages`, { content: "x" })).body.code).toBe(50278);
  expect(await seen(lonely, dm)).toEqual([]);
  void c;
});
test("an app that does not allow it cannot be installed by a person", async () => {
  await s.api("PATCH", "/applications/@me", { integration_types_config: { "0": {} } });
  expect((await install(bob)).status).toBe(400);
  expect(
    (await control("oauth2/authorize", { user_id: bob, client_id: BOT, check: true })).body.ways,
  ).toEqual(["0"]);
});
