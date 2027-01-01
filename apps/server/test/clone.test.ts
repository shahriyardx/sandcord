// Copies a server from Discord. A second sandcord plays the part of Discord.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { command } from "../src/client.ts";
import { P } from "../src/permissions.ts";
import { startServer } from "../src/server.ts";
import * as wire from "../src/wire.ts";
import { SYSTEM } from "../src/world.ts";
import { BOT, Client, setup, TOKEN } from "./helpers.ts";

let real: ReturnType<typeof setup>;
let here: ReturnType<typeof setup>;
const env = (values: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
};
beforeEach(async () => {
  real = setup();
  here = setup();
  await real.api("GET", "/users/@me");
  env({ DISCORD_TOKEN: TOKEN, SANDCORD_DISCORD_URL: real.url });
});
afterEach(() => {
  env({ DISCORD_TOKEN: undefined, SANDCORD_DISCORD_URL: undefined });
  real.stop();
  here.stop();
});
const clone = async (words: string[], flags = {}) => {
  let text = "";
  await command("clone", words, { url: here.url, ...flags }, (t) => {
    text += t;
  });
  return text;
};
/** Discord leaves out the channels that a bot cannot see. An administrator sees all. */
const see = (all: boolean) => {
  const r = real.world.rolesOf(real.guildId).find((x) => x.bot_id === BOT)!;
  real.world.roles.set(r.id, {
    ...r,
    permissions: (all ? P.ADMINISTRATOR : P.VIEW_CHANNEL).toString(),
  });
};

test("a clone has the same roles, channels, members and permissions, with the same ids", async () => {
  const w = real.world;
  const g = real.guildId;
  const alice = real.userId("alice");
  const bob = real.userId("bob");
  const secret = w.createChannel(g, "secret", {
    overwrites: [
      { id: g, type: 0, allow: "0", deny: P.VIEW_CHANNEL.toString() },
      { id: bob, type: 1, allow: P.VIEW_CHANNEL.toString(), deny: "0" },
    ],
  });
  w.createChannel(g, "help", {
    type: 15,
    topic: "Ask here",
    available_tags: [
      {
        id: "123456789012345678",
        name: "bug",
        moderated: false,
        emoji_id: "123456789012345679",
        emoji_name: null,
      },
    ],
  });
  see(true);
  w.members.set(`${g}:${bob}`, { ...w.member(g, bob)!, nick: "Bobby" });
  w.boost(g, bob, 3);
  w.editGuild(SYSTEM, g, { name: "My real server", verification_level: 2 });

  const said = await clone([g]);
  expect(said).toContain("My real server");
  // The person at the window is not in the copy, so the command says who is.
  expect(said).toContain("Switch Accounts");

  const c = here.world;
  const plain = (list: any[]) => list.sort((a, b) => a.id.localeCompare(b.id));
  expect(c.guilds.get(g)).toMatchObject({
    name: "My real server",
    owner_id: w.guilds.get(g)!.owner_id,
    system_channel_id: real.channelId,
  });
  expect(c.settings(c.guilds.get(g)!)).toEqual(w.settings(w.guilds.get(g)!));
  expect(plain(c.rolesOf(g).map(wire.role))).toEqual(plain(w.rolesOf(g).map(wire.role)));
  expect(
    c
      .channelsOf(g)
      .map((x) => x.id)
      .sort(),
  ).toEqual(
    w
      .channelsOf(g)
      .map((x) => x.id)
      .sort(),
  );
  expect(c.channels.get(secret.id)!.overwrites).toEqual(secret.overwrites);
  // The picture of an own emoji does not come along, so the tag has none.
  expect(c.channelsOf(g).find((x) => x.name === "help")).toMatchObject({
    type: 15,
    topic: "Ask here",
    available_tags: [{ id: "123456789012345678", name: "bug", emoji_id: null }],
  });
  expect(
    c
      .membersOf(g)
      .map((m) => [m.user_id, m.nick, m.joined_at, m.roles.toSorted()])
      .sort(),
  ).toEqual(
    w
      .membersOf(g)
      .map((m) => [m.user_id, m.nick, m.joined_at, m.roles.toSorted()])
      .sort(),
  );
  expect(c.boosts(g)).toBe(3);
  for (const m of w.membersOf(g)) {
    for (const x of w.channelsOf(g)) {
      expect(c.permissions(m.user_id, g, c.channels.get(x.id))).toBe(
        w.permissions(m.user_id, g, x),
      );
    }
  }
  expect(c.users.get(alice)!.username).toBe("alice");
  expect(c.users.get(alice)!.avatar).not.toBeNull();
});
test("it warns when the bot may not see all channels", async () => {
  see(false);
  expect(await clone([real.guildId])).toContain("Administrator");
  see(true);
  expect(await clone([real.guildId], { replace: true })).not.toContain("Administrator");
});
test("the bot works in the clone with its real token, and hears about it at once", async () => {
  await here.api("GET", "/users/@me");
  const bot = await new Client(here.url).login(1);
  await bot.event("READY");
  await clone([real.guildId]);
  await bot.wait((p) => p.t === "GUILD_CREATE" && p.d.id === real.guildId);
  expect((await here.api("GET", `/guilds/${real.guildId}/channels`)).body.length).toBe(
    real.world.channelsOf(real.guildId).length,
  );
  bot.ws.close();
});
test("all members come along, also more than one page of them", async () => {
  real.world.populate(real.guildId, 1200);
  await clone([real.guildId]);
  expect(here.world.membersOf(real.guildId).length).toBe(real.world.membersOf(real.guildId).length);
}, 20_000);
test("a second clone needs --replace, and then it is fresh", async () => {
  await clone([real.guildId]);
  here.world.createChannel(real.guildId, "my-test");
  await expect(clone([real.guildId])).rejects.toThrow("--replace");
  await clone([real.guildId], { replace: true });
  expect(here.world.channelsOf(real.guildId).some((c) => c.name === "my-test")).toBe(false);
  expect(here.world.guilds.size).toBe(2);
});
test("without an id it shows the servers of the bot, and a name works too", async () => {
  expect(await clone([])).toContain(real.guildId);
  await clone(["test server"]);
  expect(here.world.guilds.has(real.guildId)).toBe(true);
});
test("mistakes say what to do", async () => {
  await expect(clone(["123456789012345678"])).rejects.toThrow("not in this server");
  env({ DISCORD_TOKEN: "wrong" });
  await expect(clone([real.guildId])).rejects.toThrow("token");
  env({ DISCORD_TOKEN: undefined });
  await expect(clone([real.guildId])).rejects.toThrow("DISCORD_TOKEN");
});
test("a list of members that the bot may not read names the switch in the developer page", async () => {
  await fetch(`${real.url}/sandcord/fault`, {
    method: "POST",
    body: JSON.stringify({ status: 403, code: 50001, path: "/guilds/*/members" }),
  });
  await expect(clone([real.guildId])).rejects.toThrow("Server Members Intent");
});
test("when Discord says wait, it waits", async () => {
  await fetch(`${real.url}/sandcord/fault`, {
    method: "POST",
    body: JSON.stringify({ status: 429, retry_after: 0.1, path: "/guilds/*/channels", times: 1 }),
  });
  await clone([real.guildId]);
  expect(here.world.guilds.has(real.guildId)).toBe(true);
});
test("a broken copy changes nothing", async () => {
  const send = (body: unknown) =>
    fetch(`${here.url}/sandcord/clone`, { method: "POST", body: JSON.stringify(body) }).then(
      (r) => r.status,
    );
  const guild = { id: here.guildId, name: "x", owner_id: here.userId("alice"), roles: [] };
  expect(await send({})).toBe(400);
  expect(await send({ guild, channels: [], members: [], replace: true })).toBe(400); // The owner is not in the list.
  expect(await send({ guild, channels: [{ id: "a" }], members: [null], replace: true })).toBe(400);
  expect(here.world.guilds.get(here.guildId)!.name).toBe("Test Server");
});

