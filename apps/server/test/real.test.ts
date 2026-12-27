// sandcord must answer as real Discord did. See real/record.ts for how the answers were recorded.
import { expect, test } from "bun:test";
import answers from "./real/answers.json";
import { compare } from "./real/compare.ts";
import type { Answer } from "./real/run.ts";
import { onSandcord } from "./real/sandcord.ts";

test("330 requests get the same answers as from real Discord", async () => {
  const different = compare(answers as Answer[], await onSandcord());
  expect(different.map((x) => `${x.step.slice(0, 200)}\n   ${x.differences.join("\n   ")}`)).toEqual([]);
}, 30_000);
