import { afterEach, beforeEach, expect, test } from "bun:test";
import { BOT, Client, setup } from "./helpers.ts";

let s: ReturnType<typeof setup>, you: string, bob: string, ch: string, g: string;
beforeEach(() => { s = setup(); you = s.userId("you"); bob = s.userId("bob"); ch = s.channelId; g = s.guildId; });
afterEach(() => s.stop());
const ALL = 0x3ffffff;
const ok = async (method: string, path: string, body?: unknown) => { const r = await s.api(method, path, body); if (r.status >= 300) throw new Error(`${method} ${path} gave ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const as = async (who: string, method: string, path: string, body?: unknown) => { const r = await fetch(`${s.url}/fakecord/as/${who}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; };
const control = async (path: string, body: object) => { const r = await fetch(`${s.url}/fakecord${path}`, { method: "POST", body: JSON.stringify(body) }); return { status: r.status, body: await r.json() as any }; };
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const bot = async () => { const c = await new Client(s.url).login(ALL); await c.event("GUILD_CREATE"); return c; };

// ---- Threads ----
test("a thread from a message: same id, events, starter message, members, archive and delete", async () => {
  const c = await bot(), m = await ok("POST", `/channels/${ch}/messages`, { content: "topic" });
  const t = await ok("POST", `/channels/${ch}/messages/${m.id}/threads`, { name: "Talk", auto_archive_duration: 60 });
  expect([t.id, t.type, t.parent_id, t.owner_id]).toEqual([m.id, 11, ch, BOT]);
  expect((await c.event("THREAD_CREATE")).d).toMatchObject({ id: t.id, newly_created: true, guild_id: g });
  expect(await ok("GET", `/channels/${ch}/messages/${m.id}`)).toMatchObject({ flags: 32, thread: { id: t.id } });
  expect((await ok("GET", `/channels/${t.id}/messages`))[0]).toMatchObject({ type: 21, referenced_message: { content: "topic" } });
  expect((await s.api("POST", `/channels/${ch}/messages/${m.id}/threads`, { name: "x" })).body.code).toBe(160004);

  expect((await as(bob, "POST", `/channels/${t.id}/messages`, { content: "hi" })).status).toBe(200);
  expect((await c.wait((p) => p.t === "THREAD_MEMBERS_UPDATE" && p.d.added_members?.some((x: any) => x.user_id === bob))).d.member_count).toBe(2);
  expect((await ok("GET", `/channels/${t.id}/thread-members?with_member=true`)).map((x: any) => x.member.user.id).sort()).toEqual([BOT, bob].sort());
  await ok("DELETE", `/channels/${t.id}/thread-members/${bob}`);
  await ok("PUT", `/channels/${t.id}/thread-members/${bob}`);
  expect((await s.api("GET", `/channels/${t.id}/thread-members/${you}`)).status).toBe(404);

  expect((await ok("GET", `/guilds/${g}/threads/active`)).threads.map((x: any) => x.id)).toEqual([t.id]);
  await ok("PATCH", `/channels/${t.id}`, { archived: true, locked: true, name: "Done" });
  expect((await c.event("THREAD_UPDATE")).d).toMatchObject({ name: "Done", thread_metadata: { archived: true, locked: true } });
  expect((await as(bob, "POST", `/channels/${t.id}/messages`, { content: "late" })).body.code).toBe(50083);
  expect((await ok("GET", `/guilds/${g}/threads/active`)).threads).toEqual([]);
  expect((await ok("GET", `/channels/${ch}/threads/archived/public`)).threads.map((x: any) => x.name)).toEqual(["Done"]);
  await ok("PATCH", `/channels/${t.id}`, { archived: false, locked: false });
  await ok("DELETE", `/channels/${t.id}`);
  expect((await c.event("THREAD_DELETE")).d).toEqual({ id: t.id, guild_id: g, parent_id: ch, type: 11 });
  expect((await ok("GET", `/guilds/${g}/channels`)).some((x: any) => x.id === t.id)).toBe(false);
  c.ws.close();
});

test("a private thread is hidden from others, and a thread with no message leaves a notice", async () => {
  const t = await ok("POST", `/channels/${ch}/threads`, { name: "secret", type: 12, invitable: false });
  expect((await as(bob, "GET", `/channels/${t.id}`)).body.code).toBe(50001);
  await ok("PUT", `/channels/${t.id}/thread-members/${bob}`);
  expect((await as(bob, "GET", `/channels/${t.id}`)).status).toBe(200);
  expect((await as(bob, "GET", `/channels/${ch}/users/@me/threads/archived/private`)).body.threads).toEqual([]);
  await ok("PATCH", `/channels/${t.id}`, { archived: true });
  expect((await as(bob, "GET", `/channels/${ch}/users/@me/threads/archived/private`)).body.threads.length).toBe(1);
  expect((await ok("GET", `/channels/${ch}/threads/archived/private`)).threads.length).toBe(1);
  await ok("POST", `/channels/${ch}/threads`, { name: "open", type: 11 });
  expect((await ok("GET", `/channels/${ch}/messages?limit=1`))[0]).toMatchObject({ type: 18, content: "open" });
});

test("a quiet thread archives itself, and a new message opens it again", async () => {
  const t = await ok("POST", `/channels/${ch}/threads`, { name: "q", type: 11, auto_archive_duration: 60 });
  s.world.tick(Date.now() + 61 * 60_000);
  expect((await ok("GET", `/channels/${t.id}`)).thread_metadata.archived).toBe(true);
  await as(bob, "POST", `/channels/${t.id}/messages`, { content: "back" });
  expect((await ok("GET", `/channels/${t.id}`)).thread_metadata.archived).toBe(false);
});

test("a forum takes posts with tags and no plain messages", async () => {
  const f = await ok("POST", `/guilds/${g}/channels`, { name: "Help Me", type: 15, available_tags: [{ name: "bug", emoji_name: "🐛" }, { name: "solved", moderated: true }], default_reaction_emoji: { emoji_name: "👍" } });
  expect(f.available_tags.map((t: any) => t.name)).toEqual(["bug", "solved"]);
  expect((await s.api("POST", `/channels/${f.id}/messages`, { content: "x" })).body.code).toBe(50008);
  const p = await ok("POST", `/channels/${f.id}/threads`, { name: "It breaks", applied_tags: [f.available_tags[0].id], message: { content: "help" } });
  expect(p).toMatchObject({ applied_tags: [f.available_tags[0].id], message: { id: p.id, content: "help" } });
  expect((await ok("GET", `/channels/${f.id}/threads/search?name=breaks`)).total_results).toBe(1);
  expect((await as(bob, "POST", `/channels/${f.id}/threads`, { name: "x", applied_tags: [f.available_tags[1].id], message: { content: "x" } })).status).toBe(403);
  await ok("PATCH", `/channels/${p.id}`, { flags: 2 });
  expect((await ok("GET", `/channels/${p.id}`)).flags).toBe(2);
  const kept = (await ok("PATCH", `/channels/${f.id}`, { available_tags: [{ ...f.available_tags[0], name: "crash" }] })).available_tags;
  expect(kept).toEqual([{ ...f.available_tags[0], name: "crash" }]);
});

test("a bot that gets access to a channel gets its threads", async () => {
  await ok("GET", "/users/@me");
  const role = s.world.member(g, BOT)!.roles[0]!;
  await as("system", "PUT", `/channels/${ch}/permissions/${role}`, { type: 0, allow: "0", deny: "1024" });
  await as(you, "POST", `/channels/${ch}/threads`, { name: "t", type: 11 });
  const c = await bot();
  expect((await c.event("GUILD_CREATE")).d.threads).toEqual([]);
  await as("system", "DELETE", `/channels/${ch}/permissions/${role}`);
  expect((await c.event("THREAD_LIST_SYNC")).d).toMatchObject({ guild_id: g, channel_ids: [ch], threads: [{ name: "t" }] });
  c.ws.close();
});

// ---- Emoji and stickers ----
test("server emoji: create, event, use in a reaction, change, delete, and the picture", async () => {
  const c = await bot(), e = await ok("POST", `/guilds/${g}/emojis`, { name: "party", image: PNG });
  expect((await c.event("GUILD_EMOJIS_UPDATE")).d.emojis[0].name).toBe("party");
  expect((await fetch(`${s.url}/cdn/emojis/${e.id}.webp?size=64`)).headers.get("content-type")).toBe("image/png");
  const m = await ok("POST", `/channels/${ch}/messages`, { content: `<:party:${e.id}>` });
  await ok("PUT", `/channels/${ch}/messages/${m.id}/reactions/party%3A${e.id}/@me`);
  expect((await c.event("MESSAGE_REACTION_ADD")).d.emoji).toMatchObject({ id: e.id, name: "party" });
  expect((await ok("GET", `/channels/${ch}/messages/${m.id}`)).reactions[0].emoji.id).toBe(e.id);
  expect((await s.api("PUT", `/channels/${ch}/messages/${m.id}/reactions/no%3A123456789012345678/@me`)).body.code).toBe(10014);
  expect((await ok("PATCH", `/guilds/${g}/emojis/${e.id}`, { name: "fiesta" })).name).toBe("fiesta");
  expect((await ok("GET", `/guilds/${g}/emojis`)).length).toBe(1);
  await ok("DELETE", `/guilds/${g}/emojis/${e.id}`);
  expect((await s.api("GET", `/guilds/${g}/emojis/${e.id}`)).body.code).toBe(10014);
  const a = await ok("POST", `/applications/${BOT}/emojis`, { name: "mine", image: PNG });
  expect((await ok("GET", `/applications/${BOT}/emojis`)).items.map((x: any) => x.id)).toEqual([a.id]);
  c.ws.close();
});

test("stickers: upload, send, and the built-in pack", async () => {
  const form = new FormData();
  for (const [k, v] of Object.entries({ name: "wave", tags: "👋", description: "hello" })) form.set(k, v);
  form.set("file", new File([Buffer.from(PNG.split(",")[1]!, "base64")], "w.png", { type: "image/png" }));
  const st: any = await (await fetch(`${s.url}/api/v10/guilds/${g}/stickers`, { method: "POST", body: form, headers: { authorization: `Bot ${(await import("./helpers.ts")).TOKEN}` } })).json();
  expect(st).toMatchObject({ name: "wave", format_type: 1, type: 2 });
  expect((await ok("POST", `/channels/${ch}/messages`, { sticker_ids: [st.id] })).sticker_items).toEqual([{ id: st.id, name: "wave", format_type: 1 }]);
  const pack = (await ok("GET", "/sticker-packs")).sticker_packs[0];
  expect((await ok("GET", `/stickers/${pack.stickers[0].id}`)).pack_id).toBe(pack.id);
  expect((await ok("PATCH", `/guilds/${g}/stickers/${st.id}`, { name: "waves" })).name).toBe("waves");
  await ok("DELETE", `/guilds/${g}/stickers/${st.id}`);
  expect(await ok("GET", `/guilds/${g}/stickers`)).toEqual([]);
});

// ---- Polls and forwards ----
test("poll: vote, change the vote, count, end", async () => {
  const c = await bot();
  const m = await ok("POST", `/channels/${ch}/messages`, { poll: { question: { text: "Best?" }, answers: [{ poll_media: { text: "A" } }, { poll_media: { text: "B", emoji: { name: "🐝" } } }], duration: 1 } });
  expect(m.poll.results).toEqual({ is_finalized: false, answer_counts: [] });
  expect((await control("/poll/vote", { user_id: bob, channel_id: ch, message_id: m.id, answer_ids: [1] })).status).toBe(200);
  expect((await c.event("MESSAGE_POLL_VOTE_ADD")).d).toEqual({ user_id: bob, channel_id: ch, message_id: m.id, guild_id: g, answer_id: 1 });
  await control("/poll/vote", { user_id: bob, channel_id: ch, message_id: m.id, answer_ids: [2] });
  await c.event("MESSAGE_POLL_VOTE_REMOVE");
  expect((await control("/poll/vote", { user_id: bob, channel_id: ch, message_id: m.id, answer_ids: [1, 2] })).status).toBe(400);
  expect((await ok("GET", `/channels/${ch}/polls/${m.id}/answers/2`)).users[0].id).toBe(bob);
  const end = await ok("POST", `/channels/${ch}/polls/${m.id}/expire`);
  expect(end.poll.results).toEqual({ is_finalized: true, answer_counts: [{ id: 2, count: 1, me_voted: false }] });
  expect((await ok("GET", `/channels/${ch}/messages?limit=1`))[0]).toMatchObject({ type: 46, embeds: [{ type: "poll_result" }] });
  expect((await control("/poll/vote", { user_id: you, channel_id: ch, message_id: m.id, answer_ids: [1] })).body.code).toBe(520001);
  c.ws.close();
});

test("forward keeps a copy of the message", async () => {
  const other = await ok("POST", `/guilds/${g}/channels`, { name: "b" }), m = await ok("POST", `/channels/${ch}/messages`, { content: "news" });
  const f = await ok("POST", `/channels/${other.id}/messages`, { message_reference: { type: 1, channel_id: ch, message_id: m.id } });
  await ok("DELETE", `/channels/${ch}/messages/${m.id}`);
  expect(await ok("GET", `/channels/${other.id}/messages/${f.id}`)).toMatchObject({ content: "", message_reference: { type: 1, channel_id: ch }, message_snapshots: [{ message: { content: "news" } }] });
});

// ---- Webhooks ----
const hookCall = async (path: string, init: RequestInit = {}) => { const r = await fetch(`${s.url}/api/v10${path}`, init); const t = await r.text(); return { status: r.status, body: t && r.headers.get("content-type") === "application/json" ? JSON.parse(t) : t }; };
const say = (path: string, body: unknown, headers = {}) => hookCall(path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });

