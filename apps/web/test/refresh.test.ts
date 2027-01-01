import { afterEach, expect, test } from "bun:test";
import { refresh } from "../src/api.ts";
import { fresh, get, set } from "../src/store.ts";

const real = globalThis.fetch;
const user = (id: string) => ({ id, username: id, bot: false });
let users: any[] = [];
let hold: Promise<void> | null = null;
const view = (id: string) => ({ me: user(id), guilds: [], dms: [] });
const start = () => {
  globalThis.fetch = (async (url: string) => {
    const who = /view\/(.+)/.exec(url)?.[1];
    const body = url.endsWith("/state") ? { users, guilds: [], bots: [] } : who ? view(who) : [];
    if (who && hold) {
      await hold;
    }
    return Response.json(body);
  }) as any;
};
afterEach(() => {
  globalThis.fetch = real;
  hold = null;
  set({ me: null, view: null, server: null });
});

test("after 'delete everything' the page takes a new person", async () => {
  start();
  users = [user("new")];
  set({ me: "old", view: view("old") as any });
  await refresh();
  expect([get().me, get().view!.me.id]).toEqual(["new", "new"]);
});
test("a slow answer for the last person does not undo a switch", async () => {
  start();
  users = [user("a"), user("b")];
  set({ me: "a", view: view("a") as any });
  let go!: () => void;
  hold = new Promise((f) => {
    go = f;
  });
  const slow = refresh();
  await Bun.sleep(5);
  set({ me: "b", view: null }); // The switch.
  go();
  await slow;
  expect(get().me).toBe("b");
});
test("messages show the new name and picture of a person, but a webhook keeps its own", () => {
  const people = [{ ...user("b"), username: "new", avatar: "pic" }] as any[];
  const old = { ...user("b"), username: "old", avatar: null };
  const m = {
    id: "1",
    author: old,
    mentions: [old],
    referenced_message: { id: "0", author: old, mentions: [] },
    interaction_metadata: { user: old },
  } as any;
  const now = fresh(m, people);
  expect([
    now.author.avatar,
    now.mentions[0]!.username,
    now.referenced_message!.author.username,
    now.interaction_metadata!.user.username,
  ]).toEqual(["pic", "new", "new", "new"]);
  expect(fresh({ ...m, webhook_id: "9" }, people).author.username).toBe("old");
  expect(fresh({ ...m, author: user("gone") }, people).author.username).toBe("gone"); // A person that does not exist any more.
});
