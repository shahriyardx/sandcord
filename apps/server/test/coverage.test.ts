// Each call in Discord's official API file must have an answer.
import { expect, test } from "bun:test";
import { setup } from "./helpers.ts";
import { routes } from "./spec.ts";

test("no promised call is missing", async () => {
  const s = setup();
  const missing: string[] = [];
  for (const { method, path } of routes) {
    const url = path.replace(/\{[^}]+\}/g, "111111111111111111");
    const r = await fetch(`${s.url}/api/v10${url}`, {
      method,
      headers: {
        authorization: `Bot ${Buffer.from("111111111111111111").toString("base64url")}.a.b`,
        "content-type": "application/json",
      },
      body: method === "GET" ? undefined : "{}",
    });
    const text = await r.text();
    if (text.includes("not supported yet") || r.status >= 500) {
      missing.push(`${method} ${path} ${r.status}`);
    }
  }
  await s.stop();
  expect(missing).toEqual([]);
});