test("webhook: make, post with a name of its own, edit, delete", async () => {
  const c = await bot(), h = await ok("POST", `/channels/${ch}/webhooks`, { name: "News", avatar: PNG }), at = `/webhooks/${h.id}/${h.token}`;
  expect(h).toMatchObject({ type: 1, name: "News", channel_id: ch, guild_id: g, application_id: BOT });
  expect((await c.event("WEBHOOKS_UPDATE")).d).toEqual({ guild_id: g, channel_id: ch });
  expect((await say(at, { content: "quiet" })).status).toBe(204);
  const m = (await say(`${at}?wait=true`, { content: "hi @everyone", username: "Robo", avatar_url: "https://example.com/a.png" })).body;
  expect(m).toMatchObject({ content: "hi @everyone", mention_everyone: true, webhook_id: h.id, author: { id: h.id, username: "Robo", bot: true } });
  const pic = await fetch(`${s.url}/cdn/avatars/${h.id}/${m.author.avatar}.png`, { redirect: "manual" });
  expect(pic.headers.get("location")).toBe("https://example.com/a.png");
  const seen = (await c.wait((p) => p.t === "MESSAGE_CREATE" && p.d.id === m.id)).d;
  expect([seen.member, seen.webhook_id]).toEqual([undefined, h.id]);
  expect((await hookCall(`${at}/messages/${m.id}`, { method: "PATCH", body: '{"content":"new"}', headers: { "content-type": "application/json" } })).body.content).toBe("new");
  expect((await hookCall(`${at}/messages/${m.id}`, { method: "DELETE" })).status).toBe(204);
  expect((await say(`/webhooks/${h.id}/${"x".repeat(68)}`, { content: "x" })).body.code).toBe(50027);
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
  const f = await ok("POST", `/guilds/${g}/channels`, { name: "forum", type: 15 }), h = await ok("POST", `/channels/${f.id}/webhooks`, { name: "F" }), at = `/webhooks/${h.id}/${h.token}`;
  expect((await say(at, { content: "x" })).body.code).toBe(220001);
  const m = (await say(`${at}?wait=true`, { content: "first", thread_name: "Post" })).body;
  expect((await ok("GET", `/channels/${m.id}`)).name).toBe("Post");
  expect((await say(`${at}?wait=true&thread_id=${m.channel_id}`, { content: "second" })).body.channel_id).toBe(m.channel_id);
  const c = await bot(), b = (await say(`${at}?wait=true&thread_id=${m.channel_id}`, { content: "b", components: [{ type: 1, components: [{ type: 2, style: 1, label: "go", custom_id: "go" }] }] })).body;
  void control("/interaction", { user_id: bob, channel_id: m.channel_id, type: 3, message_id: b.id, custom_id: "go" });
  const i = (await c.event("INTERACTION_CREATE")).d;
  expect(i.data.custom_id).toBe("go");
  await say(`/interactions/${i.id}/${i.token}/callback`, { type: 7, data: { content: "done" } });
  expect((await ok("GET", `/channels/${m.channel_id}/messages/${b.id}`)).content).toBe("done");
  c.ws.close();
});