// ---- The window: sandcord itself reads from Discord ----
const ask = async (path: string, body: object = {}) => {
  const r = await fetch(`${here.url}/sandcord/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
};
test("the window asks for the token only when none is set", async () => {
  expect((await ask("clone/servers")).body.servers).toEqual([
    { id: real.guildId, name: "Test Server", here: false },
  ]);
  env({ DISCORD_TOKEN: undefined });
  expect((await ask("clone/servers")).body).toEqual({ needs_token: true });
  expect((await ask("clone", { server_id: real.guildId })).status).toBe(400);
  // "Bot " in front is a usual mistake. A typed token goes before the one that is set.
  env({ DISCORD_TOKEN: "wrong" });
  expect((await ask("clone/servers", { token: ` Bot ${TOKEN} ` })).body.servers.length).toBe(1);
});
test("the window makes a copy, and says who to be and if channels can be missing", async () => {
  env({ DISCORD_TOKEN: undefined });
  see(false);
  const made = await ask("clone", { token: TOKEN, server_id: real.guildId });
  expect(made.body).toMatchObject({
    id: real.guildId,
    name: "Test Server",
    person: real.world.guilds.get(real.guildId)!.owner_id,
    members: real.world.membersOf(real.guildId).length,
    sees_all: false,
  });
  expect((await ask("clone/servers", { token: TOKEN })).body.servers[0].here).toBe(true);
  expect((await ask("clone", { token: TOKEN, server_id: real.guildId })).status).toBe(400);
  expect(
    (await ask("clone", { token: TOKEN, server_id: real.guildId, replace: true })).status,
  ).toBe(200);
  expect(
    JSON.stringify([here.log.entries, await (await fetch(`${here.url}/sandcord/state`)).json()]),
  ).not.toContain(TOKEN);
});
test("the window shows what is wrong, and a slow Discord does not cut the line", async () => {
  const no = await ask("clone/servers", { token: "wrong" });
  expect(no.status).toBe(400);
  expect(no.body.message).toContain("does not know this token");
  await fetch(`${real.url}/sandcord/fault`, {
    method: "POST",
    body: JSON.stringify({ status: 429, retry_after: 12, path: "/guilds/*/channels", times: 1 }),
  });
  expect((await ask("clone", { server_id: real.guildId })).status).toBe(200);
}, 30_000);
test("with a password, a guest cannot use the DISCORD_TOKEN of the owner", async () => {
  const shared = startServer({ port: 0, password: "pw" });
  const send = async (path: string, body: object) => {
    const r = await fetch(`${shared.url}/sandcord/${path}`, {
      method: "POST",
      headers: { authorization: `Basic ${btoa("sandcord:pw")}` },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
  try {
    expect((await send("clone/servers", {})).body).toEqual({ needs_token: true });
    expect((await send("clone", { server_id: real.guildId })).status).toBe(400);
    expect((await send("clone/servers", { token: TOKEN })).body.servers.length).toBe(1);
  } finally {
    shared.stop();
  }
});
