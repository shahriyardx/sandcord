import { afterEach, expect, test } from "bun:test";
import { get, isMuted, mute, set } from "../src/store.ts";

afterEach(() => set({ me: null, muted: {}, unread: {} }));
test("a muted channel or category is quiet, only for the person that muted it", () => {
  set({ me: "1", unread: { c: 0, d: 2 } });
  mute("c", true); mute("cat", true);
  const c = { id: "c", parent_id: null }, child = { id: "x", parent_id: "cat" };
  expect([isMuted(get(), c), isMuted(get(), child), get().unread]).toEqual([true, true, { d: 2 }]);
  set({ me: "2" });
  expect([isMuted(get(), c), isMuted(get(), child)]).toEqual([false, false]);
  set({ me: "1" }); mute("c", false);
  expect(isMuted(get(), c)).toBe(false);
});
