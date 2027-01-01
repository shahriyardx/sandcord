import { expect, test } from "bun:test";
import { loginAddress, readLink } from "../src/apps.tsx";

test("a login address goes there and back", () => {
  const url = loginAddress(
    "http://localhost:4500",
    "111111111111111111",
    ["identify", "guilds"],
    "http://localhost:3000/a?b=1",
  );
  expect(readLink(new URL(url).search)).toEqual({
    client_id: "111111111111111111",
    response_type: "code",
    redirect_uri: "http://localhost:3000/a?b=1",
    scope: "identify guilds",
  });
  expect(readLink("?evil=1&state=x")).toEqual({ state: "x" });
});
test("a link that only adds a bot needs no address to go back to", () => {
  const q = new URL(loginAddress("http://x", "1", ["bot"], "http://y")).searchParams;
  expect([q.has("redirect_uri"), q.get("permissions")]).toEqual([false, "8"]);
});
