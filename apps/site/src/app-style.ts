import app from "../../web/src/style.css?raw";

/** The classes that the window on the start page uses. */
const USED = new Set(
  "space tag icon on avatar has status idle dnd offline discord top here crumbicon left rail server add sidebar title list category channel gear inside you me who body talk chat bar topic messages message first face name system content mention embed reactions composer write rich typing members person search h1 h2 h3".split(
    " ",
  ),
);

/** The rules of the real app for these classes, only for the inside of `.window`. So the picture of sandcord on the site always looks like sandcord. */
export function appStyle(): string {
  const css = app
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@(media|keyframes)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "")
    .replaceAll("Figtree Variable", "Figtree");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, sel, body]) => {
    // The page has its own h1, so the headings inside are only text with these classes.
    const keep = sel!
      .trim()
      .split(/,(?![^(]*\))/)
      .map((s) =>
        s
          .trim()
          .replace(/\bh([123])\b/g, ".h$1")
          .replace(":root", "&"),
      )
      .filter(
        (s) =>
          !/^(body|html|#root)/.test(s) &&
          !/#|::selection/.test(s) &&
          (s.replace(/:not\([^)]*\)/g, "").match(/\.[a-z][\w-]*/gi) ?? []).every((c) =>
            USED.has(c.slice(1)),
          ),
      );
    return keep.length ? [`${keep.join(",")}{${body!.trim().replace(/\s*\n\s*/g, " ")}}`] : [];
  });
  return `.window{${rules.join("")}}`;
}
