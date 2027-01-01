// Voice with sound, the soundboard and stage channels.
import { afterAll, beforeAll, expect, test } from "bun:test";
import crypto from "node:crypto";
import { P } from "../src/permissions.ts";
import { startServer } from "../src/server.ts";
import { open, seal } from "../src/voice.ts";
import { BOT, Client, setup } from "./helpers.ts";
import { check } from "./spec.ts";

let s: ReturnType<typeof setup>;
let g: string;
let ch: string;
let you: string;
let bob: string;
let alice: string;
let voice: string;
let stage: string;
beforeAll(async () => {
  s = setup();
  g = s.guildId;
  ch = s.channelId;
  s.world.ensureApp(BOT);
  you = s.world.guilds.get(g)!.owner_id;
  bob = s.userId("bob");
  alice = s.userId("alice");
  voice = s.world.channelsOf(g).find((c) => c.type === 2)!.id;
  stage = s.world.createChannel(g, "Stage", { type: 13 }).id;
});
afterAll(() => s.stop());

async function as(who: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${s.url}/sandcord/as/${who}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
  const text = await r.text();
  const json = text ? JSON.parse(text) : null;
  if (r.ok) {
    expect(check(method, path, r.status, json)).toEqual([]);
  }
  return { status: r.status, body: json };
}
const say = (path: string, body: object) =>
  fetch(`${s.url}/sandcord/${path}`, { method: "POST", body: JSON.stringify(body) }).then(
    async (r) => ({ status: r.status, body: (await r.json()) as any }),
  );
const put = (user_id: string, channel_id: string | null, more: object = {}) =>
  say("voice", { user_id, guild_id: g, channel_id, ...more });
const OGG = `data:audio/ogg;base64,${Buffer.from("OggS\0 not really a sound").toString("base64")}`;

