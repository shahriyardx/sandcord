import { expect, test } from "bun:test";
import { P } from "../../server/src/permissions.ts";
import { loginAddress } from "../src/apps.tsx";
import { RIGHTS } from "../src/portal.tsx";

test("the permission list has every permission of Discord, and none that does not exist", () => {
  const shown = new Set(RIGHTS.flatMap(([, list]) => list.map(([, key]) => key)));
  expect([...shown].filter((k) => !(k in P))).toEqual([]);
  expect(Object.keys(P).filter((k) => !shown.has(k as any))).toEqual([]);
});
test("the address holds the chosen rights only when it adds a bot", () => {
  const q = (scopes: string[]) =>
    new URL(loginAddress("http://x", "1", scopes, "http://y", "2048")).searchParams;
  expect(q(["bot"]).get("permissions")).toBe("2048");
  expect(q(["identify"]).has("permissions")).toBe(false);
});
