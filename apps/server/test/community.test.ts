import { afterEach, beforeEach, expect, test } from "bun:test";
import { BOT, Client, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>;
let you: string;
let bob: string;
let ch: string;
let g: string;
beforeEach(() => {
  s = setup();
  you = s.userId("you");
  bob = s.userId("bob");
  ch = s.channelId;
  g = s.guildId;
});
afterEach(() => s.stop());
const ALL = 0x3ffffff;
const ok = async (method: string, path: string, body?: unknown) => {
  const r = await s.api(method, path, body);
  if (r.status >= 300) {
    throw new Error(`${method} ${path} gave ${r.status} ${JSON.stringify(r.body)}`);
  }
  return r.body;
};
const as = async (who: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.url}/sandcord/as/${who}${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const control = async (path: string, body: object) => {
  const r = await fetch(`${s.url}/sandcord${path}`, { method: "POST", body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const bot = async () => {
  const c = await new Client(s.url).login(ALL);
  await c.event("GUILD_CREATE");
  return c;
};

// ---- Threads ----
test("a thread from a message: same id, events, starter message, members, archive and delete", async () => {
  const c = await bot();
  const m = await ok("POST", `/channels/${ch}/messages`, { content: "topic" });
  const t = await ok("POST", `/channels/${ch}/messages/${m.id}/threads`, {
    name: "Talk",
    auto_archive_duration: 60,
  });
  expect([t.id, t.type, t.parent_id, t.owner_id]).toEqual([m.id, 11, ch, BOT]);
  expect((await c.event("THREAD_CREATE")).d).toMatchObject({
    id: t.id,
    newly_created: true,
    guild_id: g,
  });
  expect(await ok("GET", `/channels/${ch}/messages/${m.id}`)).toMatchObject({
    flags: 32,
    thread: { id: t.id },
  });
  expect((await ok("GET", `/channels/${t.id}/messages`))[0]).toMatchObject({
    type: 21,
    referenced_message: { content: "topic" },
  });
  expect(
    (await s.api("POST", `/channels/${ch}/messages/${m.id}/threads`, { name: "x" })).body.code,
  ).toBe(160004);

  expect((await as(bob, "POST", `/channels/${t.id}/messages`, { content: "hi" })).status).toBe(200);
  expect(
    (
      await c.wait(
        (p) =>
          p.t === "THREAD_MEMBERS_UPDATE" && p.d.added_members?.some((x: any) => x.user_id === bob),
      )
    ).d.member_count,
  ).toBe(2);
  expect(
    (await ok("GET", `/channels/${t.id}/thread-members?with_member=true`))
      .map((x: any) => x.member.user.id)
      .sort(),
  ).toEqual([BOT, bob].sort());
  await ok("DELETE", `/channels/${t.id}/thread-members/${bob}`);
  await ok("PUT", `/channels/${t.id}/thread-members/${bob}`);
  expect((await s.api("GET", `/channels/${t.id}/thread-members/${you}`)).status).toBe(404);

  expect((await ok("GET", `/guilds/${g}/threads/active`)).threads.map((x: any) => x.id)).toEqual([
    t.id,
  ]);
  await ok("PATCH", `/channels/${t.id}`, { archived: true, locked: true, name: "Done" });
  expect((await c.event("THREAD_UPDATE")).d).toMatchObject({
    name: "Done",
    thread_metadata: { archived: true, locked: true },
  });
  expect((await as(bob, "POST", `/channels/${t.id}/messages`, { content: "late" })).body.code).toBe(
    50083,
  );
  expect((await ok("GET", `/guilds/${g}/threads/active`)).threads).toEqual([]);
  expect(
    (await ok("GET", `/channels/${ch}/threads/archived/public`)).threads.map((x: any) => x.name),
  ).toEqual(["Done"]);
  await ok("PATCH", `/channels/${t.id}`, { archived: false, locked: false });
  await ok("DELETE", `/channels/${t.id}`);
  expect((await c.event("THREAD_DELETE")).d).toEqual({
    id: t.id,
    guild_id: g,
    parent_id: ch,
    type: 11,
  });
  expect((await ok("GET", `/guilds/${g}/channels`)).some((x: any) => x.id === t.id)).toBe(false);
  c.ws.close();
});

test("a private thread is hidden from others, and a thread with no message leaves a notice", async () => {
  const t = await ok("POST", `/channels/${ch}/threads`, {
    name: "secret",
    type: 12,
    invitable: false,
  });
  expect((await as(bob, "GET", `/channels/${t.id}`)).body.code).toBe(50001);
  await ok("PUT", `/channels/${t.id}/thread-members/${bob}`);
  expect((await as(bob, "GET", `/channels/${t.id}`)).status).toBe(200);
  expect(
    (await as(bob, "GET", `/channels/${ch}/users/@me/threads/archived/private`)).body.threads,
  ).toEqual([]);
  await ok("PATCH", `/channels/${t.id}`, { archived: true });
  expect(
    (await as(bob, "GET", `/channels/${ch}/users/@me/threads/archived/private`)).body.threads
      .length,
  ).toBe(1);
  expect((await ok("GET", `/channels/${ch}/threads/archived/private`)).threads.length).toBe(1);
  await ok("POST", `/channels/${ch}/threads`, { name: "open", type: 11 });
  expect((await ok("GET", `/channels/${ch}/messages?limit=1`))[0]).toMatchObject({
    type: 18,
    content: "open",
  });
});

test("a quiet thread archives itself, and a new message opens it again", async () => {
  const t = await ok("POST", `/channels/${ch}/threads`, {
    name: "q",
    type: 11,
    auto_archive_duration: 60,
  });
  s.world.tick(Date.now() + 61 * 60_000);
  expect((await ok("GET", `/channels/${t.id}`)).thread_metadata.archived).toBe(true);
  await as(bob, "POST", `/channels/${t.id}/messages`, { content: "back" });
  expect((await ok("GET", `/channels/${t.id}`)).thread_metadata.archived).toBe(false);
});

test("a forum takes posts with tags and no plain messages", async () => {
  const f = await ok("POST", `/guilds/${g}/channels`, {
    name: "Help Me",
    type: 15,
    available_tags: [
      { name: "bug", emoji_name: "🐛" },
      { name: "solved", moderated: true },
    ],
    default_reaction_emoji: { emoji_name: "👍" },
  });
  expect(f.available_tags.map((t: any) => t.name)).toEqual(["bug", "solved"]);
  expect((await s.api("POST", `/channels/${f.id}/messages`, { content: "x" })).body.code).toBe(
    50008,
  );
  const p = await ok("POST", `/channels/${f.id}/threads`, {
    name: "It breaks",
    applied_tags: [f.available_tags[0].id],
    message: { content: "help" },
  });
  expect(p).toMatchObject({
    applied_tags: [f.available_tags[0].id],
    message: { id: p.id, content: "help" },
  });
  expect((await ok("GET", `/channels/${f.id}/threads/search?name=breaks`)).total_results).toBe(1);
  expect(
    (
      await as(bob, "POST", `/channels/${f.id}/threads`, {
        name: "x",
        applied_tags: [f.available_tags[1].id],
        message: { content: "x" },
      })
    ).status,
  ).toBe(403);
  await ok("PATCH", `/channels/${p.id}`, { flags: 2 });
  expect((await ok("GET", `/channels/${p.id}`)).flags).toBe(2);
  const kept = (
    await ok("PATCH", `/channels/${f.id}`, {
      available_tags: [{ ...f.available_tags[0], name: "crash" }],
    })
  ).available_tags;
  expect(kept).toEqual([{ ...f.available_tags[0], name: "crash" }]);
});

test("a bot that gets access to a channel gets its threads", async () => {
  await ok("GET", "/users/@me");
  const role = s.world.member(g, BOT)!.roles[0]!;
  await as("system", "PUT", `/channels/${ch}/permissions/${role}`, {
    type: 0,
    allow: "0",
    deny: "1024",
  });
  await as(you, "POST", `/channels/${ch}/threads`, { name: "t", type: 11 });
  const c = await bot();
  expect((await c.event("GUILD_CREATE")).d.threads).toEqual([]);
  await as("system", "DELETE", `/channels/${ch}/permissions/${role}`);
  expect((await c.event("THREAD_LIST_SYNC")).d).toMatchObject({
    guild_id: g,
    channel_ids: [ch],
    threads: [{ name: "t" }],
  });
  c.ws.close();
});

// ---- Emoji and stickers ----
test("server emoji: create, event, use in a reaction, change, delete, and the picture", async () => {
  const c = await bot();
  const e = await ok("POST", `/guilds/${g}/emojis`, { name: "party", image: PNG });
  expect((await c.event("GUILD_EMOJIS_UPDATE")).d.emojis[0].name).toBe("party");
  expect(
    (await fetch(`${s.url}/cdn/emojis/${e.id}.webp?size=64`)).headers.get("content-type"),
  ).toBe("image/png");
  const m = await ok("POST", `/channels/${ch}/messages`, { content: `<:party:${e.id}>` });
  await ok("PUT", `/channels/${ch}/messages/${m.id}/reactions/party%3A${e.id}/@me`);
  expect((await c.event("MESSAGE_REACTION_ADD")).d.emoji).toMatchObject({
    id: e.id,
    name: "party",
  });
  expect((await ok("GET", `/channels/${ch}/messages/${m.id}`)).reactions[0].emoji.id).toBe(e.id);
  expect(
    (await s.api("PUT", `/channels/${ch}/messages/${m.id}/reactions/no%3A123456789012345678/@me`))
      .body.code,
  ).toBe(10014);
  expect((await ok("PATCH", `/guilds/${g}/emojis/${e.id}`, { name: "fiesta" })).name).toBe(
    "fiesta",
  );
  expect((await ok("GET", `/guilds/${g}/emojis`)).length).toBe(1);
  await ok("DELETE", `/guilds/${g}/emojis/${e.id}`);
  expect((await s.api("GET", `/guilds/${g}/emojis/${e.id}`)).body.code).toBe(10014);
  const a = await ok("POST", `/applications/${BOT}/emojis`, { name: "mine", image: PNG });
  expect((await ok("GET", `/applications/${BOT}/emojis`)).items.map((x: any) => x.id)).toEqual([
    a.id,
  ]);
  c.ws.close();
});

test("stickers: upload, send, and the built-in pack", async () => {
  const form = new FormData();
  for (const [k, v] of Object.entries({ name: "wave", tags: "👋", description: "hello" })) {
    form.set(k, v);
  }
  form.set(
    "file",
    new File([Buffer.from(PNG.split(",")[1]!, "base64")], "w.png", { type: "image/png" }),
  );
  const st: any = await (
    await fetch(`${s.url}/api/v10/guilds/${g}/stickers`, {
      method: "POST",
      body: form,
      headers: { authorization: `Bot ${(await import("./helpers.ts")).TOKEN}` },
    })
  ).json();
  expect(st).toMatchObject({ name: "wave", format_type: 1, type: 2 });
  expect(
    (await ok("POST", `/channels/${ch}/messages`, { sticker_ids: [st.id] })).sticker_items,
  ).toEqual([{ id: st.id, name: "wave", format_type: 1 }]);
  const pack = (await ok("GET", "/sticker-packs")).sticker_packs[0];
  expect((await ok("GET", `/stickers/${pack.stickers[0].id}`)).pack_id).toBe(pack.id);
  expect((await ok("PATCH", `/guilds/${g}/stickers/${st.id}`, { name: "waves" })).name).toBe(
    "waves",
  );
  await ok("DELETE", `/guilds/${g}/stickers/${st.id}`);
  expect(await ok("GET", `/guilds/${g}/stickers`)).toEqual([]);
});

// ---- Polls and forwards ----
test("poll: vote, change the vote, count, end", async () => {
  const c = await bot();
  const m = await ok("POST", `/channels/${ch}/messages`, {
    poll: {
      question: { text: "Best?" },
      answers: [
        { poll_media: { text: "A" } },
        { poll_media: { text: "B", emoji: { name: "🐝" } } },
      ],
      duration: 1,
    },
  });
  expect(m.poll.results).toEqual({ is_finalized: false, answer_counts: [] });
  expect(
    (
      await control("/poll/vote", {
        user_id: bob,
        channel_id: ch,
        message_id: m.id,
        answer_ids: [1],
      })
    ).status,
  ).toBe(200);
  expect((await c.event("MESSAGE_POLL_VOTE_ADD")).d).toEqual({
    user_id: bob,
    channel_id: ch,
    message_id: m.id,
    guild_id: g,
    answer_id: 1,
  });
  await control("/poll/vote", { user_id: bob, channel_id: ch, message_id: m.id, answer_ids: [2] });
  await c.event("MESSAGE_POLL_VOTE_REMOVE");
  expect(
    (
      await control("/poll/vote", {
        user_id: bob,
        channel_id: ch,
        message_id: m.id,
        answer_ids: [1, 2],
      })
    ).status,
  ).toBe(400);
  expect((await ok("GET", `/channels/${ch}/polls/${m.id}/answers/2`)).users[0].id).toBe(bob);
  const end = await ok("POST", `/channels/${ch}/polls/${m.id}/expire`);
  expect(end.poll.results).toEqual({
    is_finalized: false,
    answer_counts: [{ id: 2, count: 1, me_voted: false }],
  });
  expect((await ok("GET", `/channels/${ch}/messages?limit=1`))[0]).toMatchObject({
    type: 46,
    embeds: [{ type: "poll_result" }],
  });
  expect(
    (
      await control("/poll/vote", {
        user_id: you,
        channel_id: ch,
        message_id: m.id,
        answer_ids: [1],
      })
    ).body.code,
  ).toBe(520001);
  c.ws.close();
});

test("forward keeps a copy of the message", async () => {
  const other = await ok("POST", `/guilds/${g}/channels`, { name: "b" });
  const m = await ok("POST", `/channels/${ch}/messages`, { content: "news" });
  const f = await ok("POST", `/channels/${other.id}/messages`, {
    message_reference: { type: 1, channel_id: ch, message_id: m.id },
  });
  await ok("DELETE", `/channels/${ch}/messages/${m.id}`);
  expect(await ok("GET", `/channels/${other.id}/messages/${f.id}`)).toMatchObject({
    content: "",
    message_reference: { type: 1, channel_id: ch },
    message_snapshots: [{ message: { content: "news" } }],
  });
});

// ---- Webhooks ----
const hookCall = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(`${s.url}/api/v10${path}`, init);
  const t = await r.text();
  return {
    status: r.status,
    body: t && r.headers.get("content-type") === "application/json" ? JSON.parse(t) : t,
  };
};
const say = (path: string, body: unknown, headers = {}) =>
  hookCall(path, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });

test("webhook: make, post with a name of its own, edit, delete", async () => {
  const c = await bot();
  const h = await ok("POST", `/channels/${ch}/webhooks`, { name: "News", avatar: PNG });
  const at = `/webhooks/${h.id}/${h.token}`;
  expect(h).toMatchObject({
    type: 1,
    name: "News",
    channel_id: ch,
    guild_id: g,
    application_id: BOT,
  });
  expect((await c.event("WEBHOOKS_UPDATE")).d).toEqual({ guild_id: g, channel_id: ch });
  expect((await say(at, { content: "quiet" })).status).toBe(204);
  const m = (
    await say(`${at}?wait=true`, {
      content: "hi @everyone",
      username: "Robo",
      avatar_url: "https://example.com/a.png",
    })
  ).body;
  expect(m).toMatchObject({
    content: "hi @everyone",
    mention_everyone: true,
    webhook_id: h.id,
    author: { id: h.id, username: "Robo", bot: true },
  });
  const pic = await fetch(`${s.url}/cdn/avatars/${h.id}/${m.author.avatar}.png`, {
    redirect: "manual",
  });
  expect(pic.headers.get("location")).toBe("https://example.com/a.png");
  const seen = (await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.id === m.id)).d;
  expect([seen.member, seen.webhook_id]).toEqual([undefined, h.id]);
  expect(
    (
      await hookCall(`${at}/messages/${m.id}`, {
        method: "PATCH",
        body: '{"content":"new"}',
        headers: { "content-type": "application/json" },
      })
    ).body.content,
  ).toBe("new");
  expect((await hookCall(`${at}/messages/${m.id}`, { method: "DELETE" })).status).toBe(204);
  expect((await say(`/webhooks/${h.id}/${"x".repeat(68)}`, { content: "x" })).body.code).toBe(
    50027,
  );
  expect((await ok("GET", `/guilds/${g}/webhooks`)).map((x: any) => x.id)).toEqual([h.id]);
  expect((await ok("GET", `/channels/${ch}/webhooks`)).length).toBe(1);
  expect((await ok("PATCH", `/webhooks/${h.id}`, { name: "Olds" })).name).toBe("Olds");
  expect((await as(bob, "GET", `/webhooks/${h.id}`)).body.code).toBe(50013);
  expect((await hookCall(at)).body.user).toBeUndefined();
  await ok("DELETE", `/webhooks/${h.id}`);
  expect((await say(at, { content: "x" })).body.code).toBe(10015);
  c.ws.close();
});

test("webhook posts into threads and forums, and a button on its message works", async () => {
  const f = await ok("POST", `/guilds/${g}/channels`, { name: "forum", type: 15 });
  const h = await ok("POST", `/channels/${f.id}/webhooks`, { name: "F" });
  const at = `/webhooks/${h.id}/${h.token}`;
  expect((await say(at, { content: "x" })).body.code).toBe(220001);
  const m = (await say(`${at}?wait=true`, { content: "first", thread_name: "Post" })).body;
  expect((await ok("GET", `/channels/${m.id}`)).name).toBe("Post");
  expect(
    (await say(`${at}?wait=true&thread_id=${m.channel_id}`, { content: "second" })).body.channel_id,
  ).toBe(m.channel_id);
  const c = await bot();
  const b = (
    await say(`${at}?wait=true&thread_id=${m.channel_id}`, {
      content: "b",
      components: [{ type: 1, components: [{ type: 2, style: 1, label: "go", custom_id: "go" }] }],
    })
  ).body;
  void control("/interaction", {
    user_id: bob,
    channel_id: m.channel_id,
    type: 3,
    message_id: b.id,
    custom_id: "go",
  });
  const i = (await c.event("INTERACTION_CREATE")).d;
  expect(i.data.custom_id).toBe("go");
  await say(`/interactions/${i.id}/${i.token}/callback`, { type: 7, data: { content: "done" } });
  expect((await ok("GET", `/channels/${m.channel_id}/messages/${b.id}`)).content).toBe("done");
  c.ws.close();
});

test("webhook takes the formats of Slack and GitHub", async () => {
  const h = await ok("POST", `/channels/${ch}/webhooks`, { name: "G" });
  const at = `/webhooks/${h.id}/${h.token}`;
  const last = async () => (await ok("GET", `/channels/${ch}/messages?limit=1`))[0];
  expect(
    await say(`${at}/slack`, {
      text: "yo",
      username: "slack",
      attachments: [{ title: "T", text: "body", color: "#ff0000" }],
    }),
  ).toMatchObject({ status: 200, body: "ok" });
  expect(await last()).toMatchObject({
    content: "yo",
    author: { username: "slack" },
    embeds: [{ title: "T", description: "body", color: 0xff0000 }],
  });
  const sender = {
    id: 1,
    login: "octo",
    html_url: "https://github.com/octo",
    avatar_url: "https://example.com/o.png",
  };
  const repository = {
    id: 1,
    name: "r",
    full_name: "octo/r",
    html_url: "https://github.com/octo/r",
  };
  expect(
    (
      await say(
        `${at}/github`,
        {
          sender,
          repository,
          ref: "refs/heads/main",
          compare: "https://github.com/c",
          commits: [
            {
              id: "abcdef123456",
              url: "https://github.com/x",
              message: "Fix it\n\nmore",
              author: { name: "Octo", username: "octo" },
            },
          ],
        },
        { "x-github-event": "push" },
      )
    ).status,
  ).toBe(204);
  expect((await last()).embeds[0]).toMatchObject({
    title: "[r:main] 1 new commit",
    description: "[`abcdef1`](https://github.com/x) Fix it - octo",
    author: { name: "octo" },
  });
});

test("a followed channel gets published messages", async () => {
  const news = await ok("POST", `/guilds/${g}/channels`, { name: "news", type: 5 });
  const f = await ok("POST", `/channels/${news.id}/followers`, { webhook_channel_id: ch });
  expect((await ok("GET", `/channels/${ch}/messages?limit=1`))[0].type).toBe(12);
  expect(await ok("GET", `/webhooks/${f.webhook_id}`)).toMatchObject({
    type: 2,
    source_channel: { id: news.id, name: "news" },
  });
  const m = await ok("POST", `/channels/${news.id}/messages`, { content: "big" });
  expect((await ok("POST", `/channels/${news.id}/messages/${m.id}/crosspost`)).flags).toBe(1);
  expect((await ok("GET", `/channels/${ch}/messages?limit=1`))[0]).toMatchObject({
    content: "big",
    flags: 2,
    author: { username: "Test Server #news" },
    message_reference: { channel_id: news.id, message_id: m.id },
  });
  expect((await s.api("POST", `/channels/${news.id}/messages/${m.id}/crosspost`)).body.code).toBe(
    40033,
  );
});

// ---- Invites and templates ----
test("invite: make, look at it, join with it, count the use, and the end of it", async () => {
  const c = await bot();
  const i = await ok("POST", `/channels/${ch}/invites`, { max_uses: 1, max_age: 60, unique: true });
  expect(i).toMatchObject({
    type: 0,
    uses: 0,
    max_uses: 1,
    max_age: 60,
    inviter: { id: BOT },
    channel: { id: ch },
    guild: { id: g },
  });
  expect((await c.event("INVITE_CREATE")).d).toMatchObject({
    code: i.code,
    guild_id: g,
    channel_id: ch,
    max_uses: 1,
    uses: 0,
  });
  expect(await ok("GET", `/invites/${i.code}?with_counts=true`)).toMatchObject({
    code: i.code,
    approximate_member_count: 5,
  });
  expect((await ok("GET", `/guilds/${g}/invites`)).length).toBe(1);
  expect((await ok("GET", `/channels/${ch}/invites`)).length).toBe(1);
  expect((await control("/join", { invite: i.code, username: "newbie" })).status).toBe(200);
  expect((await c.event("INVITE_DELETE")).d).toEqual({ code: i.code, guild_id: g, channel_id: ch });
  expect((await s.api("GET", `/invites/${i.code}`)).body.code).toBe(10006);
  const same = await ok("POST", `/channels/${ch}/invites`, {});
  expect((await ok("POST", `/channels/${ch}/invites`, {})).code).toBe(same.code);
  await control("/join", { invite: same.code, username: "two" });
  expect((await ok("GET", `/guilds/${g}/invites`))[0].uses).toBe(1);
  expect((await ok("DELETE", `/invites/${same.code}`)).code).toBe(same.code);
  const old = await ok("POST", `/channels/${ch}/invites`, { max_age: 60 });
  s.world.tick(Date.now() + 61_000);
  expect((await s.api("GET", `/invites/${old.code}`)).status).toBe(404);
  c.ws.close();
});

test("the short address of a server", async () => {
  expect((await s.api("GET", `/guilds/${g}/vanity-url`)).status).toBe(403); // It has none.
  await control("/vanity", { guild_id: g, code: "myplace" });
  await control("/join", { invite: "myplace", username: "v" });
  expect(await ok("GET", `/guilds/${g}/vanity-url`)).toEqual({ code: "myplace", uses: 1 });
  expect((await ok("GET", `/guilds/${g}`)).vanity_url_code).toBe("myplace");
});

test("a template copies roles and channels into a new server", async () => {
  const t = await ok("POST", `/guilds/${g}/templates`, { name: "Base", description: "d" });
  expect(t).toMatchObject({ name: "Base", usage_count: 0, is_dirty: null, source_guild_id: g });
  expect((await s.api("POST", `/guilds/${g}/templates`, { name: "Again" })).body.code).toBe(30031);
  await ok("POST", `/guilds/${g}/channels`, { name: "extra" });
  expect((await ok("GET", `/guilds/${g}/templates`))[0].is_dirty).toBe(true);
  expect((await ok("PUT", `/guilds/${g}/templates/${t.code}`)).is_dirty).toBe(null);
  expect((await ok("PATCH", `/guilds/${g}/templates/${t.code}`, { name: "B" })).name).toBe("B");
  const made = (await control("/guild", { name: "Copy", owner_id: you, template: t.code })).body;
  const names = (id: string) =>
    s.world
      .channelsOf(id)
      .map((x) => x.name)
      .sort();
  const roles = (id: string) =>
    s.world
      .rolesOf(id)
      .filter((r) => !r.bot_id)
      .map((r) => `${r.name} ${r.position}`)
      .sort();
  expect(names(made.id)).toEqual(names(g));
  expect(roles(made.id).length).toBe(roles(g).length);
  const child = s.world.channelsOf(made.id).find((x) => x.name === "general")!;
  expect(s.world.channels.get(child.parent_id!)!.guild_id).toBe(made.id);
  expect((await ok("GET", `/guilds/templates/${t.code}`)).usage_count).toBe(1);
  await ok("DELETE", `/guilds/${g}/templates/${t.code}`);
  expect((await s.api("GET", `/guilds/templates/${t.code}`)).body.code).toBe(10057);
});

// ---- Scheduled events ----
const later = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();
test("scheduled event: make, interest, start, end, delete", async () => {
  const c = await bot();
  const path = `/guilds/${g}/scheduled-events`;
  const e = await ok("POST", path, {
    name: "Party",
    privacy_level: 2,
    entity_type: 3,
    scheduled_start_time: later(1),
    scheduled_end_time: later(2),
    entity_metadata: { location: "Park" },
  });
  expect(e).toMatchObject({
    status: 1,
    entity_metadata: { location: "Park" },
    creator_id: BOT,
    channel_id: null,
  });
  expect((await c.event("GUILD_SCHEDULED_EVENT_CREATE")).d.id).toBe(e.id);
  await control("/event/interest", { user_id: bob, event_id: e.id });
  expect((await c.event("GUILD_SCHEDULED_EVENT_USER_ADD")).d).toMatchObject({
    guild_scheduled_event_id: e.id,
    user_id: bob,
    guild_id: g,
  });
  expect((await ok("GET", `${path}/${e.id}?with_user_count=true`)).user_count).toBe(1);
  expect((await ok("GET", `${path}/${e.id}/users?with_member=true`))[0].member.user.id).toBe(bob);
  await control("/event/interest", { user_id: bob, event_id: e.id, on: false });
  await c.event("GUILD_SCHEDULED_EVENT_USER_REMOVE");
  expect((await ok("PATCH", `${path}/${e.id}`, { status: 2 })).status).toBe(2);
  expect((await s.api("PATCH", `${path}/${e.id}`, { status: 1 })).status).toBe(400);
  s.world.tick(Date.now() + 3 * 3600_000);
  expect(
    (await c.wait((p) => p.t === "GUILD_SCHEDULED_EVENT_UPDATE" && p.d.status === 3)).d.id,
  ).toBe(e.id);
  await ok("DELETE", `${path}/${e.id}`);
  await c.event("GUILD_SCHEDULED_EVENT_DELETE");
  expect(await ok("GET", path)).toEqual([]);
  expect(
    (
      await s.api("POST", path, {
        name: "x",
        privacy_level: 2,
        entity_type: 3,
        scheduled_start_time: later(1),
      })
    ).status,
  ).toBe(400);
  c.ws.close();
});

test("an event that repeats can skip one day", async () => {
  const voice = s.world.channelsOf(g).find((x) => x.type === 2)!.id;
  const path = `/guilds/${g}/scheduled-events`;
  const start = later(24);
  const e = await ok("POST", path, {
    name: "Weekly",
    privacy_level: 2,
    entity_type: 2,
    channel_id: voice,
    scheduled_start_time: start,
    recurrence_rule: { start, frequency: 2, interval: 1, by_weekday: [1] },
  });
  const x = await ok("POST", `${path}/${e.id}/exceptions`, {
    original_scheduled_start_time: later(24 * 8),
    is_canceled: true,
  });
  expect(
    (await ok("GET", `${path}/${e.id}`)).guild_scheduled_event_exceptions[0].event_exception_id,
  ).toBe(x.event_exception_id);
  expect(
    (
      await ok("PATCH", `${path}/${e.id}/exceptions/${x.event_exception_id}`, {
        is_canceled: false,
      })
    ).is_canceled,
  ).toBe(false);
  await control("/event/interest", {
    user_id: bob,
    event_id: e.id,
    exception_id: x.event_exception_id,
  });
  expect((await ok("GET", `${path}/${e.id}/${x.event_exception_id}/users`)).length).toBe(1);
  expect(
    await ok(
      "GET",
      `${path}/${e.id}/users/counts?guild_scheduled_event_exception_ids=${x.event_exception_id}`,
    ),
  ).toEqual({
    guild_scheduled_event_count: 0,
    guild_scheduled_event_exception_counts: { [x.event_exception_id]: 1 },
  });
  await ok("DELETE", `${path}/${e.id}/exceptions/${x.event_exception_id}`);
});

// ---- Automatic moderation ----
const RULES = () => `/guilds/${g}/auto-moderation/rules`;
test("automod blocks a word, warns in a channel, times out, and tells the bot", async () => {
  const c = await bot();
  const alerts = s.world.channelsOf(g).find((x) => x.name === "bot-commands")!.id;
  const rule = await ok("POST", RULES(), {
    name: "Words",
    event_type: 1,
    trigger_type: 1,
    enabled: true,
    trigger_metadata: {
      keyword_filter: ["bad", "ev*"],
      regex_patterns: ["x{3,}"],
      allow_list: ["even"],
    },
    actions: [
      { type: 1, metadata: { custom_message: "No!" } },
      { type: 2, metadata: { channel_id: alerts } },
      { type: 3, metadata: { duration_seconds: 60 } },
    ],
  });
  await c.event("AUTO_MODERATION_RULE_CREATE");
  expect(
    (await as(bob, "POST", `/channels/${ch}/messages`, { content: "badge even" })).status,
  ).toBe(200);
  expect((await as(bob, "POST", `/channels/${ch}/messages`, { content: "so BAD" })).body.code).toBe(
    200000,
  );
  const hits = async (n: number) => {
    await c.wait(() => c.got.filter((p) => p.t === "AUTO_MODERATION_ACTION_EXECUTION").length >= n);
    return c.got.filter((p) => p.t === "AUTO_MODERATION_ACTION_EXECUTION").map((p) => p.d);
  };
  const all = await hits(3);
  expect(all.map((d) => d.action.type)).toEqual([1, 2, 3]);
  expect(all[0]).toMatchObject({
    rule_id: rule.id,
    rule_trigger_type: 1,
    user_id: bob,
    channel_id: ch,
    content: "so BAD",
    matched_keyword: "bad",
    matched_content: "BAD",
  });
  expect((await ok("GET", `/channels/${alerts}/messages?limit=1`))[0]).toMatchObject({
    type: 24,
    author: { id: bob },
    embeds: [{ type: "auto_moderation_message", description: "so BAD" }],
  });
  expect(s.world.member(g, bob)!.timeout_until).not.toBeNull();
  // The owner is free of the rules.
  expect((await as(you, "POST", `/channels/${ch}/messages`, { content: "bad" })).status).toBe(200);
  const charlie = s.userId("charlie");
  expect((await as(charlie, "POST", `/channels/${ch}/messages`, { content: "evil" })).status).toBe(
    400,
  );
  await as("system", "PATCH", `/guilds/${g}/members/${charlie}`, {
    communication_disabled_until: null,
  });
  expect((await as(charlie, "POST", `/channels/${ch}/messages`, { content: "xxxx" })).status).toBe(
    400,
  );
  await as("system", "PATCH", `/guilds/${g}/members/${charlie}`, {
    communication_disabled_until: null,
  });
  expect(
    (await ok("PATCH", `${RULES()}/${rule.id}`, { exempt_channels: [ch] })).exempt_channels,
  ).toEqual([ch]);
  expect((await as(charlie, "POST", `/channels/${ch}/messages`, { content: "bad" })).status).toBe(
    200,
  );
  expect((await ok("GET", RULES())).length).toBe(1);
  await ok("DELETE", `${RULES()}/${rule.id}`);
  await c.event("AUTO_MODERATION_RULE_DELETE");
  expect((await s.api("GET", `${RULES()}/${rule.id}`)).status).toBe(404);
  c.ws.close();
});

test("automod: mentions, word lists, repeated text and names", async () => {
  const block = [{ type: 1, metadata: {} }];
  const write = async (content: string) =>
    (await as(bob, "POST", `/channels/${ch}/messages`, { content })).status;
  await ok("POST", RULES(), {
    name: "Pings",
    event_type: 1,
    trigger_type: 5,
    enabled: true,
    trigger_metadata: { mention_total_limit: 1 },
    actions: block,
  });
  expect([await write(`<@${you}>`), await write(`<@${you}> <@${BOT}>`)]).toEqual([200, 400]);
  await ok("POST", RULES(), {
    name: "List",
    event_type: 1,
    trigger_type: 4,
    enabled: true,
    trigger_metadata: { presets: [1] },
    actions: block,
  });
  expect(await write("oh shit")).toBe(400);
  await ok("POST", RULES(), {
    name: "Spam",
    event_type: 1,
    trigger_type: 3,
    enabled: true,
    actions: block,
  });
  const got = [];
  for (let i = 0; i < 5; i++) {
    got.push(await write("buy now"));
  }
  expect(got).toEqual([200, 200, 200, 200, 400]);
  await ok("POST", RULES(), {
    name: "Names",
    event_type: 2,
    trigger_type: 6,
    enabled: true,
    trigger_metadata: { keyword_filter: ["*admin*"] },
    actions: [{ type: 4 }],
  });
  await as(bob, "PATCH", `/guilds/${g}/members/@me`, { nick: "xAdminx" });
  expect([
    (await ok("GET", `/guilds/${g}/members/${bob}`)).flags & 128,
    await write("hello"),
  ]).toEqual([128, 403]);
  await as("system", "PATCH", `/guilds/${g}/members/${bob}`, { nick: "bob" });
  expect(await write("hello")).toBe(200);
  expect(
    (
      await s.api("POST", RULES(), {
        name: "R",
        event_type: 1,
        trigger_type: 1,
        trigger_metadata: { regex_patterns: ["("] },
        actions: block,
      })
    ).status,
  ).toBe(400);
});

// ---- Community settings ----
test("welcome screen, onboarding, widget, preview and safety actions", async () => {
  expect((await as(bob, "GET", `/guilds/${g}/welcome-screen`)).body.code).toBe(10069);
  expect(
    await ok("PATCH", `/guilds/${g}/welcome-screen`, {
      enabled: true,
      description: "Hi",
      welcome_channels: [{ channel_id: ch, description: "Talk", emoji_name: "👋" }],
    }),
  ).toEqual({
    description: "Hi",
    welcome_channels: [{ channel_id: ch, description: "Talk", emoji_id: null, emoji_name: "👋" }],
  });
  expect((await ok("GET", `/guilds/${g}`)).features).toContain("WELCOME_SCREEN_ENABLED");

  const role = s.world.rolesOf(g).find((r) => r.name === "Member")!.id;
  s.world.editGuild(null, g, {
    features: ["COMMUNITY"],
    rules_channel_id: ch,
    public_updates_channel_id: ch,
    verification_level: 1,
    explicit_content_filter: 2,
  });
  const { body: o } = await as("system", "PUT", `/guilds/${g}/onboarding`, {
    enabled: true,
    mode: 0,
    default_channel_ids: [ch],
    prompts: [
      {
        id: "0",
        title: "Who?",
        options: [{ title: "Player", role_ids: [role], channel_ids: [], emoji_name: "🎮" }],
        single_select: true,
        required: false,
        in_onboarding: true,
        type: 0,
      },
    ],
  });
  expect((await ok("GET", `/guilds/${g}/onboarding`)).prompts).toEqual(o.prompts);
  await control("/onboarding", {
    user_id: bob,
    guild_id: g,
    option_ids: [o.prompts[0].options[0].id],
  });
  expect(s.world.member(g, bob)!.roles).toEqual([role]);

  expect((await fetch(`${s.url}/api/v10/guilds/${g}/widget.json`)).status).toBe(403);
  expect(await ok("PATCH", `/guilds/${g}/widget`, { enabled: true, channel_id: ch })).toEqual({
    enabled: true,
    channel_id: ch,
  });
  expect(await ok("GET", `/guilds/${g}/widget`)).toEqual({ enabled: true, channel_id: ch });
  const w = await ok("GET", `/guilds/${g}/widget.json`);
  expect(w).toMatchObject({ id: g, name: "Test Server", presence_count: 4 });
  expect(w.instant_invite).toContain("/invite/");
  expect((await fetch(`${s.url}/api/v10/guilds/${g}/widget.png`)).headers.get("content-type")).toBe(
    "image/png",
  );
  expect((await ok("GET", `/guilds/${g}/preview`)).approximate_member_count).toBe(5);

  const i = await ok("POST", `/channels/${ch}/invites`, { unique: true });
  expect(
    (await ok("PUT", `/guilds/${g}/incident-actions`, { invites_disabled_until: later(1) }))
      .dms_disabled_until,
  ).toBe(null);
  expect((await control("/join", { invite: i.code, username: "late" })).status).toBe(403);
  await ok("PUT", `/guilds/${g}/incident-actions`, { invites_disabled_until: null });
  expect((await control("/join", { invite: i.code, username: "late" })).status).toBe(200);
  expect((await s.api("GET", `/guilds/${g}/new-member-welcome`)).status).toBe(204);
});

test("a server can turn on Community", async () => {
  expect((await s.api("PATCH", `/guilds/${g}`, { features: ["COMMUNITY"] })).status).toBe(400);
  expect(
    (
      await ok("PATCH", `/guilds/${g}`, {
        features: ["COMMUNITY"],
        rules_channel_id: ch,
        public_updates_channel_id: ch,
      })
    ).features,
  ).toContain("COMMUNITY");
  expect((await ok("PATCH", `/guilds/${g}`, { features: [] })).features).not.toContain("COMMUNITY");
});

test("integrations are the bots of a server, and removing one kicks the bot", async () => {
  const c = await bot();
  const other = (await control("/app", { name: "helper" })).body.id;
  expect(
    (await c.wait((p) => p.t === "INTEGRATION_CREATE" && p.d.application.id === other)).d.guild_id,
  ).toBe(g);
  await c.event("GUILD_INTEGRATIONS_UPDATE");
  const list = await ok("GET", `/guilds/${g}/integrations`);
  expect(list.map((x: any) => x.application.id).sort()).toEqual([BOT, other].sort());
  await ok(
    "DELETE",
    `/guilds/${g}/integrations/${list.find((x: any) => x.application.id === other).id}`,
  );
  expect((await c.event("INTEGRATION_DELETE")).d.application_id).toBe(other);
  expect(s.world.member(g, other)).toBeUndefined();
  c.ws.close();
});

test("message search", async () => {
  const a = await ok("POST", `/channels/${ch}/messages`, {
    content: "red apple https://example.com/x",
  });
  await as(bob, "POST", `/channels/${ch}/messages`, { content: "green apple" });
  await ok("PUT", `/channels/${ch}/messages/${a.id}/reactions/${encodeURIComponent("🍎")}/@me`);
  const find = async (q: string) => await ok("GET", `/guilds/${g}/messages/search?${q}`);
  expect((await find("content=apple")).total_results).toBe(2);
  expect((await find("content=apple&has=link")).messages[0][0].id).toBe(a.id);
  expect((await find(`content=apple&author_id=${bob}`)).total_results).toBe(1);
  expect((await find("content=apple&author_type=-bot&limit=1")).total_results).toBe(1);
});

test("requests to join", async () => {
  const id = (
    await control("/join-request", { guild_id: g, username: "guest", answers: { "Why?": "Fun" } })
  ).body.id;
  const l = await ok("GET", `/guilds/${g}/requests?status=SUBMITTED`);
  expect(l.guild_join_requests[0]).toMatchObject({
    id,
    application_status: "SUBMITTED",
    form_responses: [{ label: "Why?", response: "Fun" }],
  });
  expect(
    (await ok("PATCH", `/guilds/${g}/requests/${id}`, { action: "APPROVED" })).application_status,
  ).toBe("APPROVED");
  expect(s.world.member(g, l.guild_join_requests[0].user_id)).toBeDefined();
});

// ---- Things that must stay secret ----
test("nobody reaches a private message of another person by a thread, a reply, a reaction or a forward", async () => {
  const c = await bot();
  await ok("POST", `/applications/${BOT}/commands`, { name: "secret", description: "x" });
  const cmd = (await ok("GET", `/applications/${BOT}/commands`))[0].id;
  void control("/interaction", {
    user_id: bob,
    channel_id: ch,
    type: 2,
    app_id: BOT,
    command_id: cmd,
  });
  const i = (await c.event("INTERACTION_CREATE")).d;
  await say(`/interactions/${i.id}/${i.token}/callback`, {
    type: 4,
    data: { content: "for bob only", flags: 64 },
  });
  const m = [...s.world.messages.values()].find((x) => x.ephemeral_to)!;
  const alice = s.userId("alice");
  expect(
    (await as(alice, "POST", `/channels/${ch}/messages/${m.id}/threads`, { name: "leak" })).status,
  ).toBe(404);
  expect(
    (
      await as(alice, "POST", `/channels/${ch}/messages`, {
        content: "r",
        message_reference: { message_id: m.id },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await as(
        alice,
        "PUT",
        `/channels/${ch}/messages/${m.id}/reactions/${encodeURIComponent("👍")}/@me`,
      )
    ).status,
  ).toBe(404);
  expect((await as(you, "PUT", `/channels/${ch}/messages/pins/${m.id}`)).status).toBe(400);
  expect(
    (
      await as(alice, "POST", `/channels/${ch}/messages`, {
        message_reference: { type: 1, channel_id: ch, message_id: m.id },
      })
    ).status,
  ).toBe(404);
  c.ws.close();
});

test("the audit log shows no webhook token, and an invite cannot give a role above your own", async () => {
  const h = (await as(you, "POST", `/channels/${ch}/webhooks`, { name: "W" })).body;
  const log = await as(you, "GET", `/guilds/${g}/audit-logs`);
  expect(log.body.webhooks[0].id).toBe(h.id);
  expect(JSON.stringify(log.body)).not.toContain(h.token);
  const mod = s.world.rolesOf(g).find((r) => r.name === "Moderator")!;
  const low = s.world.rolesOf(g).find((r) => r.name === "Member")!;
  await as("system", "PATCH", `/guilds/${g}/roles/${low.id}`, { permissions: String(1n << 28n) });
  await as("system", "PUT", `/guilds/${g}/members/${bob}/roles/${low.id}`);
  expect((await as(bob, "POST", `/channels/${ch}/invites`, { role_ids: [mod.id] })).body.code).toBe(
    50013,
  );
});

test("onboarding cannot give a role above your own", async () => {
  const mod = s.world.rolesOf(g).find((r) => r.name === "Moderator")!;
  const low = s.world.rolesOf(g).find((r) => r.name === "Member")!;
  await as("system", "PATCH", `/guilds/${g}/roles/${low.id}`, {
    permissions: String((1n << 28n) | (1n << 5n)),
  });
  await as("system", "PUT", `/guilds/${g}/members/${bob}/roles/${low.id}`);
  s.world.editGuild(null, g, {
    features: ["COMMUNITY"],
    rules_channel_id: ch,
    public_updates_channel_id: ch,
    verification_level: 1,
    explicit_content_filter: 2,
  });
  const set = (role: string) =>
    as(bob, "PUT", `/guilds/${g}/onboarding`, {
      enabled: true,
      prompts: [{ id: "0", title: "Q", options: [{ title: "A", role_ids: [role] }] }],
    });
  expect((await set(mod.id)).body.code).toBe(50013);
  expect((await set(s.world.member(g, BOT)?.roles[0] ?? mod.id)).body.code).toBe(50013);
});

test("a slow automod pattern cannot stop the server", async () => {
  const rule = await ok("POST", `/guilds/${g}/auto-moderation/rules`, {
    name: "Slow",
    event_type: 1,
    trigger_type: 1,
    enabled: true,
    trigger_metadata: { regex_patterns: ["(a+)+$", "b[a4]d"] },
    actions: [{ type: 1 }],
  });
  const start = performance.now();
  expect(
    (await as(bob, "POST", `/channels/${ch}/messages`, { content: `${"a".repeat(60)}!` })).status,
  ).toBe(200);
  expect(performance.now() - start).toBeLessThan(2000);
  await as("system", "PATCH", `/guilds/${g}/auto-moderation/rules/${rule.id}`, {
    trigger_metadata: { regex_patterns: ["b[a4]d"] },
  });
  expect((await as(bob, "POST", `/channels/${ch}/messages`, { content: "so B4D" })).status).toBe(
    400,
  );
});
const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** The start of the next hour, some days from now. */
const soon = (days = 1) => (Math.floor(Date.now() / HOUR) + 1) * HOUR + days * DAY;
const plan = (start: number, more: object = {}) => ({
  name: "Movie",
  privacy_level: 2,
  entity_type: 3,
  entity_metadata: { location: "Park" },
  scheduled_start_time: new Date(start).toISOString(),
  scheduled_end_time: new Date(start + 2 * HOUR).toISOString(),
  ...more,
});
const weekday = (t: number) => (new Date(t).getUTCDay() + 6) % 7;
const EVENTS = () => `/guilds/${g}/scheduled-events`;
const weekly = (start: number, interval = 1) => ({
  recurrence_rule: {
    start: new Date(start).toISOString(),
    frequency: 2,
    interval,
    by_weekday: [weekday(start)],
  },
});

test("a voice event starts by itself, and ends some minutes after the last person left", async () => {
  const voice = s.world.channelsOf(g).find((x) => x.type === 2)!.id;
  const start = soon();
  const e = await ok(
    "POST",
    EVENTS(),
    plan(start, {
      entity_type: 2,
      channel_id: voice,
      entity_metadata: null,
      scheduled_end_time: null,
    }),
  );
  const status = () => s.world.events.get(e.id)!.status;
  s.world.tick(start - 1000);
  expect(status()).toBe(1);
  s.world.setVoice(bob, g, { channel_id: voice });
  s.world.tick(start + 1000);
  expect(status()).toBe(2);
  s.world.tick(start + 3 * HOUR);
  expect(status()).toBe(2); // Somebody is there.
  s.world.setVoice(bob, g, { channel_id: null });
  s.world.tick(start + 3 * HOUR + 1000);
  expect(status()).toBe(2);
  s.world.tick(start + 3 * HOUR + 400_000);
  expect(status()).toBe(3);
});
test("a weekly event comes again next week, with the same id, and the bot sees each step", async () => {
  const c = await bot();
  const start = soon();
  const e = await ok("POST", EVENTS(), plan(start, weekly(start)));
  await control("/event/interest", { user_id: bob, event_id: e.id });
  s.world.tick(start + 1000);
  s.world.tick(start + 2 * HOUR);
  await c.wait(() => c.got.filter((p) => p.t === "GUILD_SCHEDULED_EVENT_UPDATE").length >= 2);
  expect(
    c.got
      .filter((p) => p.t === "GUILD_SCHEDULED_EVENT_UPDATE")
      .map((p) => [p.d.id, p.d.status, Date.parse(p.d.scheduled_start_time)]),
  ).toEqual([
    [e.id, 2, start],
    [e.id, 1, start + 7 * DAY],
  ]);
  const now = (await ok("GET", `${EVENTS()}?with_user_count=true`))[0];
  expect([Date.parse(now.scheduled_end_time), now.user_count]).toEqual([
    start + 7 * DAY + 2 * HOUR,
    1,
  ]);
  // A long time later it is the next one from then, not one of the past.
  s.world.tick(start + 30 * DAY);
  expect(Date.parse(s.world.events.get(e.id)!.start)).toBe(start + 35 * DAY);
});
test("each kind of repeat finds its next day", async () => {
  const next = async (first: string, rule: object) => {
    const start = Date.parse(first);
    const e = await ok(
      "POST",
      EVENTS(),
      plan(start, { recurrence_rule: { start: first, interval: 1, ...rule } }),
    );
    await ok("PATCH", `${EVENTS()}/${e.id}`, { status: 2 });
    const got = (await ok("PATCH", `${EVENTS()}/${e.id}`, { status: 3 })).scheduled_start_time;
    await ok("DELETE", `${EVENTS()}/${e.id}`);
    return new Date(got).toISOString().slice(0, 16);
  };
  expect(
    await next("2099-01-02T18:00:00.000Z", { frequency: 3, by_weekday: [0, 1, 2, 3, 4] }),
  ).toBe("2099-01-05T18:00"); // Friday, then Monday.
  expect(
    await next("2099-01-02T18:00:00.000Z", { frequency: 2, interval: 2, by_weekday: [4] }),
  ).toBe("2099-01-16T18:00");
  expect(
    await next("2099-01-08T18:00:00.000Z", { frequency: 1, by_n_weekday: [{ n: 2, day: 3 }] }),
  ).toBe("2099-02-12T18:00"); // The second Thursday.
  expect(
    await next("2099-01-29T18:00:00.000Z", { frequency: 1, by_n_weekday: [{ n: 5, day: 3 }] }),
  ).toBe("2099-04-30T18:00"); // A month with no fifth Thursday is left out.
  expect(
    await next("2099-07-24T18:00:00.000Z", { frequency: 0, by_month: [7], by_month_day: [24] }),
  ).toBe("2100-07-24T18:00");
});
test("one day of an event can be left out or moved, and the days after it stay the same", async () => {
  const start = soon();
  const e = await ok("POST", EVENTS(), plan(start, weekly(start)));
  const at = (n: number) => new Date(start + n * 7 * DAY).toISOString();
  const now = () => Date.parse(s.world.events.get(e.id)!.start);
  await ok("POST", `${EVENTS()}/${e.id}/exceptions`, {
    original_scheduled_start_time: at(1),
    is_canceled: true,
  });
  await ok("POST", `${EVENTS()}/${e.id}/exceptions`, {
    original_scheduled_start_time: at(2),
    scheduled_start_time: new Date(start + 14 * DAY + HOUR).toISOString(),
    scheduled_end_time: new Date(start + 14 * DAY + 6 * HOUR).toISOString(),
  });
  s.world.tick(start + 2 * HOUR);
  expect(now()).toBe(start + 14 * DAY + HOUR);
  s.world.tick(start + 14 * DAY + 6 * HOUR);
  expect([now(), Date.parse(s.world.events.get(e.id)!.end!)]).toEqual([
    start + 21 * DAY,
    start + 21 * DAY + 2 * HOUR,
  ]);
  // The round that comes next can be left out too.
  await ok("POST", `${EVENTS()}/${e.id}/exceptions`, {
    original_scheduled_start_time: at(3),
    is_canceled: true,
  });
  expect(now()).toBe(start + 28 * DAY);
});
test("cancel stops all rounds, and a wrong rule gives an error", async () => {
  const start = soon();
  const e = await ok("POST", EVENTS(), plan(start, weekly(start)));
  expect((await ok("PATCH", `${EVENTS()}/${e.id}`, { status: 4 })).status).toBe(4);
  expect(await ok("GET", EVENTS())).toEqual([]);
  const bad = async (rule: object) =>
    (
      await s.api(
        "POST",
        EVENTS(),
        plan(start, {
          recurrence_rule: { start: new Date(start).toISOString(), interval: 1, ...rule },
        }),
      )
    ).status;
  expect([
    await bad({ frequency: 2, by_weekday: [0, 1] }),
    await bad({ frequency: 3, by_weekday: [0, 2] }),
    await bad({ frequency: 1, interval: 2, by_n_weekday: [{ n: 1, day: 1 }] }),
    await bad({ frequency: 0, by_month: [7] }),
    await bad({ frequency: 2, count: 3, by_weekday: [1] }),
    await bad({ frequency: 2, by_weekday: "x" }),
  ]).toEqual([400, 400, 400, 400, 400, 400]);
});