test("soundboard: make, list, change, play and delete a sound", async () => {
  const bot = await new Client(s.url).login((1 << 0) | (1 << 3) | (1 << 7));
  await bot.event("GUILD_CREATE");
  const base = `/guilds/${g}/soundboard-sounds`;
  expect((await as(bob, "POST", base, { name: "no", sound: OGG })).body.code).toBe(50013);
  expect(
    (await as(you, "POST", base, { name: "png", sound: "data:image/png;base64,AAAA" })).status,
  ).toBe(400);
  const made = await as(you, "POST", base, {
    name: "Yay",
    sound: OGG,
    volume: 0.5,
    emoji_name: "🎉",
  });
  expect(made).toMatchObject({
    status: 201,
    body: {
      name: "Yay",
      volume: 0.5,
      emoji_name: "🎉",
      guild_id: g,
      available: true,
      user: { id: you },
    },
  });
  const id = made.body.sound_id;
  expect((await bot.event("GUILD_SOUNDBOARD_SOUND_CREATE")).d).toMatchObject({
    sound_id: id,
    guild_id: g,
  });
  expect((await as(you, "GET", base)).body.items).toHaveLength(1);
  expect((await fetch(`${s.url}/cdn/soundboard-sounds/${id}`)).headers.get("content-type")).toBe(
    "audio/ogg",
  );
  expect((await as(you, "PATCH", `${base}/${id}`, { name: "Yes" })).body.name).toBe("Yes");
  await bot.event("GUILD_SOUNDBOARD_SOUND_UPDATE");

  // Only a person in the channel can play it, and only a bot in the channel hears about it.
  const play = (who: string) =>
    as(who, "POST", `/channels/${voice}/send-soundboard-sound`, { sound_id: id });
  expect((await play(bob)).status).toBe(400);
  await put(bob, voice);
  expect((await play(bob)).status).toBe(204);
  s.world.setVoice(BOT, g, { channel_id: voice });
  await put(bob, voice, { self_mute: true });
  expect((await play(bob)).status).toBe(400);
  await put(bob, voice, { self_mute: false });
  expect((await play(bob)).status).toBe(204);
  await bot.event("VOICE_CHANNEL_EFFECT_SEND");
  const heard = bot.got.filter((p) => p.t === "VOICE_CHANNEL_EFFECT_SEND");
  expect(heard).toHaveLength(1);
  expect(heard[0].d).toMatchObject({
    channel_id: voice,
    guild_id: g,
    user_id: bob,
    sound_id: id,
    sound_volume: 0.5,
    emoji: { id: null, name: "🎉" },
  });
  expect((await say("voice/effect", { user_id: bob, guild_id: g, emoji: "👏" })).status).toBe(200);
  expect(
    (await bot.wait((p) => p.t === "VOICE_CHANNEL_EFFECT_SEND" && p.d.emoji?.name === "👏")).d,
  ).toMatchObject({ animation_type: 1 });

  // The bot asks for all sounds.
  bot.send(31, { guild_ids: [g, "123456789012345678"] });
  expect((await bot.event("SOUNDBOARD_SOUNDS")).d).toMatchObject({
    guild_id: g,
    soundboard_sounds: [{ sound_id: id }],
  });

  expect((await as(you, "DELETE", `${base}/${id}`)).status).toBe(204);
  expect((await bot.event("GUILD_SOUNDBOARD_SOUND_DELETE")).d).toEqual({
    sound_id: id,
    guild_id: g,
  });
  const standard = (await as(you, "GET", "/soundboard-default-sounds")).body;
  expect(standard.length).toBeGreaterThan(2);
  const sound = await fetch(`${s.url}/cdn/soundboard-sounds/${standard[0].sound_id}`);
  expect(sound.headers.get("content-type")).toStartWith("audio/");
  expect((await sound.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  expect(
    (
      await as(bob, "POST", `/channels/${voice}/send-soundboard-sound`, {
        sound_id: standard[0].sound_id,
      })
    ).status,
  ).toBe(204);
  s.world.setVoice(BOT, g, { channel_id: null });
  await put(bob, null);
  bot.ws.close();
});

test("a voice channel tells when its session starts and ends", async () => {
  const bot = await new Client(s.url).login(1);
  await bot.event("GUILD_CREATE");
  await put(bob, voice);
  const start = (await bot.event("VOICE_CHANNEL_START_TIME_UPDATE")).d;
  expect(start).toMatchObject({ id: voice, guild_id: g });
  expect(Math.abs(start.voice_start_time - Date.now() / 1000)).toBeLessThan(5);
  await put(alice, voice);
  await as("system", "PUT", `/channels/${voice}/voice-status`, { status: "Chess" });
  bot.send(43, { guild_id: g, fields: ["status", "voice_start_time"] });
  expect((await bot.event("CHANNEL_INFO")).d).toEqual({
    guild_id: g,
    channels: [{ id: voice, status: "Chess", voice_start_time: start.voice_start_time }],
  });
  await put(bob, null);
  await put(alice, null);
  await bot.wait((p) => p.t === "VOICE_CHANNEL_START_TIME_UPDATE" && p.d.voice_start_time === null);
  expect(bot.got.filter((p) => p.t === "VOICE_CHANNEL_START_TIME_UPDATE")).toHaveLength(2);
  bot.ws.close();
});

test("stage: start, listen, ask to speak, speak, end", async () => {
  const bot = await new Client(s.url).login((1 << 0) | (1 << 7));
  await bot.event("GUILD_CREATE");
  const state = async (who: string) =>
    (await as("system", "GET", `/guilds/${g}/voice-states/${who}`)).body;
  const right = (who: string, target: string, body: object) =>
    as(who, "PATCH", `/guilds/${g}/voice-states/${target}`, body);
  await put(bob, stage);
  expect(await state(bob)).toMatchObject({ suppress: true, request_to_speak_timestamp: null });

  expect(
    (await as(bob, "POST", "/stage-instances", { channel_id: stage, topic: "x" })).body.code,
  ).toBe(50013);
  expect(
    (await as(you, "POST", "/stage-instances", { channel_id: voice, topic: "x" })).status,
  ).toBe(400);
  const made = await as(you, "POST", "/stage-instances", { channel_id: stage, topic: "Bots" });
  expect(made.body).toMatchObject({
    channel_id: stage,
    guild_id: g,
    topic: "Bots",
    privacy_level: 2,
    guild_scheduled_event_id: null,
  });
  expect((await bot.event("STAGE_INSTANCE_CREATE")).d.id).toBe(made.body.id);
  expect(
    (await as(you, "POST", "/stage-instances", { channel_id: stage, topic: "x" })).body.code,
  ).toBe(150006);
  expect((await as(you, "GET", `/stage-instances/${stage}`)).body.topic).toBe("Bots");

  const zed = s.world.createUser("zed").id;
  s.world.join(g, zed);
  // Bob asks. Bob cannot make himself a speaker. The owner can.
  const now = new Date().toISOString();
  expect((await right(bob, "@me", { channel_id: stage, suppress: false })).body.code).toBe(50013);
  expect((await right(bob, "@me", { channel_id: voice, suppress: true })).status).toBe(400);
  expect(
    (await right(bob, "@me", { channel_id: stage, request_to_speak_timestamp: now })).status,
  ).toBe(204);
  expect(Date.parse((await state(bob)).request_to_speak_timestamp)).toBe(Date.parse(now));
  expect((await right(zed, bob, { channel_id: stage, suppress: false })).body.code).toBe(50013);
  expect((await right(you, bob, { channel_id: stage, suppress: false })).status).toBe(204);
  // That is an invitation. Bob says yes when he takes his request away.
  expect(await state(bob)).toMatchObject({
    suppress: false,
    request_to_speak_timestamp: expect.any(String),
  });
  await right(bob, "@me", { channel_id: stage, request_to_speak_timestamp: null });
  expect(await state(bob)).toMatchObject({ suppress: false, request_to_speak_timestamp: null });
  await bot.wait(
    (p) => p.t === "VOICE_STATE_UPDATE" && p.d.user_id === bob && p.d.suppress === false,
  );
  await right(you, bob, { suppress: true });
  expect(await state(bob)).toMatchObject({ suppress: true, request_to_speak_timestamp: null });

  expect((await as(you, "PATCH", `/stage-instances/${stage}`, { topic: "Tea" })).body.topic).toBe(
    "Tea",
  );
  expect((await bot.event("STAGE_INSTANCE_UPDATE")).d.topic).toBe("Tea");
  expect((await as(you, "DELETE", `/stage-instances/${stage}`)).status).toBe(204);
  await bot.event("STAGE_INSTANCE_DELETE");
  expect((await as(you, "GET", `/stage-instances/${stage}`)).body.code).toBe(10067);
  expect(
    s.world
      .history(null, stage)
      .map((m) => m.type)
      .sort(),
  ).toEqual([27, 28, 29, 31]);
  await put(bob, null);
  bot.ws.close();
});

test("a stage with no speaker closes after some minutes, and its event ends", async () => {
  const start = new Date(Date.now() + 3600_000).toISOString();
  const e = (
    await as(you, "POST", `/guilds/${g}/scheduled-events`, {
      name: "Talk",
      privacy_level: 2,
      entity_type: 1,
      channel_id: stage,
      scheduled_start_time: start,
    })
  ).body;
  const made = (
    await as(you, "POST", "/stage-instances", {
      channel_id: stage,
      topic: "Talk",
      guild_scheduled_event_id: e.id,
    })
  ).body;
  expect((await as(you, "GET", `/guilds/${g}/scheduled-events/${e.id}`)).body).toMatchObject({
    status: 2,
    entity_id: made.id,
  });
  s.world.tick(Date.now() + 60_000);
  expect((await as(you, "GET", `/stage-instances/${stage}`)).status).toBe(200);
  s.world.tick(Date.now() + 10 * 60_000);
  expect((await as(you, "GET", `/stage-instances/${stage}`)).status).toBe(404);
  expect(s.world.events.get(e.id)?.status).toBe(3);
});

test("a changed sound packet is not good", () => {
  const key = Buffer.from([...Array(32).keys()]);
  for (const mode of ["aead_aes256_gcm_rtpsize", "aead_xchacha20_poly1305_rtpsize"] as const) {
    const head = Buffer.from("8078000100000000deadbeef", "hex");
    const box = seal(mode, key, head, Buffer.from("hello"), 7);
    expect(open(mode, key, box)!.toString()).toBe("hello");
    box[14]! ^= 1;
    expect(open(mode, key, box)).toBeNull();
  }
});

/** A small voice client. It does what a voice library does. */
async function voiceBot(
  bot: Client,
  mode: "aead_aes256_gcm_rtpsize" | "aead_xchacha20_poly1305_rtpsize",
  dave = 1,
) {
  bot.got.length = 0;
  bot.send(4, { guild_id: g, channel_id: voice, self_mute: false, self_deaf: false });
  const state = (await bot.wait((p) => p.t === "VOICE_STATE_UPDATE" && p.d.user_id === BOT)).d;
  const server = (await bot.event("VOICE_SERVER_UPDATE")).d;
  const got: any[] = [];
  const ws = new WebSocket(`ws://${server.endpoint}?v=8`);
  const closed = new Promise<number>((f) => {
    ws.onclose = (e) => f(e.code);
  });
  ws.onmessage = (e) => got.push(JSON.parse(e.data));
  const wait = async (op: number) => {
    for (let i = 0; i < 60; i++) {
      const hit = got.find((p) => p.op === op);
      if (hit) {
        return hit.d;
      }
      await Bun.sleep(20);
    }
    throw new Error(`no op ${op}: ${JSON.stringify(got)}`);
  };
  const send = (op: number, d: unknown) => ws.send(JSON.stringify({ op, d }));
  expect(await wait(8)).toMatchObject({ v: 8 });
  send(0, {
    server_id: g,
    user_id: BOT,
    session_id: state.session_id,
    token: server.token,
    max_dave_protocol_version: dave,
  });
  if (!dave) {
    return { closed } as never;
  }
  const ready = await wait(2);
  const packets: Buffer[] = [];
  const udp = await Bun.udpSocket({
    connect: { hostname: ready.ip, port: ready.port },
    socket: {
      data(_, b) {
        packets.push(Buffer.from(b));
      },
    },
  });
  const packet = async () => {
    for (let i = 0; i < 60; i++) {
      const p = packets.shift();
      if (p) {
        return p;
      }
      await Bun.sleep(20);
    }
    throw new Error("no packet");
  };
  const ask = Buffer.alloc(74);
  ask.writeUInt16BE(1, 0);
  ask.writeUInt16BE(70, 2);
  ask.writeUInt32BE(ready.ssrc, 4);
  udp.send(ask);
  const found = await packet();
  expect([found.readUInt16BE(0), found.readUInt16BE(2), found.readUInt16BE(72)]).toEqual([
    2,
    70,
    udp.port,
  ]);
  expect(found.subarray(8, found.indexOf(0, 8)).toString()).toBe("127.0.0.1");
  send(1, { protocol: "udp", data: { address: "127.0.0.1", port: udp.port, mode } });
  const session = await wait(4);
  const key = Buffer.from(session.secret_key);
  expect(session).toMatchObject({ mode, dave_protocol_version: 0 });
  let n = 0;
  const talk = (text: string) => {
    const head = Buffer.alloc(12);
    head[0] = 0x80;
    head[1] = 0x78;
    head.writeUInt16BE(++n, 2);
    head.writeUInt32BE(n * 960, 4);
    head.writeUInt32BE(ready.ssrc, 8);
    udp.send(seal(mode, key, head, Buffer.from(text), n));
  };
  return { ws, send, wait, got, closed, talk, packet, key, ready, server, state, udp };
}

for (const mode of ["aead_aes256_gcm_rtpsize", "aead_xchacha20_poly1305_rtpsize"] as const) {
  test(`sound goes both ways (${mode})`, async () => {
    const bot = await new Client(s.url).login((1 << 0) | (1 << 7));
    await bot.event("GUILD_CREATE");
    await put(bob, voice);
    const page = new WebSocket(`${s.url.replace("http", "ws")}/sandcord/live`);
    const sounds: any[] = [];
    page.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "sound") {
        sounds.push(m);
      }
    };
    await new Promise((f) => {
      page.onopen = f;
    });
    const v = await voiceBot(bot, mode);
    const heard = async () => {
      for (let i = 0; i < 60; i++) {
        const x = sounds.shift();
        if (x) {
          return x;
        }
        await Bun.sleep(20);
      }
      return null;
    };

    // Discord wants "speaking" before the first sound.
    v.talk("too early");
    await Bun.sleep(60);
    expect(sounds).toEqual([]);
    v.send(5, { speaking: 1, delay: 0, ssrc: v.ready.ssrc });
    v.send(3, { t: 123, seq_ack: 0 });
    expect(await v.wait(6)).toEqual({ t: 123 });
    v.talk("opus from bot");
    expect(await heard()).toEqual({
      type: "sound",
      user_id: BOT,
      guild_id: g,
      channel_id: voice,
      data: Buffer.from("opus from bot").toString("base64"),
    });

    // A person talks. The bot gets who it is, and then the sound.
    page.send(
      JSON.stringify({
        type: "say",
        user_id: bob,
        guild_id: g,
        data: Buffer.from("opus from bob").toString("base64"),
      }),
    );
    const got = await v.packet();
    const speaking = await v.wait(5);
    expect(speaking).toMatchObject({ user_id: bob, speaking: 1 });
    expect(got.readUInt32BE(8)).toBe(speaking.ssrc);
    expect(open(mode, v.key, got)!.toString()).toBe("opus from bob");
    page.send("not json");
    expect((await heard())?.user_id).toBe(bob);

    // A muted person and a muted bot are silent.
    await as("system", "PATCH", `/guilds/${g}/members/${BOT}`, { mute: true });
    v.talk("quiet");
    await Bun.sleep(60);
    expect(sounds).toEqual([]);
    await as("system", "PATCH", `/guilds/${g}/members/${BOT}`, { mute: false });

    // A wrong key or a stranger changes nothing.
    v.udp.send(crypto.randomBytes(60));
    v.udp.send(Buffer.alloc(3));
    v.talk("still here");
    expect((await heard())?.data).toBe(Buffer.from("still here").toString("base64"));

    // Another program cannot take the sound of the bot, and the server does not answer strangers.
    const stolen: Buffer[] = [];
    const thief = await Bun.udpSocket({
      connect: { hostname: v.ready.ip, port: v.ready.port },
      socket: {
        data(_, b) {
          stolen.push(Buffer.from(b));
        },
      },
    });
    const ask = Buffer.alloc(74);
    ask.writeUInt16BE(1, 0);
    ask.writeUInt16BE(70, 2);
    ask.writeUInt32BE(v.ready.ssrc, 4);
    thief.send(ask);
    thief.send(Buffer.alloc(8));
    await Bun.sleep(40);
    page.send(
      JSON.stringify({
        type: "say",
        user_id: bob,
        guild_id: g,
        data: Buffer.from("secret").toString("base64"),
      }),
    );
    expect(open(mode, v.key, await v.packet())!.toString()).toBe("secret");
    expect(stolen).toEqual([]);
    v.udp.send(Buffer.alloc(8, 5));
    expect((await v.packet()).length).toBe(8);
    thief.close();

    // A bot that stops in the middle of a sound does not hurt the server.
    v.udp.close();
    for (let i = 0; i < 3; i++) {
      page.send(JSON.stringify({ type: "say", user_id: bob, guild_id: g, data: "aGk=" }));
      await Bun.sleep(20);
    }

    // A person throws the bot out: Discord closes with 4014.
    await as("system", "PATCH", `/guilds/${g}/members/${BOT}`, { channel_id: null });
    expect(await v.closed).toBe(4014);
    await put(bob, null);
    page.close();
    bot.ws.close();
  });
}

