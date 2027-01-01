import { afterEach, beforeEach, expect, test } from "bun:test";
import { createPublicKey, verify } from "node:crypto";
import { BOT, Client, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let bot: Client;
let alice: string;
let bob: string;
beforeEach(async () => {
  s = setup();
  s.interactions.wait = 400;
  alice = s.userId("alice");
  bob = s.userId("bob");
  bot = await new Client(s.url).login(1);
  await bot.event("GUILD_CREATE");
});
afterEach(async () => {
  bot.ws.close();
  await s.stop();
});

const control = async (path: string, body: object) => {
  const r = await fetch(`${s.url}/sandcord/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  }).catch(() => new Response('{"result":"test ended"}'));
  return { status: r.status, body: (await r.json()) as any };
};
const make = async (body: object, guild = true) =>
  (
    await s.api("POST", `/applications/${BOT}${guild ? `/guilds/${s.guildId}` : ""}/commands`, {
      description: "x",
      ...body,
    })
  ).body;
const run = (command: any, more: object = {}) =>
  control("interaction", {
    user_id: alice,
    channel_id: s.channelId,
    app_id: BOT,
    type: 2,
    command_id: command.id,
    ...more,
  });
const press = (message: any, custom_id: string, more: object = {}) =>
  control("interaction", {
    user_id: alice,
    channel_id: s.channelId,
    type: 3,
    message_id: message.id,
    custom_id,
    ...more,
  });
const next = async (n = 1) => {
  await bot.wait(() => bot.got.filter((p) => p.t === "INTERACTION_CREATE").length >= n);
  return bot.got.filter((p) => p.t === "INTERACTION_CREATE")[n - 1].d;
};
// Libraries send these calls with no bot token.
const answer = (i: any, type: number, data?: object, query = "") =>
  s.api(
    "POST",
    `/interactions/${i.id}/${i.token}/callback${query}`,
    { type, data },
    { authorization: "" },
  );
const hook = (method: string, i: any, path = "", body?: object) =>
  s.api(method, `/webhooks/${BOT}/${i.token}${path}`, body, { authorization: "" });
const buttons = (...list: object[]) => [
  { type: 1, components: list.map((b) => ({ type: 2, style: 1, label: "Go", ...b })) },
];

test("a slash command reaches the bot, and the answer shows in the channel", async () => {
  const c = await make({
    name: "hi",
    options: [
      { type: 3, name: "text", description: "x", required: true },
      { type: 6, name: "who", description: "x" },
    ],
  });
  const done = run(c, {
    options: [
      { name: "text", value: "yo" },
      { name: "who", value: bob },
    ],
  });
  const i = await next();
  expect(i).toMatchObject({
    type: 2,
    application_id: BOT,
    guild_id: s.guildId,
    channel_id: s.channelId,
    version: 1,
    context: 0,
    locale: "en-US",
    member: { user: { id: alice } },
    authorizing_integration_owners: { 0: s.guildId },
  });
  expect(i.user).toBeUndefined();
  expect(i.data).toMatchObject({
    id: c.id,
    name: "hi",
    type: 1,
    guild_id: s.guildId,
    options: [
      { name: "text", type: 3, value: "yo" },
      { name: "who", type: 6, value: bob },
    ],
  });
  expect(i.data.resolved.users[bob].username).toBe("bob");
  expect(i.data.resolved.members[bob].permissions).toMatch(/^\d+$/);
  expect(i.data.resolved.members[bob].user).toBeUndefined();
  const r = await answer(i, 4, { content: "hello" }, "?with_response=true");
  expect(r.body).toMatchObject({
    interaction: { id: i.id, type: 2, response_message_loading: false },
    resource: {
      type: 4,
      message: {
        content: "hello",
        type: 20,
        webhook_id: BOT,
        interaction_metadata: { user: { id: alice } },
        interaction: { name: "hi" },
      },
    },
  });
  expect((await done).body).toEqual({
    result: "message",
    id: i.id,
    message_id: r.body.resource.message.id,
  });
  // Discord sends no rate limit headers here. hikari writes an error when it sees one.
  expect(r.headers.get("x-ratelimit-bucket")).toBeNull();
  void run(c, { options: [{ name: "text", value: "yo" }] });
  expect(
    (await answer(await next(2), 5, {}, "?with_response=1")).body.interaction
      .response_message_loading,
  ).toBe(true);
  expect((await answer(i, 4, { content: "again" })).body.code).toBe(40060);
});

test("wait first, then edit, follow up, read and delete", async () => {
  const c = await make({ name: "slow" });
  const done = run(c);
  const i = await next();
  expect((await answer(i, 5)).status).toBe(204);
  expect((await done).body.result).toBe("deferred");
  expect((await hook("GET", i, "/messages/@original")).body).toMatchObject({
    content: "",
    flags: 128,
  });
  expect((await hook("PATCH", i, "/messages/@original", { content: "ready" })).body).toMatchObject({
    content: "ready",
    flags: 0,
  });
  const more = (await hook("POST", i, "", { content: "more" })).body;
  expect((await hook("PATCH", i, `/messages/${more.id}`, { content: "more!" })).body.content).toBe(
    "more!",
  );
  expect((await hook("DELETE", i, `/messages/${more.id}`)).status).toBe(204);
  expect((await hook("DELETE", i, "/messages/@original")).status).toBe(204);
  expect((await hook("GET", i, "/messages/@original")).body.code).toBe(10008);
});

test("the first follow-up fills the waiting message", async () => {
  const done = run(await make({ name: "slow" }));
  const i = await next();
  await answer(i, 5, { flags: 64 });
  const id = (await done).body.message_id;
  expect((await hook("POST", i, "", { content: "x" })).body).toMatchObject({
    id,
    content: "x",
    flags: 64,
  });
});

test("only one person sees a private answer", async () => {
  const done = run(await make({ name: "secret" }));
  const i = await next();
  await answer(i, 4, { content: "psst", flags: 64 });
  const id = (await done).body.message_id;
  const read = async (who: string) =>
    (
      (await fetch(`${s.url}/sandcord/as/${who}/channels/${s.channelId}/messages`).then((r) =>
        r.json(),
      )) as any[]
    ).some((m) => m.id === id);
  expect(await read(alice)).toBe(true);
  expect(await read(bob)).toBe(false);
  expect((await s.api("GET", `/channels/${s.channelId}/messages/${id}`)).body.code).toBe(10008);
  expect(
    (await s.api("GET", `/channels/${s.channelId}/messages`)).body.some((m: any) => m.id === id),
  ).toBe(false);
  await Bun.sleep(30);
  expect(bot.got.some((p) => p.t === "MESSAGE_CREATE" && p.d.id === id)).toBe(false);
});

test("a bot that does not answer in 3 seconds fails, and a late answer is refused", async () => {
  s.interactions.wait = 60;
  const done = run(await make({ name: "dead" }));
  const i = await next();
  expect((await done).body).toMatchObject({ result: "failed" });
  expect((await answer(i, 4, { content: "late" })).body.code).toBe(10062);
});

test("a bot that is offline fails at once", async () => {
  const c = await make({ name: "off" });
  bot.ws.close();
  await bot.closed;
  await Bun.sleep(20);
  expect((await run(c)).body).toMatchObject({
    result: "failed",
    text: expect.stringContaining("offline"),
  });
});

test("wrong options are refused before the bot gets them", async () => {
  const c = await make({
    name: "add",
    options: [
      { type: 4, name: "n", description: "x", required: true, min_value: 1, max_value: 9 },
      { type: 3, name: "c", description: "x", choices: [{ name: "Red", value: "r" }] },
    ],
  });
  for (const options of [
    [],
    [{ name: "n", value: 10 }],
    [{ name: "n", value: 1.5 }],
    [
      { name: "n", value: 2 },
      { name: "c", value: "blue" },
    ],
    [
      { name: "n", value: 2 },
      { name: "zzz", value: 1 },
    ],
  ]) {
    expect((await run(c, { options })).status).toBe(400);
  }
  expect(bot.got.some((p) => p.t === "INTERACTION_CREATE")).toBe(false);
});

test("subcommands keep their nested form", async () => {
  const c = await make({
    name: "admin",
    options: [
      {
        type: 2,
        name: "user",
        description: "x",
        options: [
          {
            type: 1,
            name: "warn",
            description: "x",
            options: [{ type: 5, name: "loud", description: "x" }],
          },
        ],
      },
    ],
  });
  void run(c, {
    options: [
      { name: "user", options: [{ name: "warn", options: [{ name: "loud", value: true }] }] },
    ],
  });
  expect((await next()).data.options).toEqual([
    {
      name: "user",
      type: 2,
      options: [{ name: "warn", type: 1, options: [{ name: "loud", type: 5, value: true }] }],
    },
  ]);
  expect((await run(c)).status).toBe(400);
});

test("suggestions while typing", async () => {
  const c = await make({
    name: "find",
    options: [{ type: 3, name: "q", description: "x", autocomplete: true, required: true }],
  });
  const done = run(c, { type: 4, options: [{ name: "q", value: "ap", focused: true }] });
  const i = await next();
  expect(i.type).toBe(4);
  expect(i.data.options[0]).toEqual({ name: "q", type: 3, value: "ap", focused: true });
  await answer(i, 8, { choices: [{ name: "Apple", value: "a" }] });
  expect((await done).body).toMatchObject({
    result: "choices",
    choices: [{ name: "Apple", value: "a" }],
  });
  expect((await answer(i, 4, { content: "x" })).status).toBe(400);
});

test("commands on a user and on a message", async () => {
  const u = await make({ name: "Info", type: 2, description: undefined });
  const m = await make({ name: "Report", type: 3, description: undefined });
  void run(u, { target_id: bob });
  expect((await next()).data).toMatchObject({
    type: 2,
    target_id: bob,
    resolved: { users: { [bob]: { username: "bob" } }, members: { [bob]: {} } },
  });
  const msg = s.world.createMessage(bob, s.channelId, { content: "bad" });
  void run(m, { target_id: msg.id });
  expect((await next(2)).data).toMatchObject({
    type: 3,
    target_id: msg.id,
    resolved: { messages: { [msg.id]: { content: "bad" } } },
  });
});

test("a command can need a permission, and an admin can give or take it", async () => {
  const c = await make({ name: "purge", default_member_permissions: "8192" });
  const list = async (who: string) =>
    (
      (await fetch(`${s.url}/sandcord/commands/${s.channelId}?user=${who}`).then((r) =>
        r.json(),
      )) as any[]
    ).map((x) => x.name);
  expect(await list(bob)).toEqual([]);
  expect((await run(c, { user_id: bob })).status).toBe(403);
  const path = `/applications/${BOT}/guilds/${s.guildId}/commands`;
  expect((await s.api("PUT", `${path}/${c.id}/permissions`, { permissions: [] })).body.code).toBe(
    20001,
  );
  const put = await fetch(`${s.url}/sandcord/as/${s.userId("you")}${path}/${c.id}/permissions`, {
    method: "PUT",
    body: JSON.stringify({ permissions: [{ id: bob, type: 2, permission: true }] }),
  });
  expect(put.status).toBe(200);
  expect(await list(bob)).toEqual(["purge"]);
  expect((await bot.event("APPLICATION_COMMAND_PERMISSIONS_UPDATE")).d).toMatchObject({
    id: c.id,
    permissions: [{ id: bob, type: 2, permission: true }],
  });
  expect((await s.api("GET", `${path}/${c.id}/permissions`)).body.permissions).toHaveLength(1);
  expect((await s.api("GET", `${path}/permissions`)).body).toHaveLength(1);
});

test("one command can be read and edited", async () => {
  const c = await make({ name: "one" }, false);
  expect((await s.api("GET", `/applications/${BOT}/commands/${c.id}`)).body.name).toBe("one");
  expect(
    (await s.api("PATCH", `/applications/${BOT}/commands/${c.id}`, { description: "new" })).body,
  ).toMatchObject({ id: c.id, name: "one", description: "new" });
  expect((await s.api("GET", `/applications/${BOT}/commands/1`)).body.code).toBe(10063);
});

test("a wrong command definition is refused", async () => {
  const bad = async (body: object) =>
    (await s.api("POST", `/applications/${BOT}/commands`, { name: "a", description: "x", ...body }))
      .status;
  expect(await bad({ options: [{ type: 3, name: "BAD NAME", description: "x" }] })).toBe(400);
  expect(
    await bad({
      options: [
        { type: 3, name: "a", description: "x" },
        { type: 3, name: "b", description: "x", required: true },
      ],
    }),
  ).toBe(400);
  expect(
    await bad({
      options: [
        { type: 3, name: "a", description: "x" },
        { type: 3, name: "a", description: "x" },
      ],
    }),
  ).toBe(400);
  expect(
    await bad({
      options: [
        {
          type: 3,
          name: "a",
          description: "x",
          autocomplete: true,
          choices: [{ name: "x", value: "x" }],
        },
      ],
    }),
  ).toBe(201); // Real Discord takes it.
  expect(
    await bad({
      options: Array.from({ length: 26 }, (_, n) => ({ type: 3, name: `a${n}`, description: "x" })),
    }),
  ).toBe(400);
});

test("a button changes its message", async () => {
  const m = (
    await s.api("POST", `/channels/${s.channelId}/messages`, {
      content: "0",
      components: buttons(
        { custom_id: "up" },
        { custom_id: "no", disabled: true },
        { style: 5, url: "https://example.com", custom_id: undefined },
      ),
    })
  ).body;
  const done = press(m, "up");
  const i = await next();
  expect(i).toMatchObject({
    type: 3,
    data: { custom_id: "up", component_type: 2 },
    message: { id: m.id, content: "0" },
  });
  await answer(i, 7, { content: "1" });
  expect((await done).body.result).toBe("update");
  expect((await s.api("GET", `/channels/${s.channelId}/messages/${m.id}`)).body).toMatchObject({
    content: "1",
    components: [{ components: [{ custom_id: "up" }, {}, {}] }],
  });
  expect((await press(m, "no")).status).toBe(400);
  expect((await press(m, "missing")).status).toBe(400);
});

test("a late change of a button message", async () => {
  const m = (
    await s.api("POST", `/channels/${s.channelId}/messages`, {
      content: "0",
      components: buttons({ custom_id: "x" }),
    })
  ).body;
  const done = press(m, "x");
  const i = await next();
  await answer(i, 6);
  expect((await done).body.result).toBe("update");
  expect(
    (await hook("PATCH", i, "/messages/@original", { content: "2", components: [] })).body,
  ).toMatchObject({ id: m.id, content: "2", components: [] });
});

test("select menus send their values and the full objects", async () => {
  const m = (
    await s.api("POST", `/channels/${s.channelId}/messages`, {
      components: [
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: "s",
              options: [
                { label: "A", value: "a" },
                { label: "B", value: "b" },
              ],
              max_values: 2,
            },
          ],
        },
        { type: 1, components: [{ type: 5, custom_id: "u" }] },
      ],
    })
  ).body;
  void press(m, "s", { values: ["a", "b"] });
  expect((await next()).data).toMatchObject({ component_type: 3, values: ["a", "b"] });
  void press(m, "u", { values: [bob] });
  expect((await next(2)).data).toMatchObject({
    component_type: 5,
    values: [bob],
    resolved: { users: { [bob]: { username: "bob" } } },
  });
  expect((await press(m, "s", { values: ["zzz"] })).status).toBe(400);
  expect((await press(m, "s", { values: [] })).status).toBe(400);
});

test("a form opens and comes back filled in", async () => {
  const done = run(await make({ name: "form" }));
  const i = await next();
  await answer(i, 9, {
    custom_id: "f",
    title: "Form",
    components: [
      { type: 1, components: [{ type: 4, custom_id: "old", label: "Old", style: 1 }] },
      { type: 10, content: "Read this" },
      {
        type: 18,
        label: "Pick",
        component: { type: 3, custom_id: "pick", options: [{ label: "A", value: "a" }] },
      },
      { type: 18, label: "File", component: { type: 19, custom_id: "file", required: false } },
      { type: 18, label: "Yes", component: { type: 23, custom_id: "yes" } },
    ],
  });
  const open = (await done).body;
  expect(open).toMatchObject({ result: "modal", modal: { custom_id: "f", title: "Form" } });
  const send = (values: object, files: object = {}) =>
    control("interaction", { user_id: alice, type: 5, parent_id: open.id, values, files });
  expect((await send({ old: "", pick: ["a"] })).status).toBe(400);
  const sent = send(
    { old: "text", pick: ["a"], yes: true },
    { file: [{ filename: "a.txt", data: "data:text/plain;base64,aGk=" }] },
  );
  const j = await next(2);
  expect(j).toMatchObject({ type: 5, data: { custom_id: "f" }, channel_id: s.channelId });
  expect(j.data.components.map((x: any) => x.components?.[0] ?? x.component ?? x)).toMatchObject([
    { type: 4, custom_id: "old", value: "text" },
    { type: 10 },
    { type: 3, custom_id: "pick", values: ["a"] },
    { type: 19, custom_id: "file", values: [expect.any(String)] },
    { type: 23, custom_id: "yes", value: true },
  ]);
  const file = Object.values(j.data.resolved.attachments)[0] as any;
  expect(await (await fetch(file.url)).text()).toBe("hi");
  await answer(j, 4, { content: "thanks" });
  expect((await sent).body.result).toBe("message");
});

test("new style components: text, section, gallery, container", async () => {
  const send = (components: object[], more: object = {}) =>
    s.api("POST", `/channels/${s.channelId}/messages`, { flags: 32768, components, ...more });
  const ok = await send([
    {
      type: 17,
      accent_color: 255,
      components: [
        { type: 10, content: "# Hi" },
        {
          type: 9,
          components: [{ type: 10, content: "side" }],
          accessory: { type: 2, style: 1, label: "b", custom_id: "b" },
        },
        { type: 14 },
        { type: 12, items: [{ media: { url: "https://example.com/a.png" } }] },
        { type: 1, components: [{ type: 2, style: 2, label: "c", custom_id: "c" }] },
      ],
    },
  ]);
  expect(ok.status).toBe(200);
  expect(ok.body.components[0]).toMatchObject({
    type: 17,
    id: 1,
    spoiler: false,
    components: [{ id: 2 }, {}, { divider: true, spacing: 1 }, {}, {}],
  });
  void press(ok.body, "b");
  expect((await next()).data).toMatchObject({
    custom_id: "b",
    component_type: 2,
    id: expect.any(Number),
  });
  expect((await send([{ type: 10, content: "x" }], { content: "no" })).status).toBe(400);
  expect((await send([])).status).toBe(400);
  expect(
    (
      await s.api("POST", `/channels/${s.channelId}/messages`, {
        components: [{ type: 10, content: "no flag" }],
      })
    ).status,
  ).toBe(400);
  expect((await send([{ type: 10, content: "x".repeat(4001) }])).status).toBe(400);
});

test("wrong components are refused", async () => {
  const bad = async (components: unknown) =>
    (await s.api("POST", `/channels/${s.channelId}/messages`, { content: "x", components })).status;
  expect(await bad(buttons({ custom_id: "a" }, { custom_id: "a" }))).toBe(400);
  expect(await bad(buttons({}))).toBe(400);
  expect(await bad(buttons({ style: 5 }))).toBe(400);
  expect(await bad(buttons(...[1, 2, 3, 4, 5, 6].map((n) => ({ custom_id: String(n) }))))).toBe(
    400,
  );
  expect(await bad([{ type: 1, components: [] }])).toBe(400);
  expect(await bad([{ type: 1, components: [{ type: 3, custom_id: "a", options: [] }] }])).toBe(
    400,
  );
  expect(await bad([{ type: 99 }])).toBe(400);
  expect(await bad([null])).toBe(400);
});

test("a command in a direct message has a user and no member", async () => {
  const c = await make({ name: "dm" }, false);
  const dm = s.world.openDm(alice, BOT);
  void run(c, { channel_id: dm.id });
  const i = await next();
  expect(i).toMatchObject({ user: { id: alice }, context: 1, channel_id: dm.id });
  expect(i.member).toBeUndefined();
  expect(i.guild_id).toBeUndefined();
});

test("a bot that uses a web address gets signed requests", async () => {
  const got: any[] = [];
  const web = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const text = await req.text();
      const i = JSON.parse(text);
      if (/^0+$/.test(req.headers.get("x-signature-ed25519")!)) {
        return new Response(null, { status: 401 }); // Discord's test with a wrong signature.
      }
      got.push({
        i,
        text,
        sig: req.headers.get("x-signature-ed25519")!,
        at: req.headers.get("x-signature-timestamp")!,
      });
      return Response.json(
        i.type === 1 ? { type: 1 } : { type: 4, data: { content: "from the web" } },
      );
    },
  });
  const app = (
    await s.api("PATCH", "/applications/@me", {
      interactions_endpoint_url: `http://127.0.0.1:${web.port}/`,
    })
  ).body;
  expect(got[0].i.type).toBe(1);
  const key = createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      Buffer.from(app.verify_key, "hex"),
    ]),
    format: "der",
    type: "spki",
  });
  expect(
    verify(null, Buffer.from(got[0].at + got[0].text), key, Buffer.from(got[0].sig, "hex")),
  ).toBe(true);
  const r = await run(await make({ name: "web" }));
  expect(s.world.messages.get(r.body.message_id)!.content).toBe("from the web");
  expect(
    (
      await s.api("PATCH", "/applications/@me", {
        interactions_endpoint_url: "http://127.0.0.1:1/",
      })
    ).status,
  ).toBe(400);
  await web.stop(true);
});

test("a person cannot use a command to reach a channel or a message that they cannot see", async () => {
  const c = await make({ name: "in", options: [{ type: 7, name: "where", description: "x" }] });
  const m = await make({ name: "Report", type: 3, description: undefined });
  const hidden = s.world.createChannel(s.guildId, "hidden", {
    overwrites: [{ id: s.guildId, type: 0, allow: "0", deny: "1024" }],
  });
  expect(
    (await run(c, { user_id: bob, options: [{ name: "where", value: hidden.id }] })).status,
  ).toBe(400);
  void run(c, { user_id: bob, options: [{ name: "where", value: s.channelId }] });
  expect(BigInt((await next()).data.resolved.channels[s.channelId].permissions) & 8n).toBe(0n);
  const old = s.world.createMessage(alice, s.channelId, { content: "old" });
  s.world.setOverwrite(null, s.channelId, s.guildId, { type: 0, allow: "0", deny: "65536" });
  expect((await run(m, { user_id: bob, target_id: old.id })).status).toBe(403);
});
