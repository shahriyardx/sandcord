// "Log in with Discord", linked roles and invites for chosen people.
import { afterAll, beforeAll, expect, test } from "bun:test";
import crypto from "node:crypto";
import { BOT, setup, TOKEN } from "./helpers.ts";
import { check } from "./spec.ts";

let s: ReturnType<typeof setup>;
let g: string;
let you: string;
let bob: string;
let alice: string;
beforeAll(() => {
  s = setup();
  g = s.guildId;
  s.world.ensureApp(BOT);
  you = s.world.guilds.get(g)!.owner_id;
  bob = s.userId("bob");
  alice = s.userId("alice");
});
afterAll(() => s.stop());
const control = (path: string, body: object) =>
  fetch(`${s.url}/sandcord/${path}`, { method: "POST", body: JSON.stringify(body) }).then(
    async (r) => ({ status: r.status, body: (await r.json()) as any }),
  );
const BACK = "http://localhost:3000/callback";
const basic = { authorization: `Basic ${btoa(`${BOT}:my-real-secret`)}` };
const allow = async (more: object) => {
  const r = await control("oauth2/authorize", {
    user_id: bob,
    client_id: BOT,
    response_type: "code",
    redirect_uri: BACK,
    scope: "identify",
    ...more,
  });
  return { ...r, url: r.body.location ? new URL(r.body.location) : null };
};
const form = async (
  path: string,
  body: Record<string, string>,
  headers: Record<string, string> = basic,
) => {
  const r = await fetch(`${s.url}/api/v10/oauth2/${path}`, {
    method: "POST",
    body: new URLSearchParams(body),
    headers,
  });
  return { status: r.status, type: r.headers.get("content-type"), body: (await r.json()) as any };
};
const login = async (scope: string, more: object = {}) => {
  const { url } = await allow({ scope, ...more });
  return (
    await form("token", {
      grant_type: "authorization_code",
      code: url!.searchParams.get("code")!,
      redirect_uri: BACK,
    })
  ).body;
};
const as = async (token: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.url}/api/v10${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const json = text ? JSON.parse(text) : null;
  if (r.ok) {
    expect(check(method, path, r.status, json)).toEqual([]);
  }
  return { status: r.status, body: json };
};

test("code login: consent, code, token, refresh, revoke", async () => {
  const { url } = await allow({ scope: "identify guilds", state: "a b&c" });
  expect(`${url!.origin}${url!.pathname}`).toBe(BACK);
  expect(url!.searchParams.get("state")).toBe("a b&c");
  expect(url!.searchParams.get("iss")).toBe("https://discord.com");
  const code = url!.searchParams.get("code")!;
  const get = { grant_type: "authorization_code", code, redirect_uri: BACK };
  expect(
    (await form("token", { ...get, redirect_uri: "http://localhost:3000/other" })).body.error,
  ).toBe("invalid_grant");
  expect((await form("token", get)).body.error).toBe("invalid_grant"); // A wrong try spends the code.
  const again = (await allow({ scope: "identify guilds" })).url!.searchParams.get("code")!;
  expect((await form("token", { ...get, code: again }, {})).status).toBe(401);
  const t = await form("token", { ...get, code: again });
  expect(t.type).toBe("application/json");
  expect(t.body).toEqual({
    token_type: "Bearer",
    access_token: expect.any(String),
    expires_in: 604800,
    refresh_token: expect.any(String),
    scope: "identify guilds",
  });
  expect((await form("token", { ...get, code: again })).body.error).toBe("invalid_grant");

  const me = await as(t.body.access_token, "GET", "/users/@me");
  expect(me.body).toMatchObject({ id: bob, username: "bob" });
  expect(me.body.email).toBeUndefined();
  expect((await as(t.body.access_token, "GET", "/users/@me/guilds")).body[0].id).toBe(g);
  expect((await as(t.body.access_token, "GET", "/oauth2/@me")).body).toMatchObject({
    scopes: ["identify", "guilds"],
    user: { id: bob },
    application: { id: BOT },
  });
  // What the token has no right for.
  expect((await as(t.body.access_token, "GET", "/users/@me/connections")).status).toBe(401);
  expect((await as(t.body.access_token, "GET", `/guilds/${g}`)).status).toBe(401);
  expect(
    (await as(t.body.access_token, "POST", `/channels/${s.channelId}/messages`, { content: "x" }))
      .status,
  ).toBe(401);
  expect((await as("nonsense", "GET", "/users/@me")).status).toBe(401);

  const next = await form(
    "token",
    { grant_type: "refresh_token", refresh_token: t.body.refresh_token },
    {},
  );
  expect(next.status).toBe(401);
  const fresh = (
    await form(
      "token",
      {
        grant_type: "refresh_token",
        refresh_token: t.body.refresh_token,
        client_id: BOT,
        client_secret: "x",
      },
      {},
    )
  ).body;
  expect(fresh.scope).toBe("identify guilds");
  expect(
    (await form("token", { grant_type: "refresh_token", refresh_token: t.body.refresh_token })).body
      .error,
  ).toBe("invalid_grant");
  await form("token/revoke", { token: fresh.refresh_token });
  expect((await as(fresh.access_token, "GET", "/users/@me")).status).toBe(401);
  expect(JSON.stringify(s.log.entries)).not.toContain(fresh.access_token);
  expect(JSON.stringify(s.log.entries)).not.toContain("my-real-secret");
  expect(JSON.stringify(s.log.entries)).not.toContain(again);
});

