// What a person sees in the terminal.
import { expect, test } from "bun:test";
import { line, screen } from "../src/screen.ts";

const info = {
  version: "1.2.3",
  page: "http://localhost:4500",
  bot: "http://127.0.0.1:4500",
  data: "/home/ann/.sandcord",
};
const bare = (s: string) => s.replace(/\x1b\[[\d;]*m/g, "");
test("a terminal gets the big name, and no line is wider than the terminal", () => {
  for (const width of [120, 80, 50, 49]) {
    const text = screen(info, { art: true, color: true, width });
    const lines = bare(text).split("\n");
    expect(/[▀▄█]/.test(text)).toBe(width >= 50);
    expect(text).not.toMatch(/[\u2800-\u28ff]/);
    expect(text).toContain("\x1b[");
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(width);
    for (const part of [
      "http://localhost:4500/admin",
      "http://127.0.0.1:4500",
      "1.2.3",
      "/home/ann/.sandcord",
      "Ctrl+C",
    ]) {
      expect(bare(text)).toContain(part);
    }
  }
});
test("a file or a log gets plain text", () => {
  const text = screen(info, { art: false, color: false, width: 80 });
  expect(text).not.toContain("\x1b");
  expect(text).not.toContain("▀");
  expect(text).toContain("http://localhost:4500/developers");
});
test("a line for each thing that a bot does", () => {
  const at = new Date(2026, 0, 1, 9, 5, 7).toISOString();
  expect(line(at, "Helper", "connected", false)).toBe("  09:05:07  ● Helper connected");
  // A bot chooses its own name, so the name cannot send codes to the terminal.
  expect(line(at, "a\x1b[2Jb\n", "connected", false)).toBe("  09:05:07  ● a[2Jb connected");
});
