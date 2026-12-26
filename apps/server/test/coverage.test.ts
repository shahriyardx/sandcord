// Each API call that version 1 promises must have an answer.
import { expect, test } from "bun:test";
import { setup } from "./helpers.ts";
import { routes } from "./spec.ts";

/** Calls that later versions bring. Remove a line when its version is done. */
const later = [
  /webhook|interaction|invite|thread|emoji|sticker|poll|scheduled-event|auto-moderation|integration|template|welcome-screen|onboarding|widget|preview|vanity|new-member|incident|insight/,
  /soundboard|stage-instance|\/voice\/regions|\/send-soundboard/, /lobb|entitlement|sku|subscription|role-connection|activity|partner-sdk|\/oauth2\/(?!applications)|attachments|connections/,
  /commands\/|\/followers|\/recipients|\/users\/@me\/guilds\/.*\/member|\/crosspost|\/messages\/search|join-request|\/requests|\/applications\/\{application_id\}\/(?!commands)|\/channels\/\{channel_id\}\/(users|tags)/,
];

test("no promised call is missing", async () => {
  const s = setup(), missing: string[] = [];
  for (const { method, path } of routes) {
    if (later.some((x) => x.test(path))) continue;
    const url = path.replace(/\{[^}]+\}/g, "111111111111111111");
    const r = await fetch(`${s.url}/api/v10${url}`, { method, headers: { authorization: `Bot ${Buffer.from("111111111111111111").toString("base64url")}.a.b`, "content-type": "application/json" }, body: method === "GET" ? undefined : "{}" });
    const text = await r.text();
    if (text.includes("not supported yet") || r.status >= 500) missing.push(`${method} ${path} ${r.status}`);
  }
  await s.stop();
  expect(missing).toEqual([]);
});