test("voice: resume, move, wrong token and a library with no DAVE", async () => {
  const bot = await new Client(s.url).login((1 << 0) | (1 << 7));
  await bot.event("GUILD_CREATE");
  const v = await voiceBot(bot, "aead_aes256_gcm_rtpsize");
  const connect = async (op: number, d: object) => {
    const ws = new WebSocket(`ws://${v.server.endpoint}?v=8`);
    const got: any[] = [];
    const closed = new Promise<number>((f) => {
      ws.onclose = (e) => f(e.code);
    });
    ws.onmessage = (e) => got.push(JSON.parse(e.data));
    await new Promise((f) => {
      ws.onopen = f;
    });
    ws.send(JSON.stringify({ op, d }));
    return { ws, got, closed };
  };
  const mine = { server_id: g, session_id: v.state.session_id, token: v.server.token };
  expect(
    await (
      await connect(0, { ...mine, user_id: BOT, token: "wrong", max_dave_protocol_version: 1 })
    ).closed,
  ).toBe(4004);
  expect(await (await connect(7, { ...mine, session_id: "wrong", seq_ack: 0 })).closed).toBe(4006);
  v.ws.close(4900);
  await v.closed;
  const again = await connect(7, { ...mine, seq_ack: 0 });
  for (let i = 0; i < 50 && !again.got.some((p) => p.op === 9); i++) {
    await Bun.sleep(20);
  }
  expect(again.got.some((p) => p.op === 9)).toBe(true);

  // One connection has one login.
  again.ws.send(JSON.stringify({ op: 7, d: { ...mine, seq_ack: 0 } }));
  expect(await again.closed).toBe(4005);
  const third = await connect(7, { ...mine, seq_ack: 0 });
  for (let i = 0; i < 50 && !third.got.some((p) => p.op === 9); i++) {
    await Bun.sleep(20);
  }

  // Someone moves the bot. The old connection ends and the bot gets a new address.
  const other = s.world.createChannel(g, "Other", { type: 2 }).id;
  bot.got.length = 0;
  await as("system", "PATCH", `/guilds/${g}/members/${BOT}`, { channel_id: other });
  expect(await third.closed).toBe(4014);
  expect((await bot.event("VOICE_SERVER_UPDATE")).d.token).not.toBe(v.server.token);

  bot.send(4, { guild_id: g, channel_id: null });
  await bot.wait((p) => p.t === "VOICE_STATE_UPDATE" && p.d.channel_id === null);
  const old = await voiceBot(bot, "aead_aes256_gcm_rtpsize", 0);
  expect(await old.closed).toBe(4017);
  expect(s.log.entries.some((e: any) => e.text?.includes("DAVE"))).toBe(true);
  v.udp.close();
  bot.ws.close();
});

