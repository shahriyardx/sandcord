import { expect, test } from "bun:test";
import { packOptions, slashes } from "../src/interact.tsx";

const bot = { id: "1", username: "b", global_name: null, avatar: null, bot: true } as any;
test("each sub-command is its own entry, and menu commands are not in the list", () => {
  const list = slashes([
    { id: "1", application_id: "1", name: "ping", type: 1, description: "Pong", options: [{ type: 3, name: "text" }], bot, default_member_permissions: null },
    { id: "2", application_id: "1", name: "mod", type: 1, description: "", bot, default_member_permissions: null, options: [
      { type: 1, name: "warn", description: "Warns", options: [{ type: 6, name: "who" }] },
      { type: 2, name: "role", description: "", options: [{ type: 1, name: "add", description: "Adds" }] }] },
    { id: "3", application_id: "1", name: "Say hi", type: 2, description: "", bot, default_member_permissions: null },
  ]);
  expect(list.map((x) => [x.name, x.description, x.options.length])).toEqual([["ping", "Pong", 1], ["mod warn", "Warns", 1], ["mod role add", "Adds", 0]]);
});

test("options go out with the right types, and an empty field can ask for suggestions", () => {
  const slash = { path: [{ name: "mod" }], options: [{ type: 3, name: "fruit" }, { type: 4, name: "n" }, { type: 5, name: "ok" }] } as any;
  expect(packOptions(slash, { fruit: "a", n: "3", ok: "false" })).toEqual([{ name: "mod", options: [{ name: "fruit", value: "a" }, { name: "n", value: 3 }, { name: "ok", value: false }] }]);
  expect(packOptions(slash, {}, "fruit")).toEqual([{ name: "mod", options: [{ name: "fruit", value: "", focused: true }] }]);
});