test("webhook takes the formats of Slack and GitHub", async () => {
  const h = await ok("POST", `/channels/${ch}/webhooks`, { name: "G" }), at = `/webhooks/${h.id}/${h.token}`, last = async () => (await ok("GET", `/channels/${ch}/messages?limit=1`))[0];
  expect(await say(`${at}/slack`, { text: "yo", username: "slack", attachments: [{ title: "T", text: "body", color: "#ff0000" }] })).toMatchObject({ status: 200, body: "ok" });
  expect(await last()).toMatchObject({ content: "yo", author: { username: "slack" }, embeds: [{ title: "T", description: "body", color: 0xff0000 }] });
  const sender = { id: 1, login: "octo", html_url: "https://github.com/octo", avatar_url: "https://example.com/o.png" }, repository = { id: 1, name: "r", full_name: "octo/r", html_url: "https://github.com/octo/r" };
  expect((await say(`${at}/github`, { sender, repository, ref: "refs/heads/main", compare: "https://github.com/c", commits: [{ id: "abcdef123456", url: "https://github.com/x", message: "Fix it\n\nmore", author: { name: "Octo", username: "octo" } }] }, { "x-github-event": "push" })).status).toBe(204);
  expect((await last()).embeds[0]).toMatchObject({ title: "[r:main] 1 new commit", description: "[`abcdef1`](https://github.com/x) Fix it - octo", author: { name: "octo" } });
});

