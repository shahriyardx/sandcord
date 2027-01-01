import { expect, test } from "bun:test";
import { findSlashes, problem } from "../src/command.tsx";
import { packOptions, slashes } from "../src/interact.tsx";

const bot = { id: "1", username: "b", global_name: null, avatar: null, bot: true } as any;
test("each sub-command is its own entry, and menu commands are not in the list", () => {
  const list = slashes([
    {
      id: "1",
      application_id: "1",
      name: "ping",
      type: 1,
      description: "Pong",
      options: [{ type: 3, name: "text" }],
      bot,
      default_member_permissions: null,
    },
    {
      id: "2",
      application_id: "1",
      name: "mod",
      type: 1,
      description: "",
      bot,
      default_member_permissions: null,
      options: [
        { type: 1, name: "warn", description: "Warns", options: [{ type: 6, name: "who" }] },
        {
          type: 2,
          name: "role",
          description: "",
          options: [{ type: 1, name: "add", description: "Adds" }],
        },
      ],
    },
    {
      id: "3",
      application_id: "1",
      name: "Say hi",
      type: 2,
      description: "",
      bot,
      default_member_permissions: null,
    },
  ]);
  expect(list.map((x) => [x.name, x.description, x.options.length])).toEqual([
    ["ping", "Pong", 1],
    ["mod warn", "Warns", 1],
    ["mod role add", "Adds", 0],
  ]);
});

test("options go out with the right types, and an empty field can ask for suggestions", () => {
  const slash = {
    path: [{ name: "mod" }],
    options: [
      { type: 3, name: "fruit" },
      { type: 4, name: "n" },
      { type: 5, name: "ok" },
    ],
  } as any;
  expect(packOptions(slash, { fruit: "a", n: "3", ok: "false" })).toEqual([
    {
      name: "mod",
      options: [
        { name: "fruit", value: "a" },
        { name: "n", value: 3 },
        { name: "ok", value: false },
      ],
    },
  ]);
  expect(packOptions(slash, {}, "fruit")).toEqual([
    { name: "mod", options: [{ name: "fruit", value: "", focused: true }] },
  ]);
});

test("the list of commands: names that start with the text come first, each bot has its own part", () => {
  const cmd = (id: string, name: string, app = "1") => ({
    id,
    application_id: app,
    name,
    type: 1,
    description: "",
    options: [],
    bot: { ...bot, id: app },
    default_member_permissions: null,
  });
  const list = [
    cmd("1", "warn"),
    cmd("2", "ban", "2"),
    cmd("3", "unwarn"),
    cmd("4", "warns", "2"),
  ] as any;
  expect(findSlashes(list, "/").map((x) => x.name)).toEqual(["unwarn", "warn", "ban", "warns"]);
  expect(findSlashes(list, "/WARN").map((x) => x.name)).toEqual(["warn", "warns", "unwarn"]);
  expect(findSlashes(list, "/nothing")).toEqual([]);
});

test("a wrong value gets the words that Discord uses, before the command goes out", () => {
  const o = (type: number, more: object = {}) => ({ name: "x", type, ...more }) as any;
  expect(problem(o(3, { required: true }), "", false)).toBe(
    "This option is required. Specify a value.",
  );
  expect(problem(o(3), "", false)).toBeNull();
  expect(problem(o(3, { min_length: 3 }), "ab", false)).toBe("Input at least 3 characters.");
  expect(problem(o(3, { max_length: 3 }), "abcd", false)).toBe("Input at most 3 characters.");
  expect(problem(o(4), "1.5", false)).toBe("Input a valid integer.");
  expect(problem(o(10), "1.5", false)).toBeNull();
  expect(problem(o(10), "one", false)).toBe("Input a valid number.");
  expect(problem(o(4, { min_value: 0 }), "-1", false)).toBe("Input a number that is at least 0.");
  expect(problem(o(4, { max_value: 9 }), "10", false)).toBe("Input a number that is at most 9.");
  // Text in a list option counts only when the person chose a line of the list.
  expect(problem(o(6), "ali", false)).toBe("Input a valid user.");
  expect(problem(o(6), "123", true)).toBeNull();
  expect(problem(o(5), "maybe", false)).toBe("Input a valid boolean.");
  expect(problem(o(3, { choices: [{ name: "Red", value: "r" }] }), "blue", false)).toBe(
    "Input a valid choice.",
  );
  expect(problem(o(3, { autocomplete: true }), "my own words", false)).toBeNull();
});
