import { expect, test } from "bun:test";

(globalThis as any).localStorage ??= { getItem: () => null, setItem() {} };
(globalThis as any).location ??= new URL(
  "http://localhost:4500/admin",
) /* Not the Discord page: other tests in this process would then need a browser history. */;
const { searchQuery } = await import("../src/chat.tsx");
const { INVITE } = await import("../src/extras.tsx");

test("the search box reads filters and leaves the words", () => {
  const g = {
    members: [{ user: { id: "7", username: "ann", global_name: "Ann B" }, nick: null }],
    channels: [{ id: "9", name: "general" }],
    threads: [],
  } as any;
  expect(searchQuery('from:"Ann B" hello in:#general has:link world', g)).toBe(
    "author_id=7&channel_id=9&has=link&content=hello+world",
  );
  expect(searchQuery("from:nobody", g)).toBe("author_id=0");
  expect(searchQuery("before:2015-01-02", g)).toBe(`max_id=${86400000n << 22n}`);
  expect(searchQuery("before:nonsense", g)).toBe("max_id=0");
});
test("finds invite links", () => {
  expect(
    [
      ..."discord.gg/abc http://localhost:4500/invite/Xy-1 https://evil.example/invite/no".matchAll(
        INVITE,
      ),
    ].map((m) => m[1]),
  ).toEqual(["abc", "Xy-1"]);
});
