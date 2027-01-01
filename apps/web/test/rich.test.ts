import { expect, test } from "bun:test";
import { pieces } from "../src/rich.tsx";

test("the message box finds emoji and mentions in the text, and loses no letter", () => {
  const text =
    "hi <:asd:1586494019351871488> <a:run:1586494019351871489>\n<@1586494019351871488> <@&1586494019351871488> <#1586494019351871488> <:bad> :asd:";
  const list = pieces(text);
  expect(list.map((p) => p.raw).join("")).toBe(text);
  expect(list.filter((p) => p.kind).map((p) => [p.kind, p.name ?? "", p.id])).toEqual([
    [":", "asd", "1586494019351871488"],
    ["a:", "run", "1586494019351871489"],
    ["@", "", "1586494019351871488"],
    ["@&", "", "1586494019351871488"],
    ["#", "", "1586494019351871488"],
  ]);
  expect(pieces("")).toEqual([]);
});