test("a person says no, and wrong requests stay here", async () => {
  expect((await allow({ deny: true, state: "7" })).url!.search).toContain("error=access_denied");
  expect((await allow({ scope: "identify nonsense" })).status).toBe(400);
  for (const redirect_uri of ["javascript:alert(1)", "not a url", ""]) {
    expect((await allow({ redirect_uri })).status).toBe(400);
  }
  expect((await allow({ user_id: BOT })).status).toBe(400);
  expect((await allow({ client_id: "abc" })).status).toBe(404);
  await control("app/settings", { app_id: BOT, redirect_uris: [BACK] });
  expect((await allow({ redirect_uri: "http://localhost:3000/evil" })).status).toBe(400);
  expect((await allow({})).status).toBe(200);
  expect(
    (await control("app/settings", { app_id: BOT, redirect_uris: ["javascript:x"] })).status,
  ).toBe(400);
  await control("app/settings", { app_id: BOT, redirect_uris: [] });
});

test("PKCE needs no secret, but needs the right verifier", async () => {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const code_challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const go = async (more: Record<string, string>) =>
    form(
      "token",
      {
        grant_type: "authorization_code",
        client_id: BOT,
        redirect_uri: BACK,
        code: (
          await allow({ code_challenge, code_challenge_method: "S256" })
        ).url!.searchParams.get("code")!,
        ...more,
      },
      {},
    );
  expect((await go({ code_verifier: verifier })).status).toBe(200);
  expect((await go({ code_verifier: "wrong" })).body.error).toBe("invalid_grant");
  expect((await go({})).body.error).toBe("invalid_grant");
  expect((await allow({ code_challenge, code_challenge_method: "plain" })).status).toBe(400);
  expect((await allow({ code_challenge, scope: "role_connections.write" })).status).toBe(400);
});

test("implicit login and client credentials", async () => {
  const { url } = await allow({ response_type: "token", state: "q" });
  const part = new URLSearchParams(url!.hash.slice(1));
  expect(part.get("state")).toBe("q");
  expect((await as(part.get("access_token")!, "GET", "/users/@me")).body.id).toBe(bob);
  const t = (
    await form("token", {
      grant_type: "client_credentials",
      scope: "identify applications.commands.update",
    })
  ).body;
  expect(t.refresh_token).toBeUndefined();
  expect(
    (
      await as(t.access_token, "POST", `/applications/${BOT}/commands`, {
        name: "made",
        description: "by token",
      })
    ).status,
  ).toBe(201);
  expect((await form("token", { grant_type: "magic" })).body.error).toBe("unsupported_grant_type");
});

