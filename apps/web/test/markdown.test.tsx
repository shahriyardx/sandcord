import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as any).localStorage ??= { getItem: () => null, setItem() {} };
const { Markdown } = await import("../src/markdown.tsx");
const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

test("formats text and never makes HTML from it", () => {
  expect(html("**a** *b* `c` <img src=x onerror=alert(1)>")).toBe(
    "<span><strong>a</strong> <em>b</em> <code>c</code> &lt;img src=x onerror=alert(1)&gt;</span>",
  );
  expect(html("[x](javascript:alert(1))")).not.toContain("href");
});
test("a time that no calendar has stays plain text", () => {
  expect(html("<t:9999999999999>")).toContain("&lt;t:9999999999999&gt;");
  expect(html("<t:1700000000:R>")).toContain("<time");
});
for (const [name, text] of Object.entries({
  "open marks": "*_".repeat(2048),
  "nested marks": "*_".repeat(1000) + "a" + "_*".repeat(1000),
  stars: "*".repeat(4096),
  brackets: "[".repeat(4096),
  spoilers: "||a".repeat(1365),
  emoji: "👨‍👩‍👧".repeat(400) + "x",
  code: "```a\n".repeat(800),
  links: "https://a.".repeat(400),
  deep: "**__~~||".repeat(500) + "x" + "||~~__**".repeat(500),
})) {
  test(`hard text does not freeze the page: ${name}`, () => {
    const start = performance.now();
    html(text);
    expect(performance.now() - start).toBeLessThan(300);
  });
}
