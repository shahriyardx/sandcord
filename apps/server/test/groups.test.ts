// Group chats that an app makes for people who gave it "gdm.join".
import { afterEach, beforeEach, expect, test } from "bun:test";
import { BOT, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let bob: string;
let alice: string;
let charlie: string;
beforeEach(() => {
  s = setup();
  s.world.ensureApp(BOT);
  bob = s.userId("bob");
  alice = s.userId("alice");
  charlie = s.userId("charlie");
});
afterEach(() => s.stop());
const token = async (user_id: string, scope = "identify gdm.join") => {
  const r: any = await (
    await fetch(`${s.url}/sandcord/oauth2/authorize`, {
      method: "POST",
      body: JSON.stringify({
        user_id,
        client_id: BOT,
        redirect_uri: "http://localhost/cb",
        response_type: "token",
        scope,
        authorize: true,
      }),
    })
  ).json();
  return /access_token=([^&]+)/.exec(r.location)![1]!;
};
const as = async (who: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.url}/sandcord/as/${who}${path}`, {
    method,
    ...(body
      ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  return { status: r.status, body: r.status === 204 ? null : ((await r.json()) as any) };
};
const make = async () =>
  (
    await s.api("POST", "/users/@me/channels", {
      access_tokens: [await token(bob), await token(alice)],
      nicks: { [alice]: "Al" },
    })
  ).body;

test("an app makes a group, and all people in it can talk", async () => {
  const c = await make();
  expect([c.type, c.owner_id, c.recipients.map((x: any) => x.id).sort(), c.nicks]).toEqual([
    3,
    BOT,
    [bob, alice].sort(),
    [{ id: alice, nick: "Al" }],
  ]);
  expect((await as(bob, "POST", `/channels/${c.id}/messages`, { content: "hi all" })).status).toBe(
    200,
  );
  expect((await s.api("GET", `/channels/${c.id}/messages`)).body[0].content).toBe("hi all");
  expect((await as(charlie, "GET", `/channels/${c.id}/messages`)).status).toBeGreaterThan(399);
  // A private chat with one of them is still another channel.
  expect((await s.api("POST", "/users/@me/channels", { recipient_id: bob })).body.id).not.toBe(
    c.id,
  );
});
test("people come and go, with a note in the chat, and the group gets a name", async () => {
  const c = await make();
  expect(
    (
      await s.api("PUT", `/channels/${c.id}/recipients/${charlie}`, {
        access_token: await token(bob),
        nick: "C",
      })
    ).body.code,
  ).toBe(50025);
  expect(
    (
      await s.api("PUT", `/channels/${c.id}/recipients/${charlie}`, {
        access_token: await token(charlie),
        nick: "C",
      })
    ).status,
  ).toBe(204);
  expect((await s.api("GET", `/channels/${c.id}`)).body.recipients.length).toBe(3);
  expect((await s.api("DELETE", `/channels/${c.id}/recipients/${charlie}`)).status).toBe(204);
  expect(
    (await s.api("GET", `/channels/${c.id}/messages`)).body.map((m: any) => [
      m.type,
      m.mentions[0].id,
    ]),
  ).toEqual([
    [2, charlie],
    [1, charlie],
  ]);
  expect((await s.api("PATCH", `/channels/${c.id}`, { name: "Friends" })).body.name).toBe(
    "Friends",
  );
  expect((await as(bob, "DELETE", `/channels/${c.id}`)).status).toBe(200); // Bob leaves.
  expect((await s.api("GET", `/channels/${c.id}`)).body.recipients.map((x: any) => x.id)).toEqual([
    alice,
  ]);
});
test("wrong tokens and too many groups", async () => {
  expect(
    (await s.api("POST", "/users/@me/channels", { access_tokens: [await token(bob), "no"] })).body
      .code,
  ).toBe(50025);
  expect(
    (
      await s.api("POST", "/users/@me/channels", {
        access_tokens: [await token(bob, "identify"), await token(alice)],
      })
    ).body.code,
  ).toBe(50026);
  for (let i = 0; i < 10; i++) {
    await make();
  }
  expect(
    (
      await s.api("POST", "/users/@me/channels", {
        access_tokens: [await token(bob), await token(alice)],
      })
    ).body.code,
  ).toBe(30011);
});
