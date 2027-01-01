import { afterEach, expect, test } from "bun:test";
import { get, isMuted, mute, set } from "../src/store.ts";

afterEach(() => set({ me: null, muted: {}, unread: {} }));
test("a muted channel or category is quiet, only for the person that muted it", () => {
  set({ me: "1", unread: { c: 0, d: 2 } });
  mute("c", 0);
  mute("cat", 15);
  const c = { id: "c", parent_id: null };
  const child = { id: "x", parent_id: "cat" };
  expect([isMuted(get(), c), isMuted(get(), child), get().unread]).toEqual([true, true, { d: 2 }]);
  set({ me: "2" });
  expect([isMuted(get(), c), isMuted(get(), child)]).toEqual([false, false]);
  set({ me: "1" });
  mute("c", null);
  expect(isMuted(get(), c)).toBe(false);
  set({ muted: { "1:c": Date.now() - 1, "1:g": 0 } }); // The time is over, but the server is still muted.
  expect([isMuted(get(), c), isMuted(get(), { ...c, guild_id: "g" })]).toEqual([false, true]);
});
