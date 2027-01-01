import { expect, test } from "bun:test";
import { check } from "./spec.ts";

test("the shape check finds bad answers", () => {
  expect(check("GET", "/users/@me", 200, {}).length).toBeGreaterThan(0);
  expect(check("DELETE", "/channels/1/messages/2", 200, null)).toEqual([
    "DELETE /channels/{channel_id}/messages/{message_id} must not give 200, only 204, 429, 4XX",
  ]);
  expect(check("GET", "/nope", 200, {})).toEqual(["Discord has no GET /nope"]);
});
