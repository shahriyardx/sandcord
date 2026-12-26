import { readTime } from "./ids.ts";
import { ApiError } from "./types.ts";

export const invalidForm = (path: string, code: string, message: string) => {
  let errors: any = { _errors: [{ code, message }] };
  for (const key of path.split(".").reverse()) errors = { [key]: errors };
  return new ApiError(400, 50035, "Invalid Form Body", errors);
};

const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Checks embeds by Discord's published limits and gives them back in the stored form. */
export function checkEmbeds(input: unknown): any[] {
  if (input == null) return [];
  if (!Array.isArray(input)) throw invalidForm("embeds", "LIST_TYPE_CONVERT", "Only iterables may be used in a ListType");
  if (input.length > 10) throw invalidForm("embeds", "BASE_TYPE_MAX_LENGTH", "Must be 10 or fewer in length.");
  let total = 0;
  const text = (v: unknown, max: number, path: string, needed = false): string | undefined => {
    if (v == null || v === "") {
      if (needed) throw invalidForm(path, "BASE_TYPE_REQUIRED", "This field is required");
      return undefined;
    }
    const s = String(v);
    if (s.length > max) throw invalidForm(path, "BASE_TYPE_MAX_LENGTH", `Must be ${max} or fewer in length.`);
    total += s.length;
    return s;
  };
  const url = (v: unknown, path: string): string | undefined => {
    if (v == null || v === "") return undefined;
    if (!/^(https?|attachment):\/\/\S+$/i.test(String(v))) throw invalidForm(path, "URL_TYPE_INVALID_URL", "Not a well formed URL.");
    return String(v);
  };
  const out = input.map((e, i) => {
    const at = `embeds.${i}`;
    if (!isObject(e)) throw invalidForm(at, "DICT_TYPE_CONVERT", "Only dictionaries may be used in a DictType");
    const r: Record<string, any> = { type: "rich", title: text(e.title, 256, `${at}.title`), description: text(e.description, 4096, `${at}.description`), url: url(e.url, `${at}.url`) };
    if (e.color != null) {
      if (!Number.isInteger(e.color) || e.color < 0 || e.color > 0xffffff) throw invalidForm(`${at}.color`, "NUMBER_TYPE_MAX", "int value should be less than or equal to 16777215.");
      r.color = e.color;
    }
    if (e.timestamp != null) {
      if (Number.isNaN(readTime(e.timestamp))) throw invalidForm(`${at}.timestamp`, "DATE_TIME_TYPE_PARSE", "Could not parse. Should be ISO8601.");
      r.timestamp = new Date(readTime(e.timestamp)).toISOString();
    }
    if (isObject(e.footer)) r.footer = { text: text(e.footer.text, 2048, `${at}.footer.text`), icon_url: url(e.footer.icon_url, `${at}.footer.icon_url`) };
    if (isObject(e.author)) r.author = { name: text(e.author.name, 256, `${at}.author.name`, true), url: url(e.author.url, `${at}.author.url`), icon_url: url(e.author.icon_url, `${at}.author.icon_url`) };
    for (const k of ["image", "thumbnail"]) if (isObject(e[k])) r[k] = { url: url(e[k].url, `${at}.${k}.url`) };
    if (e.fields != null) {
      if (!Array.isArray(e.fields) || e.fields.length > 25) throw invalidForm(`${at}.fields`, "BASE_TYPE_MAX_LENGTH", "Must be 25 or fewer in length.");
      r.fields = e.fields.map((f: any, n: number) => ({
        name: text(f?.name, 256, `${at}.fields.${n}.name`, true), value: text(f?.value, 1024, `${at}.fields.${n}.value`, true), inline: f?.inline === true,
      }));
    }
    const kept = JSON.parse(JSON.stringify(r));
    if (!["title", "description", "footer", "author", "image", "thumbnail"].some((k) => kept[k]) && !kept.fields?.length)
      throw invalidForm(`${at}.description`, "BASE_TYPE_REQUIRED", "This field is required");
    return kept;
  });
  if (total > 6000) throw invalidForm("embeds", "MAX_EMBED_SIZE_EXCEEDED", "Embed size exceeds maximum size of 6000");
  return out;
}