test("a followed channel gets published messages", async () => {
  const news = await ok("POST", `/guilds/${g}/channels`, { name: "news", type: 5 });
  const f = await ok("POST", `/channels/${news.id}/followers`, { webhook_channel_id: ch });
  expect((await ok("GET", `/channels/${ch}/messages?limit=1`))[0].type).toBe(12);
  expect(await ok("GET", `/webhooks/${f.webhook_id}`)).toMatchObject({ type: 2, source_channel: { id: news.id, name: "news" } });
  const m = await ok("POST", `/channels/${news.id}/messages`, { content: "big" });
  expect((await ok("POST", `/channels/${news.id}/messages/${m.id}/crosspost`)).flags).toBe(1);
  expect((await ok("GET", `/channels/${ch}/messages?limit=1`))[0]).toMatchObject({ content: "big", flags: 2, author: { username: "Test Server #news" }, message_reference: { channel_id: news.id, message_id: m.id } });
  expect((await s.api("POST", `/channels/${news.id}/messages/${m.id}/crosspost`)).body.code).toBe(40033);
});

// ---- Invites and templates ----
test("invite: make, look at it, join with it, count the use, and the end of it", async () => {
  const c = await bot(), i = await ok("POST", `/channels/${ch}/invites`, { max_uses: 1, max_age: 60, unique: true });
  expect(i).toMatchObject({ type: 0, uses: 0, max_uses: 1, max_age: 60, inviter: { id: BOT }, channel: { id: ch }, guild: { id: g } });
  expect((await c.event("INVITE_CREATE")).d).toMatchObject({ code: i.code, guild_id: g, channel_id: ch, max_uses: 1, uses: 0 });
  expect(await ok("GET", `/invites/${i.code}?with_counts=true`)).toMatchObject({ code: i.code, approximate_member_count: 5 });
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
  expect(await ok("GET", `/guilds/${g}/vanity-url`)).toEqual({ code: null, uses: 0 });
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
  const names = (id: string) => s.world.channelsOf(id).map((x) => x.name).sort(), roles = (id: string) => s.world.rolesOf(id).filter((r) => !r.bot_id).map((r) => `${r.name} ${r.position}`).sort();
  expect(names(made.id)).toEqual(names(g));
  expect(roles(made.id).length).toBe(roles(g).length);
  const child = s.world.channelsOf(made.id).find((x) => x.name === "general")!;
  expect(s.world.channels.get(child.parent_id!)!.guild_id).toBe(made.id);
  expect((await ok("GET", `/guilds/templates/${t.code}`)).usage_count).toBe(1);
  await ok("DELETE", `/guilds/${g}/templates/${t.code}`);
  expect((await s.api("GET", `/guilds/templates/${t.code}`)).body.code).toBe(10057);
});
