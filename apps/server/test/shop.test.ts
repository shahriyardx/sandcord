// Test purchases: SKUs, entitlements and subscriptions.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { BOT, Client, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let bot: Client;
let g: string;
let bob: string;
let alice: string;
let skus: Record<string, string>;
const control = (path: string, body: object) =>
  fetch(`${s.url}/sandcord/${path}`, { method: "POST", body: JSON.stringify(body) }).then(
    async (r) => ({ status: r.status, body: (await r.json()) as any }),
  );
const app = `/applications/${BOT}`;
beforeAll(async () => {
  s = setup();
  g = s.guildId;
  bob = s.userId("bob");
  alice = s.userId("alice");
  bot = await new Client(s.url).login(1);
  await bot.event("GUILD_CREATE");
  skus = {};
  for (const [name, type, guild] of [
    ["User plan", 5, false],
    ["Server plan", 5, true],
    ["Coins", 3, false],
    ["Badge", 2, false],
  ] as const) {
    skus[name] = (await control("sku", { app_id: BOT, name, type, guild })).body.id;
  }
});
afterAll(() => {
  bot.ws.close();
  return s.stop();
});
const next = async (t: string) => {
  const e = await bot.event(t);
  bot.got.length = 0;
  return e.d;
};

test("the list of SKUs has two entries for a plan", async () => {
  const list = (await s.api("GET", `${app}/skus`)).body;
  expect(list.map((x: any) => x.type).sort()).toEqual([2, 3, 5, 5, 6, 6]);
  expect(list.find((x: any) => x.id === skus["Server plan"])).toMatchObject({
    name: "Server plan",
    slug: "server-plan",
    application_id: BOT,
    flags: 128 | 4,
  });
  expect((await control("sku", { app_id: BOT, name: "", type: 5 })).status).toBe(400);
  expect((await control("sku", { app_id: BOT, name: "x", type: 9 })).status).toBe(400);
});

test("a plan starts, renews, is canceled and ends", async () => {
  bot.got.length = 0;
  expect((await control("buy", { user_id: bob, sku_id: skus["User plan"] })).status).toBe(200);
  const e = (await bot.event("ENTITLEMENT_CREATE")).d;
  const sub = await next("SUBSCRIPTION_CREATE");
  expect(e).toMatchObject({
    user_id: bob,
    sku_id: skus["User plan"],
    type: 8,
    ends_at: null,
    deleted: false,
    consumed: false,
  });
  expect(sub).toMatchObject({
    user_id: bob,
    sku_ids: [skus["User plan"]],
    entitlement_ids: [e.id],
    status: 0,
    canceled_at: null,
  });
  expect((await control("buy", { user_id: bob, sku_id: skus["User plan"] })).body.code).toBe(40074);

  const base = `/skus/${skus["User plan"]}/subscriptions`;
  expect((await s.api("GET", `${base}?user_id=${bob}`)).body.map((x: any) => x.id)).toEqual([
    sub.id,
  ]);
  expect((await s.api("GET", base)).status).toBe(400);
  expect((await s.api("GET", `${base}/${sub.id}`)).body.id).toBe(sub.id);
  expect((await s.api("GET", `/skus/${BOT}/subscriptions?user_id=${bob}`)).body.code).toBe(10027);

  await control("tick", { minutes: 31 * 1440 });
  expect(Date.parse((await next("SUBSCRIPTION_UPDATE")).current_period_start)).toBe(
    Date.parse(sub.current_period_end),
  );
  await control("subscription", { subscription_id: sub.id, action: "cancel" });
  expect(await next("SUBSCRIPTION_UPDATE")).toMatchObject({
    status: 2,
    canceled_at: expect.any(String),
  });
  expect(
    (await s.api("GET", `${app}/entitlements?exclude_ended=true&user_id=${bob}`)).body,
  ).toHaveLength(1);
  await control("tick", { minutes: 70 * 1440 });
  expect((await bot.event("SUBSCRIPTION_UPDATE")).d.status).toBe(1);
  expect((await next("ENTITLEMENT_UPDATE")).ends_at).toBeString();
  expect(
    (await s.api("GET", `${app}/entitlements?exclude_ended=true&user_id=${bob}`)).body,
  ).toHaveLength(0);
  expect((await s.api("GET", `${app}/entitlements?user_id=${bob}`)).body).toHaveLength(1);
});

test("a refund takes the plan away at once", async () => {
  const sub = (await control("buy", { user_id: alice, sku_id: skus["Server plan"], guild_id: g }))
    .body;
  expect((await next("ENTITLEMENT_CREATE")).guild_id).toBe(g);
  await control("subscription", { subscription_id: sub.subscription_id, action: "refund" });
  expect((await bot.event("SUBSCRIPTION_UPDATE")).d.status).toBe(1);
  expect((await next("ENTITLEMENT_DELETE")).deleted).toBe(true);
  expect((await control("buy", { user_id: alice, sku_id: skus["Server plan"] })).status).toBe(400);
});