test("email, connections, member and OpenID", async () => {
  await control("connections", { user_id: bob, connections: [{ type: "github", name: "bobhub" }] });
  const t = await login("identify email connections guilds.members.read openid");
  expect((await as(t.access_token, "GET", "/users/@me")).body.email).toBe("bob@example.com");
  expect((await as(t.access_token, "GET", "/users/@me/connections")).body[0]).toMatchObject({
    type: "github",
    name: "bobhub",
    verified: true,
  });
  expect((await as(t.access_token, "GET", `/users/@me/guilds/${g}/member`)).body.user.id).toBe(bob);
  expect((await as(t.access_token, "GET", "/oauth2/userinfo")).body).toMatchObject({
    sub: bob,
    preferred_username: "bob",
    email: "bob@example.com",
  });
  const [head, body, sign] = t.id_token.split(".");
  const key = (await s.api("GET", "/oauth2/keys")).body.keys[0];
  expect(
    crypto.verify(
      "sha256",
      Buffer.from(`${head}.${body}`),
      crypto.createPublicKey({ key, format: "jwk" }),
      Buffer.from(sign, "base64url"),
    ),
  ).toBe(true);
  expect(JSON.parse(Buffer.from(body, "base64url").toString())).toMatchObject({
    iss: "https://discord.com",
    aud: BOT,
    sub: bob,
  });
  const about = (await (
    await fetch(`${s.url}/.well-known/oauth-authorization-server`)
  ).json()) as any;
  expect(about).toMatchObject({
    issuer: "https://discord.com",
    token_endpoint: `${s.url}/api/oauth2/token`,
    authorization_endpoint: `${s.url}/oauth2/authorize`,
  });
});

test("a link adds a bot with the chosen permissions, and can make a webhook", async () => {
  const bot2 = (await control("app", { name: "second" })).body.id;
  const link = {
    client_id: bot2,
    scope: "bot applications.commands",
    permissions: "8",
    response_type: undefined,
    redirect_uri: undefined,
  };
  expect((await allow({ ...link, guild_id: g })).status).toBe(403); // Bob may not add bots.
  expect((await allow({ ...link, user_id: you })).status).toBe(400);
  expect((await allow({ ...link, user_id: you, guild_id: g })).body.location).toBeNull();
  expect(s.world.permissions(bot2, g) & 8n).toBe(8n);
  const { url } = await allow({
    user_id: you,
    scope: "bot identify",
    guild_id: g,
    permissions: "8",
  });
  expect(url!.searchParams.get("guild_id")).toBe(g);
  expect(
    (
      await form("token", {
        grant_type: "authorization_code",
        code: url!.searchParams.get("code")!,
        redirect_uri: BACK,
      })
    ).body,
  ).toMatchObject({ scope: "identify", guild: { id: g } });
  const hook = await login("webhook.incoming", { user_id: you, channel_id: s.channelId });
  expect(
    (
      await fetch(`${s.url}/api/v10/webhooks/${hook.webhook.id}/${hook.webhook.token}`, {
        method: "POST",
        body: JSON.stringify({ content: "from hook" }),
        headers: { "content-type": "application/json" },
      })
    ).status,
  ).toBe(204);
});

test("a bot adds a person with that person's token", async () => {
  const eve = s.world.createUser("eve").id;
  const t = await login("identify guilds.join", { user_id: eve });
  const weak = await login("identify", { user_id: eve });
  const path = `/guilds/${g}/members/${eve}`;
  expect((await s.api("PUT", path, { access_token: "made-up" })).body.code).toBe(50025);
  expect((await s.api("PUT", path, { access_token: weak.access_token })).body.code).toBe(50026);
  expect(
    (
      await s.api("PUT", `/guilds/${g}/members/${s.world.createUser("dan").id}`, {
        access_token: t.access_token,
      })
    ).body.code,
  ).toBe(50025);
  const m = await s.api("PUT", path, { access_token: t.access_token, nick: "Evie" });
  expect([m.status, m.body.nick]).toEqual([201, "Evie"]);
  expect((await s.api("PUT", path, { access_token: t.access_token })).status).toBe(204);
  expect(JSON.stringify(s.log.entries)).not.toContain(t.access_token);
});