test("without the permission to speak a member is silent", async () => {
  const quiet = s.world.createChannel(g, "Quiet", {
    type: 2,
    overwrites: [{ id: g, type: 0, allow: "0", deny: P.SPEAK.toString() }] as any,
  }).id;
  await put(alice, quiet);
  expect(s.world.voice.get(`${g}:${alice}`)?.suppress).toBe(true);
  await put(alice, null);
});

test("the view for our pages has the stages and sounds of a server", async () => {
  await as(you, "POST", "/stage-instances", { channel_id: stage, topic: "Hi" });
  const look = async () =>
    ((await (await fetch(`${s.url}/sandcord/view/${you}`)).json()) as any).guilds.find(
      (x: any) => x.id === g,
    );
  expect(await look()).toMatchObject({
    stage_instances: [{ channel_id: stage, topic: "Hi" }],
    soundboard_sounds: expect.any(Array),
  });
  await as(you, "DELETE", `/stage-instances/${stage}`);
  expect((await look()).stage_instances).toEqual([]);
});

test("the server starts when another program has the voice port", async () => {
  const other = await Bun.udpSocket({ hostname: "127.0.0.1" });
  const two = startServer({ port: other.port });
  expect((await fetch(`${two.url}/sandcord/health`)).status).toBe(200);
  await two.stop();
  other.close();
});