test("one-time purchases: use up coins, keep a badge", async () => {
  const coins = (await control("buy", { user_id: bob, sku_id: skus.Coins })).body;
  const badge = (await control("buy", { user_id: bob, sku_id: skus.Badge })).body;
  expect(coins.type).toBe(1);
  expect((await control("buy", { user_id: bob, sku_id: skus.Badge })).body.code).toBe(40074);
  expect((await s.api("POST", `${app}/entitlements/${badge.id}/consume`)).body.code).toBe(40018);
  expect((await s.api("POST", `${app}/entitlements/${coins.id}/consume`)).status).toBe(204);
  expect((await next("ENTITLEMENT_UPDATE")).consumed).toBe(true);
  expect((await control("buy", { user_id: bob, sku_id: skus.Coins })).status).toBe(200);
  expect((await s.api("DELETE", `${app}/entitlements/${badge.id}`)).body.code).toBe(40019);
});

test("a bot makes and deletes a test entitlement", async () => {
  bot.got.length = 0;
  const e = (
    await s.api("POST", `${app}/entitlements`, {
      sku_id: skus["Server plan"],
      owner_id: g,
      owner_type: 1,
    })
  ).body;
  expect(e).toMatchObject({ guild_id: g, starts_at: null, ends_at: null, type: 8 });
  expect((await next("ENTITLEMENT_CREATE")).id).toBe(e.id);
  expect((await s.api("GET", `${app}/entitlements/${e.id}`)).body.id).toBe(e.id);
  expect(
    (
      await s.api("GET", `${app}/entitlements?guild_id=${g}&sku_ids=${skus["Server plan"]}`)
    ).body.map((x: any) => x.id),
  ).toEqual([e.id]);

  // An interaction tells the bot what the person and the server have.
  s.world.apps.get(BOT)!.commands.push({
    id: "123456789012345678",
    guild_id: null,
    body: { name: "vip", type: 1, description: "x" },
  } as any);
  const run = control("interaction", {
    type: 2,
    user_id: alice,
    channel_id: s.channelId,
    app_id: BOT,
    command_id: "123456789012345678",
  });
  const i = (await bot.event("INTERACTION_CREATE")).d;
  expect(i.entitlements.map((x: any) => x.id)).toEqual([e.id]);
  expect(i.entitlement_sku_ids).toEqual([skus["Server plan"]]);
  await fetch(`${s.url}/api/v10/interactions/${i.id}/${i.token}/callback`, {
    method: "POST",
    body: JSON.stringify({ type: 10 }),
    headers: { "content-type": "application/json" },
  });
  expect((await run).body.result).toBe("premium");

  expect((await s.api("DELETE", `${app}/entitlements/${e.id}`)).status).toBe(204);
  expect((await next("ENTITLEMENT_DELETE")).id).toBe(e.id);
  expect((await s.api("GET", `${app}/entitlements/${e.id}`)).body.code).toBe(10029);
  expect(
    (await s.api("POST", `${app}/entitlements`, { sku_id: BOT, owner_id: g, owner_type: 1 })).body
      .code,
  ).toBe(10027);
  expect(
    (
      await s.api("POST", `${app}/entitlements`, {
        sku_id: skus["User plan"],
        owner_id: g,
        owner_type: 2,
      })
    ).body.code,
  ).toBe(10013);
});

test("another bot does not see or change these purchases", async () => {
  const other = {
    authorization: `Bot ${Buffer.from("222222222222222222").toString("base64url")}.abcdef.zzz`,
  };
  expect((await s.api("GET", `${app}/entitlements`, undefined, other)).status).toBe(403);
  expect(
    (
      await s.api(
        "GET",
        `/skus/${skus["User plan"]}/subscriptions?user_id=${bob}`,
        undefined,
        other,
      )
    ).status,
  ).toBe(404);
});

test("a deleted SKU ends all of its plans", async () => {
  await control("buy", { user_id: bob, sku_id: skus["User plan"] });
  bot.got.length = 0;
  await control("sku/delete", { sku_id: skus["User plan"] });
  await bot.event("SUBSCRIPTION_DELETE");
  await bot.event("ENTITLEMENT_DELETE");
  expect(
    (await s.api("GET", `${app}/skus`)).body.some((x: any) => x.id === skus["User plan"]),
  ).toBe(false);
});

test("our pages can act as a bot", async () => {
  expect((await fetch(`${s.url}/sandcord/as/${BOT}/applications/${BOT}/emojis`)).status).toBe(200);
  expect((await fetch(`${s.url}/sandcord/as/${bob}/applications/${BOT}/emojis`)).status).toBe(403);
});
