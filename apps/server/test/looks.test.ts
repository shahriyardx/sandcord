// Names and pictures of made-up people.
import { expect, test } from "bun:test";
import { faces, newLook } from "../src/looks.ts";
import { setup } from "./helpers.ts";

test("names look real, fit Discord's rules and never repeat", () => {
  const taken = new Set<string>();
  const all = Array.from({ length: 5000 }, () => newLook(taken));
  expect(new Set(all.map((x) => x.username)).size).toBe(5000);
  for (const x of all) {
    expect(x.username).toMatch(/^(?!.*\.\.)[a-z0-9._]{2,32}$/);
    if (x.global_name !== null) {
      expect(x.global_name.length).toBeWithin(1, 33);
    }
  }
  expect(all.filter((x) => x.global_name).length).toBeWithin(3000, 4800);
  expect(all.filter((x) => x.avatar).length).toBeWithin(3800, 4800); // Some people have no picture, as in real life.
});

test("a filled server has these people, and a bot can load their pictures", async () => {
  const s = setup();
  try {
    s.world.populate(s.guildId, 40);
    const people = s.world
      .membersOf(s.guildId)
      .map((m) => s.world.users.get(m.user_id)!)
      .filter((u) => u.avatar);
    expect(people.length).toBeGreaterThan(20);
    for (const u of people.slice(0, 5)) {
      const r = await fetch(`${s.url}/cdn/avatars/${u.id}/${u.avatar}.png?size=128`);
      expect([
        r.status,
        r.headers.get("content-type"),
        Buffer.from(await r.arrayBuffer())
          .subarray(1, 4)
          .toString(),
      ]).toEqual([200, "image/png", "PNG"]);
    }
    expect(faces.size).toBeGreaterThan(100);
  } finally {
    await s.stop();
  }
});

test("one person gets a new random look, and bots hear about it", async () => {
  const s = setup();
  const bob = s.userId("bob");
  const seen: string[] = [];
  s.world.onEvent((e) => seen.push(e.t));
  try {
    const r = await fetch(`${s.url}/sandcord/look`, {
      method: "POST",
      body: JSON.stringify({ user_id: bob }),
    });
    expect(r.status).toBe(200);
    expect(s.world.users.get(bob)!.username).not.toBe("bob");
    expect(s.world.users.get(bob)!.avatar).toMatch(/^[0-9a-f]{32}$/);
    expect(seen).toContain("GUILD_MEMBER_UPDATE");
  } finally {
    await s.stop();
  }
});

test("a person that you name yourself keeps the name and gets a picture", async () => {
  const s = setup();
  const post = (path: string, body: object) =>
    fetch(`${s.url}/sandcord/${path}`, { method: "POST", body: JSON.stringify(body) });
  try {
    expect((await post("user", { username: "sam" })).status).toBe(200);
    expect((await post("join", { guild_id: s.guildId, username: "kim" })).status).toBe(200);
    expect((await post("join-request", { guild_id: s.guildId, username: "lee" })).status).toBe(200);
    for (const name of ["sam", "kim", "lee"]) {
      expect([name, s.world.users.get(s.userId(name))!.avatar]).toEqual([
        name,
        expect.stringMatching(/^[0-9a-f]{32}$/),
      ]);
    }
  } finally {
    await s.stop();
  }
});

test("a new server gets an icon that bots can load, and the icon can still go away", async () => {
  const s = setup();
  try {
    const r = await fetch(`${s.url}/sandcord/guild`, {
      method: "POST",
      body: JSON.stringify({ name: "Club", owner_id: s.userId("bob") }),
    });
    const g = (await r.json()) as any;
    expect(g.icon).toMatch(/^[0-9a-f]{32}$/);
    const img = await fetch(`${s.url}/cdn/icons/${g.id}/${g.icon}.png?size=128`);
    expect([img.status, img.headers.get("content-type")]).toEqual([200, "image/png"]);
    await fetch(`${s.url}/sandcord/as/system/guilds/${g.id}`, {
      method: "PATCH",
      body: '{"icon":null}',
      headers: { "content-type": "application/json" },
    });
    expect(s.world.guilds.get(g.id)!.icon ?? null).toBeNull();
  } finally {
    await s.stop();
  }
});
test("the first people have a picture, and a person can get another one and keep the name", async () => {
  const s = setup();
  const u = () => s.world.users.get(s.userId("you"))!;
  const first = u().avatar;
  expect([...s.world.users.values()].filter((x) => !x.bot && !x.avatar)).toEqual([]);
  expect((await fetch(`${s.url}/cdn/avatars/${u().id}/${first}.png`)).status).toBe(200);
  const seen = new Set([first]);
  for (let i = 0; i < 12; i++) {
    await fetch(`${s.url}/sandcord/face`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ user_id: u().id }),
    });
    seen.add(u().avatar);
  }
  expect(seen.size).toBeGreaterThan(3);
  expect(u().username).toBe("you");
  await s.stop();
});

test("each new bot has a picture, from the page and from a token", async () => {
  const s = setup();
  const made = (await (
    await fetch(`${s.url}/sandcord/app`, {
      method: "POST",
      body: JSON.stringify({ name: "Testing" }),
    })
  ).json()) as { id: string };
  for (const id of [made.id, s.world.ensureApp("222222222222222222").id]) {
    const { avatar } = s.world.users.get(id)!;
    expect(avatar).toMatch(/^[0-9a-f]{32}$/);
    expect((await fetch(`${s.url}/cdn/avatars/${id}/${avatar}.png`)).status).toBe(200);
  }
  await s.stop();
});

test("random people have a random status, people with a name are online, and a status stays after a restart", async () => {
  const s = setup();
  try {
    s.world.populate(s.guildId, 200);
    const status = (id: string) => s.world.presence(id).status;
    const made = s.world
      .membersOf(s.guildId)
      .slice(-200)
      .map((m) => status(m.user_id));
    expect(new Set(made)).toEqual(new Set(["online", "idle", "dnd", "offline"]));
    const alice = s.userId("alice");
    expect(status(alice)).toBe("online");
    s.world.setPresence(alice, { status: "idle" });
    // A restart forgets the live state.
    s.world.presences.clear();
    expect(status(alice)).toBe("idle");
    // A status with an end does not stay.
    s.world.setPresence(alice, { status: "dnd", minutes: 5 });
    s.world.presences.clear();
    expect(status(alice)).toBe("idle");
    s.world.randomLook(alice);
    expect(status(alice)).toBe("idle");
  } finally {
    await s.stop();
  }
});