test("linked roles follow the data that the bot stores", async () => {
  const meta = [
    { type: 2, key: "wins", name: "Wins", description: "At least" },
    { type: 7, key: "pro", name: "Pro", description: "Is pro" },
    { type: 5, key: "since", name: "Since", description: "Days ago" },
  ];
  expect(
    (await s.api("PUT", `/applications/${BOT}/role-connections/metadata`, meta)).body,
  ).toHaveLength(3);
  expect((await s.api("GET", `/applications/${BOT}/role-connections/metadata`)).body[0].key).toBe(
    "wins",
  );
  expect(
    (
      await s.api("PUT", `/applications/${BOT}/role-connections/metadata`, [
        { ...meta[0], key: "Bad Key" },
      ])
    ).status,
  ).toBe(400);
  expect(
    (await s.api("PUT", `/applications/${BOT}/role-connections/metadata`, Array(6).fill(meta[0])))
      .status,
  ).toBe(400);
  const role = s.world.createRole(g, "Winner").id;
  expect(
    (
      await control("role/links", {
        guild_id: g,
        role_id: role,
        app_id: BOT,
        rules: [
          { key: "wins", value: 10 },
          { key: "pro", value: 1 },
          { key: "since", value: 30 },
        ],
      })
    ).body.tags,
  ).toEqual({ guild_connections: null });
  const t = await login("role_connections.write identify");
  const path = `/users/@me/applications/${BOT}/role-connection`;
  const has = () => s.world.member(g, bob)!.roles.includes(role);
  expect((await as(t.access_token, "GET", path)).body).toEqual({
    platform_username: null,
    metadata: {},
  });
  const old = new Date(Date.now() - 40 * 86400_000).toISOString();
  expect(
    (
      await as(t.access_token, "PUT", path, {
        platform_name: "Game",
        platform_username: "bobby",
        metadata: { wins: 9, pro: 1, since: old },
      })
    ).body.metadata,
  ).toEqual({ wins: "9", pro: "1", since: old });
  expect(has()).toBe(false);
  await as(t.access_token, "PUT", path, { metadata: { wins: 12, pro: 1, since: old } });
  expect(has()).toBe(true);
  await as(t.access_token, "PUT", path, { metadata: { wins: 12, pro: 0, since: old } });
  expect(has()).toBe(false);
  await as(t.access_token, "PUT", path, { metadata: { wins: 12, pro: 1, since: old } });
  await as(t.access_token, "DELETE", path);
  expect(has()).toBe(false);
  expect((await as(t.access_token, "PUT", path, { metadata: { other: 1 } })).status).toBe(400);
});

test("an invite for chosen people", async () => {
  const code = (await s.api("POST", `/channels/${s.channelId}/invites`, { unique: true })).body
    .code;
  const base = `/invites/${code}/target-users`;
  const file = async (text: string) => {
    const f = new FormData();
    f.set("target_users_file", new File([text], "users.csv", { type: "text/csv" }));
    return fetch(`${s.url}/api/v10${base}`, {
      method: "PUT",
      body: f,
      headers: { authorization: `Bot ${TOKEN}` },
    });
  };
  const ann = s.world.createUser("ann").id;
  const ben = s.world.createUser("ben").id;
  const cy = s.world.createUser("cy").id;
  expect((await file(`user_id\n${ann}\n`)).status).toBe(204);
  expect((await s.api("GET", `${base}/job-status`)).body).toMatchObject({
    status: 2,
    total_users: 1,
    processed_users: 1,
  });
  expect((await file("user_id\nabc\n")).status).toBe(400);
  expect((await s.api("PUT", `${base}/${ben}`)).status).toBe(204);
  expect((await s.api("POST", `${base}/bulk-add`, { user_ids: [cy] })).status).toBe(204);
  expect((await s.api("POST", `${base}/bulk-delete`, { user_ids: [ann] })).status).toBe(204);
  expect((await s.api("DELETE", `${base}/${cy}`)).status).toBe(204);
  expect(
    await (
      await fetch(`${s.url}/api/v10${base}`, { headers: { authorization: `Bot ${TOKEN}` } })
    ).text(),
  ).toBe(`user_id\n${ben}\n`);
  expect((await control("join", { invite: code, user_id: ann })).body.code).toBe(10006);
  expect((await control("join", { invite: code, user_id: ben })).status).toBe(200);
  expect((await fetch(`${s.url}/sandcord/as/${ann}/invites/${code}`)).status).toBe(404);
  expect((await fetch(`${s.url}/sandcord/as/${alice}${base}`)).status).toBe(403);
});

