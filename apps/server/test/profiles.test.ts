// Game profiles (application identities), clients without a secret, and web addresses that miss an event.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { BOT, setup, TOKEN } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let bob: string;
let alice: string;
beforeEach(() => {
  s = setup();
  s.world.ensureApp(BOT);
  bob = s.userId("bob");
  alice = s.userId("alice");
});
afterEach(() => s.stop());
const control = async (path: string, body: object) => {
  const r = await fetch(`${s.url}/sandcord/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const login = (user_id: string, more: object = {}) =>
  control("oauth2/authorize", {
    user_id,
    client_id: BOT,
    redirect_uri: "http://localhost/cb",
    response_type: "token",
    scope: "identify application_identities.write",
    authorize: true,
    ...more,
  });
/** Not s.api, because Discord's API file does not have these routes. */
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.url}/api/v10${path}`, {
    method,
    headers: { authorization: `Bot ${TOKEN}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};

test("a game writes and reads the profile of a person", async () => {
  const path = (user = bob, id = "steam-1") =>
    `/applications/${BOT}/users/${user}/identities/${id}/profile`;
  const data = {
    primary: { rank_name: "Silver", total_wins: 5 },
    dynamic: [
      { type: 1, name: "clan", value: "Red" },
      { type: 2, name: "level", value: 7.5 },
    ],
  };
  expect((await api("PATCH", path(), { username: "Bob" })).status).toBe(403); // The person did not say yes.
  await login(bob);
  await login(alice);
  const first = await api("PATCH", path(), { username: "Bob", data });
  expect([first.status, first.body]).toEqual([201, { username: "Bob", metadata: null, data }]);
  expect((await api("PATCH", path(), { username: "Bobby" })).status).toBe(204);
  expect((await api("GET", path())).body).toEqual({ username: "Bobby", metadata: null, data });
  expect((await api("PATCH", path(), { data: { primary: {} } })).status).toBe(204);
  expect((await api("GET", path())).body.data).toEqual({ primary: {} });
  // Mistakes.
  expect((await api("PATCH", path(bob, "other"), {})).body.message).toContain(
    "does not match existing identity record",
  );
  expect((await api("PATCH", path(alice), {})).body.message).toContain(
    "already exists for another user",
  );
  for (const bad of [
    { primary: { rank_name: "x".repeat(101) } },
    { primary: { total_wins: "5" } },
    { dynamic: [{ type: 9, name: "a", value: 1 }] },
    { dynamic: Array.from({ length: 31 }, (_, i) => ({ type: 1, name: `n${i}`, value: "x" })) },
  ]) {
    expect((await api("PATCH", path(), { data: bad })).status).toBe(400);
  }
  // Who is who.
  const who = [{ user_id: bob, provider_type: "NONE", provider_issued_user_id: "steam-1" }];
  expect((await api("GET", `/users/${bob}/application-identities/${BOT}`)).body.identities).toEqual(
    who,
  );
  expect(
    (await api("GET", `/applications/${BOT}/application-identities/NONE/steam-1`)).body.identities,
  ).toEqual(who);
  expect(
    (await api("GET", `/applications/${BOT}/application-identities/NONE/nobody`)).body.identities,
  ).toEqual([]);
  expect(
    (await api("POST", `/users/${bob}/application-identities/${BOT}/NONE/steam-1/delete`)).status,
  ).toBe(204);
  expect((await api("GET", path())).status).toBe(404);
});
test("a client without a secret can refresh only when the app is public", async () => {
  const form = (body: Record<string, string>) =>
    fetch(`${s.url}/api/v10/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({ client_id: BOT, ...body }),
    });
  const verifier = "v".repeat(50);
  const code_challenge = Buffer.from(
    await crypto.subtle.digest("SHA-256", Buffer.from(verifier)),
  ).toString("base64url");
  const go = async () => {
    const back = await login(bob, {
      response_type: "code",
      scope: "identify",
      code_challenge,
      code_challenge_method: "S256",
    });
    return (
      await form({
        grant_type: "authorization_code",
        code: new URL(back.body.location).searchParams.get("code")!,
        redirect_uri: "http://localhost/cb",
        code_verifier: verifier,
      })
    ).json() as any;
  };
  const token = await go();
  expect(
    (await form({ grant_type: "refresh_token", refresh_token: token.refresh_token })).status,
  ).toBe(401);
  await control("app/settings", { app_id: BOT, public_client: true });
  expect(
    (await form({ grant_type: "refresh_token", refresh_token: (await go()).refresh_token })).status,
  ).toBe(200);
});
test("a web address that misses an event gets it again", async () => {
  let down = true;
  const got: any[] = [];
  const site = Bun.serve({
    port: 0,
    fetch: async (q) => {
      const b: any = await q.json();
      if (b.type === 1) {
        if (down) {
          return new Response(null, { status: 500 });
        }
        got.push(b.event.type);
      }
      return new Response(null, { status: 204 });
    },
  });
  s.interactions.again = [30, 60, 90];
  await api("PATCH", "/applications/@me", {
    event_webhooks_url: `http://localhost:${site.port}/`,
    event_webhooks_status: 2,
    event_webhooks_types: ["APPLICATION_AUTHORIZED"],
  });
  await login(bob);
  await Bun.sleep(20);
  expect(got).toEqual([]);
  down = false;
  await Bun.sleep(150);
  expect(got).toEqual(["APPLICATION_AUTHORIZED"]);
  await site.stop(true);
});
