import { expect, test } from "bun:test";
import { listMenu } from "../src/members.tsx";

const guild = {
  id: "1",
  name: "g",
  owner_id: "9",
  members: [{ user: { id: "9" } }, { user: { id: "5" } }, { user: { id: "7", bot: true } }],
} as any;
const bots = [
  { id: "7", username: "in", bot: true },
  { id: "8", username: "out", bot: true },
] as any;
const names = (list: any[]) => list.map((x) => (x === "-" ? x : x.label));

test("the empty space of the member list has the ways to change who is here", () => {
  const menu = listMenu(guild, bots) as any[];
  expect(names(menu)).toEqual([
    "Someone Joins…",
    "Add a Random Person",
    "Fill with Members",
    "Add a Bot",
    "-",
    "Someone Leaves",
    "-",
    "Hide Member List",
  ]);
  expect(names(menu[2].children)).toEqual([
    "5 Members",
    "10 Members",
    "50 Members",
    "100 Members",
    "500 Members",
    "-",
    "Choose How Many…",
  ]);
  // Only a bot that is not here yet.
  expect(names(menu[3].children)).toEqual(["out"]);
});
test("what cannot happen is not in the menu", () => {
  const alone = { ...guild, members: [{ user: { id: "9" } }] };
  expect(names(listMenu(alone, []) as any[])).toEqual([
    "Someone Joins…",
    "Add a Random Person",
    "Fill with Members",
    "-",
    "Hide Member List",
  ]);
});