test("libraries that write @me as %40me get the same answer", async () => {
  const t = await login("identify guilds");
  const get = (path: string) =>
    fetch(`${s.url}/api${path}`, { headers: { authorization: `Bearer ${t.access_token}` } });
  expect(await (await get("/users/%40me")).json()).toMatchObject({ id: bob });
  expect((await get("/users/%40me/guilds")).status).toBe(200);
  const bot = await fetch(`${s.url}/api/v10/users/%40me/guilds`, {
    headers: { authorization: `Bot ${TOKEN}` },
  });
  expect(await bot.json()).toBeArray();
});
test("login tokens have no rate limit headers, as in Discord", async () => {
  const r = await fetch(`${s.url}/api/v10/oauth2/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "identify" }),
    headers: basic,
  });
  expect(r.status).toBe(200);
  expect(r.headers.get("x-ratelimit-bucket")).toBeNull();
});
test("the server list of the old API has a number and permissions_new", async () => {
  const t = await login("guilds", { user_id: you });
  const get = async (path: string) =>
    (
      (await (
        await fetch(`${s.url}/api${path}/users/@me/guilds`, {
          headers: { authorization: `Bearer ${t.access_token}` },
        })
      ).json()) as any
    )[0];
  const now = await get("/v10");
  expect(now.permissions).toBeString();
  expect(now.permissions_new).toBeUndefined();
  // An address with no version is version 6. Its number holds only the first 31 rights, so it fits a 32-bit column.
  for (const path of ["", "/v6"]) {
    expect(await get(path)).toMatchObject({
      permissions: Number(BigInt(now.permissions) & 0x7fffffffn),
      permissions_new: now.permissions,
    });
  }
});

test("the developer page saves what the app says about itself, and a short invite link uses its default rights", async () => {
  const save = (more: object) => control("app/settings", { app_id: BOT, ...more });
  await save({
    description: "Helps",
    tags: ["fun", " fun ", "", "mod"],
    install_params: { scopes: ["bot"], permissions: "8" },
  });
  const bot = ((await (await fetch(`${s.url}/sandcord/state`)).json()) as any).bots.find(
    (b: any) => b.id === BOT,
  );
  expect(bot).toMatchObject({
    description: "Helps",
    tags: ["fun", "mod"],
    install_params: { scopes: ["bot"], permissions: "8" },
  });
  const short = (await control("oauth2/authorize", { check: true, user_id: you, client_id: BOT }))
    .body;
  expect([short.scopes, short.permissions]).toEqual([["bot"], "8"]);
  // The address wins over the default.
  const own = (
    await control("oauth2/authorize", {
      check: true,
      user_id: you,
      client_id: BOT,
      scope: "bot applications.commands",
      permissions: "2048",
    })
  ).body;
  expect([own.scopes, own.permissions]).toEqual([["bot", "applications.commands"], "2048"]);
  expect((await save({ description: "x".repeat(401) })).status).toBe(400);
  expect((await save({ install_params: { scopes: ["nonsense"], permissions: "0" } })).status).toBe(
    400,
  );
  await save({ install_params: null });
  expect(
    (await control("oauth2/authorize", { check: true, user_id: you, client_id: BOT })).body.scopes,
  ).toEqual(["bot", "applications.commands"]);
});
