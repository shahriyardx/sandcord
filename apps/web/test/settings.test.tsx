import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SlowNote } from "../src/chat.tsx";
import { born } from "../src/safety.tsx";

test("the slow mode note shows the wait, and says when a person can skip it", () => {
  const note = (free: boolean, left: number) =>
    renderToStaticMarkup(<SlowNote seconds={3725} free={free} left={left} />);
  expect(note(false, 64.2)).toContain("1:05");
  expect(note(false, 3725)).toContain("1:02:05");
  expect(note(false, -3)).toContain("Slowmode is enabled.");
  expect(note(true, 60)).toContain("but you are immune");
});
test("an ID tells when Discord made it", () => {
  expect(new Date(born("175928847299117063")).toISOString()).toBe("2016-04-30T11:18:25.796Z");
});
