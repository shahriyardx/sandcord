// The error codes of Discord's documentation that a bot can meet: do a wrong thing, and look at the code.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { P } from "../src/permissions.ts";
import { BOT, setup, TOKEN } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let g: string;
let ch: string;
let bob: string;
let alice: string;
let you: string;
let voice: string;
let forum: any;
let news: string;
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.url}/api/v10${path}`, {
    method,
    headers: {
      authorization: `Bot ${TOKEN}`,
      ...(body instanceof FormData ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const ok = async (method: string, path: string, body?: unknown) => {
  const r = await call(method, path, body);
  if (r.status > 299) {
    throw new Error(`${method} ${path}: ${JSON.stringify(r.body)}`);
  }
  return r.body;
};
const say = (content = "x", channel = ch) =>
  ok("POST", `/channels/${channel}/messages`, { content });
const files = (json: object, ...names: string[]) => {
  const f = new FormData();
  f.set("payload_json", JSON.stringify(json));
  names.forEach((n, i) =>
    f.set(
      `files[${i}]`,
      new File(["OggS"], n, { type: n.endsWith(".ogg") ? "audio/ogg" : "text/plain" }),
    ),
  );
  return f;
};
const voiceMessage = (json: object = {}, ...names: string[]) =>
  files(
    {
      flags: 8192,
      attachments: names.map((filename, id) => ({
        id,
        filename,
        duration_secs: 1,
        waveform: "AAAA",
      })),
      ...json,
    },
    ...names,
  );
beforeAll(async () => {
  s = setup();
  g = s.guildId;
  ch = s.channelId;
  s.world.ensureApp(BOT);
  bob = s.userId("bob");
  alice = s.userId("alice");
  you = s.world.guilds.get(g)!.owner_id;
  s.world.setMemberRole(null, g, BOT, s.world.createRole(g, "Boss", { permissions: "8" }).id, true);
  voice = s.world.channelsOf(g).find((x) => x.type === 2)!.id;
  forum = await ok("POST", `/guilds/${g}/channels`, {
    name: "forum",
    type: 15,
    available_tags: [{ name: "a" }, { name: "mod", moderated: true }],
  });
  news = s.world.createChannel(g, "news", { type: 5 }).id;
});
afterAll(() => s.stop());

/** The wrong thing, by its code. A function gives the answer. */
const WRONG: [number, string, () => Promise<{ status: number; body: any }>][] = [
  [
    10124,
    "ask how far an invite with no people is",
    async () =>
      call(
        "GET",
        `/invites/${(await ok("POST", `/channels/${ch}/invites`, { unique: true })).code}/target-users/job-status`,
      ),
  ],
  [
    10129,
    "read the people of an invite that has none",
    async () =>
      call(
        "GET",
        `/invites/${(await ok("POST", `/channels/${ch}/invites`, { unique: true })).code}/target-users`,
      ),
  ],
  [
    30032,
    "more than 100 commands",
    async () =>
      call(
        "PUT",
        `/applications/${BOT}/commands`,
        Array.from({ length: 101 }, (_, i) => ({ name: `c${i}`, description: "x" })),
      ),
  ],
  [
    30047,
    "a second pinned post",
    async () => {
      const post = async () =>
        (
          await ok("POST", `/channels/${forum.id}/threads`, {
            name: "p",
            message: { content: "x" },
          })
        ).id;
      await ok("PATCH", `/channels/${await post()}`, { flags: 2 });
      return call("PATCH", `/channels/${await post()}`, { flags: 2 });
    },
  ],
  [
    40061,
    "two tags with one name",
    () =>
      call("PATCH", `/channels/${forum.id}`, { available_tags: [{ name: "a" }, { name: "a" }] }),
  ],
  [
    50008,
    "write in a forum itself",
    () => call("POST", `/channels/${forum.id}/messages`, { content: "x" }),
  ],
  [
    50034,
    "delete old messages in bulk",
    () =>
      call("POST", `/channels/${ch}/messages/bulk-delete`, {
        messages: ["400000000000000000", "400000000000000001"],
      }),
  ],
  [50006, "an empty message", () => call("POST", `/channels/${ch}/messages`, {})],
  [
    50005,
    "edit the message of another",
    async () =>
      call(
        "PATCH",
        `/channels/${ch}/messages/${s.world.createMessage(bob, ch, { content: "b" }).id}`,
        { content: "x" },
      ),
  ],
  [
    50021,
    "pin a note of the system",
    () =>
      call(
        "PUT",
        `/channels/${ch}/messages/pins/${[...s.world.messages.values()].find((m) => m.type === 7)!.id}`,
      ),
  ],
  [
    50024,
    "a webhook in a category",
    () =>
      call("POST", `/channels/${s.world.channelsOf(g).find((x) => x.type === 4)!.id}/invites`, {}),
  ],
  [
    50068,
    "publish a note of the system",
    async () => {
      s.world.post(s.world.channels.get(news)!, bob, { type: 7 });
      return call(
        "POST",
        `/channels/${news}/messages/${[...s.world.messages.values()].findLast((m) => m.channel_id === news)!.id}/crosspost`,
      );
    },
  ],
  [
    40033,
    "publish two times",
    async () => {
      const m = await say("n", news);
      await ok("POST", `/channels/${news}/messages/${m.id}/crosspost`);
      return call("POST", `/channels/${news}/messages/${m.id}/crosspost`);
    },
  ],
  [
    50146,
    "name a file that is not there",
    () =>
      call("POST", `/channels/${ch}/messages`, {
        content: "x",
        attachments: [{ id: 0, filename: "no.txt" }],
      }),
  ],
  [
    50159,
    "a voice message with text",
    () => call("POST", `/channels/${ch}/messages`, voiceMessage({ content: "x" }, "v.ogg")),
  ],
  [
    50160,
    "a voice message with two files",
    () => call("POST", `/channels/${ch}/messages`, voiceMessage({}, "v.ogg", "w.ogg")),
  ],
  [
    50161,
    "a voice message with no wave",
    () =>
      call(
        "POST",
        `/channels/${ch}/messages`,
        voiceMessage({ attachments: [{ id: 0, filename: "v.ogg" }] }, "v.ogg"),
      ),
  ],
  [
    50162,
    "edit a voice message",
    async () =>
      call(
        "PATCH",
        `/channels/${ch}/messages/${(await ok("POST", `/channels/${ch}/messages`, voiceMessage({}, "v.ogg"))).id}`,
        { content: "x" },
      ),
  ],
  [
    50173,
    "a voice message without the right",
    async () => {
      const c = s.world.createChannel(g, "novoice", {
        overwrites: [{ id: g, type: 0, allow: "0", deny: P.SEND_VOICE_MESSAGES.toString() }],
      }).id;
      const f = voiceMessage({}, "v.ogg");
      const r = await fetch(`${s.url}/sandcord/as/${bob}/channels/${c}/messages`, {
        method: "POST",
        body: f,
      });
      return { status: r.status, body: await r.json() };
    },
  ],
  [
    50278,
    "write to a person of no shared server",
    async () =>
      call(
        "POST",
        `/channels/${(await ok("POST", "/users/@me/channels", { recipient_id: s.world.createUser("stranger").id })).id}/messages`,
        { content: "x" },
      ),
  ],
  [
    160004,
    "a second thread on one message",
    async () => {
      const m = await say();
      await ok("POST", `/channels/${ch}/messages/${m.id}/threads`, { name: "a" });
      return call("POST", `/channels/${ch}/messages/${m.id}/threads`, { name: "b" });
    },
  ],
  [
    160005,
    "write in a locked thread",
    async () => {
      const t = await ok("POST", `/channels/${ch}/threads`, { name: "t", type: 11 });
      await ok("PATCH", `/channels/${t.id}`, { locked: true });
      const r = await fetch(`${s.url}/sandcord/as/${bob}/channels/${t.id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"content":"x"}',
      });
      return { status: r.status, body: await r.json() };
    },
  ],
  [
    50083,
    "act in an archived thread",
    async () => {
      const t = await ok("POST", `/channels/${ch}/threads`, { name: "t", type: 11 });
      await ok("PATCH", `/channels/${t.id}`, { archived: true });
      return call("PUT", `/channels/${t.id}/thread-members/${bob}`);
    },
  ],
  [
    520003,
    "edit a poll",
    async () =>
      call(
        "PATCH",
        `/channels/${ch}/messages/${(await ok("POST", `/channels/${ch}/messages`, { poll: { question: { text: "?" }, duration: 1, answers: [{ poll_media: { text: "a" } }] } })).id}`,
        { content: "x" },
      ),
  ],
  [
    520006,
    "end a message that is no poll",
    async () => call("POST", `/channels/${ch}/polls/${(await say()).id}/expire`),
  ],
  [
    50035,
    "a bitrate that is too high",
    () => call("PATCH", `/channels/${voice}`, { bitrate: 999999 }),
  ],
  [
    50132,
    "give the server to a bot",
    async () => {
      const r = await fetch(`${s.url}/sandcord/as/${you}/guilds/${g}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner_id: BOT }),
      });
      return { status: r.status, body: await r.json() };
    },
  ],
  [
    50041,
    "a version of the API that does not exist",
    async () => {
      const r = await fetch(`${s.url}/api/v99/users/@me`, {
        headers: { authorization: `Bot ${TOKEN}` },
      });
      return { status: r.status, body: await r.json() };
    },
  ],
  [
    10014,
    "an emoji that does not exist",
    async () =>
      call(
        "PUT",
        `/channels/${ch}/messages/${(await say()).id}/reactions/${encodeURIComponent("x:123456789012345678")}/@me`,
      ),
  ],
  [
    30010,
    "more than 20 reactions",
    async () => {
      const m = await say();
      let r: any;
      for (let i = 0; i < 21; i++) {
        r = await call(
          "PUT",
          `/channels/${ch}/messages/${m.id}/reactions/${encodeURIComponent(String.fromCodePoint(0x1f600 + i))}/@me`,
        );
      }
      return r;
    },
  ],
  [
    10062,
    "answer an unknown interaction",
    async () =>
      call("POST", `/interactions/123456789012345678/${"a".repeat(40)}/callback`, {
        type: 4,
        data: { content: "x" },
      }),
  ],
  [
    50027,
    "a wrong webhook token",
    async () => {
      const h = await ok("POST", `/channels/${ch}/webhooks`, { name: "h" });
      return call("POST", `/webhooks/${h.id}/${"b".repeat(68)}`, { content: "x" });
    },
  ],
  [
    30007,
    "more than 15 webhooks",
    async () => {
      let r: any;
      for (let i = 0; i < 17; i++) {
        r = await call("POST", `/channels/${news}/webhooks`, { name: "h" });
      }
      return r;
    },
  ],
  [
    350001,
    "onboarding in a server that is no community",
    async () => {
      const x = s.world.createGuild("Small", alice);
      s.world.join(x.id, BOT);
      s.world.setMemberRole(
        null,
        x.id,
        BOT,
        s.world.createRole(x.id, "B", { permissions: "8" }).id,
        true,
      );
      return call("PUT", `/guilds/${x.id}/onboarding`, {
        enabled: true,
        prompts: [],
        default_channel_ids: [],
        mode: 0,
      });
    },
  ],
  [
    200001,
    "a thread name that AutoMod blocks",
    async () => {
      await ok("POST", `/guilds/${g}/auto-moderation/rules`, {
        name: "w",
        event_type: 1,
        trigger_type: 1,
        enabled: true,
        trigger_metadata: { keyword_filter: ["badword"] },
        actions: [{ type: 1 }],
      });
      const r = await fetch(`${s.url}/sandcord/as/${bob}/channels/${ch}/threads`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "badword", type: 11 }),
      });
      return { status: r.status, body: await r.json() };
    },
  ],
  [
    160002,
    "answer a message without the right to read old ones",
    async () => {
      const c = s.world.createChannel(g, "nohistory", {
        overwrites: [{ id: g, type: 0, allow: "0", deny: P.READ_MESSAGE_HISTORY.toString() }],
      }).id;
      const m = await say("x", c);
      const r = await fetch(`${s.url}/sandcord/as/${bob}/channels/${c}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: "x", message_reference: { message_id: m.id } }),
      });
      return { status: r.status, body: await r.json() };
    },
  ],
  [
    50091,
    "start a stage for an event of another kind",
    async () => {
      const st = s.world.createChannel(g, "st", { type: 13 }).id;
      const e = await ok("POST", `/guilds/${g}/scheduled-events`, {
        name: "x",
        privacy_level: 2,
        entity_type: 2,
        channel_id: voice,
        scheduled_start_time: new Date(Date.now() + 9e6).toISOString(),
      });
      return call("POST", "/stage-instances", {
        channel_id: st,
        topic: "x",
        guild_scheduled_event_id: e.id,
      });
    },
  ],
  [
    50074,
    "delete the rules channel of a community",
    async () => {
      await ok("PATCH", `/guilds/${g}`, {
        features: ["COMMUNITY"],
        rules_channel_id: ch,
        public_updates_channel_id: ch,
        verification_level: 1,
        explicit_content_filter: 2,
      });
      return call("DELETE", `/channels/${ch}`);
    },
  ],
];
for (const [code, name, go] of WRONG) {
  test(`${code}: ${name}`, async () => {
    const r = await go();
    expect([
      r.body?.code,
      r.status >= 400 && r.status < 500,
      r.body?.code === code ? "" : JSON.stringify(r.body)?.slice(0, 200),
    ]).toEqual([code, true, ""]);
  });
}
