import { badLength, int, invalidForm, oneOf, str, tooLong } from "./embeds.ts";

type Any = Record<string, any>;
const isObject = (v: unknown): v is Any => typeof v === "object" && v !== null && !Array.isArray(v);
export const V2 = 1 << 15;

const SELECTS = [3, 5, 6, 7, 8];
/** The parts that can be at the top of a message, and inside a container. */
const OLD = [1];
const INSIDE = [1, 9, 10, 12, 13, 14, 24];
const NEW = [1, 9, 10, 12, 13, 14, 17, 24];
/** The types of a place, as Discord writes them. It has one type more than its documentation: 29. */
const shown = (allowed: number[], type: number) =>
  allowed === OLD && NEW.includes(type)
    ? "1,"
    : allowed === OLD
      ? [...NEW, 29].join(", ")
      : allowed === INSIDE || allowed === NEW
        ? [...allowed, 29].join(", ")
        : allowed.includes(3) && !allowed.includes(25) && allowed.includes(2)
          ? [...allowed, 25].join(", ")
          : allowed.length > 1
            ? allowed.join(", ")
            : `${allowed[0]},`;
const IN_LABEL = [3, 4, 5, 6, 7, 8, 19, 21, 22, 23, 28];

/** Checks message or form components by Discord's published limits, and gives them back in the stored form. */
export function checkComponents(input: unknown, kind: "old" | "new" | "form"): Any[] {
  if (input == null) {
    return [];
  }
  const used = new Set<number>();
  const names = new Set<string>();
  let nextId = 1;
  let count = 0;
  let letters = 0;
  const bad = (at: string, message: string, code = "BASE_TYPE_REQUIRED") =>
    invalidForm(at, code, message);
  const text = (v: unknown, at: string, max: number, needed = false): string | undefined => {
    if (v == null || v === "") {
      if (needed) {
        throw bad(at, "This field is required");
      }
      return undefined;
    }
    // Discord names both ends for what must be there, and only the end for the others.
    return str(v, at, needed ? 1 : 0, max);
  };
  const number = (v: unknown, at: string, min: number, max: number): number | undefined => {
    if (v == null) {
      return undefined;
    }
    return int(v, at, min, max);
  };
  const items = (v: unknown, at: string, min: number, max: number): any[] => {
    if (!Array.isArray(v) || v.length < min || v.length > max) {
      throw min ? badLength(at, min, max) : tooLong(at, max);
    }
    return v;
  };
  const both = (at: string) => {
    const e = invalidForm(
      `${at}.url`,
      "COMPONENT_CUSTOM_ID_URL_MUTUALLY_EXCLUSIVE",
      "A custom id and url cannot both be specified",
    );
    const here = at.split(".").reduce((x: any, k) => x[k], e.errors);
    here.custom_id = here.url;
    return e;
  };
  const name = (c: Any, at: string) => {
    if (c.type === 2 && !c.custom_id) {
      throw bad(`${at}.custom_id`, "A custom id is required", "COMPONENT_CUSTOM_ID_REQUIRED");
    }
    const id = text(c.custom_id, `${at}.custom_id`, 100, true)!;
    if (names.has(id)) {
      throw bad(
        `${at}.custom_id`,
        "Component custom id cannot be duplicated",
        "COMPONENT_CUSTOM_ID_DUPLICATED",
      );
    }
    names.add(id);
    return id;
  };
  const link = (v: unknown, at: string, max: number) => {
    const url = text(v, at, max, true)!;
    if (!/^(https?|discord|attachment):\/\/\S+$/i.test(url)) {
      throw bad(at, "Not a well formed URL.", "URL_TYPE_INVALID_URL");
    }
    return url;
  };
  const media = (v: any, at: string) => ({ url: link(v?.url, `${at}.url`, 2048) });
  const emoji = (e: any, at: string) => {
    if (e == null) {
      return undefined;
    }
    if (!isObject(e) || (!e.id && !e.name)) {
      throw bad(at, "Invalid emoji", "COMPONENT_INVALID_EMOJI");
    }
    return {
      ...(e.id ? { id: String(e.id) } : {}),
      name: String(e.name ?? "_").slice(0, 32),
      ...(e.animated ? { animated: true } : {}),
    };
  };
  const range = (c: Any, at: string, max: number, normal = 1) => {
    const min_values =
      number(c.min_values, `${at}.min_values`, 0, max) ?? (c.required === false ? 0 : 1);
    const max_values =
      number(c.max_values, `${at}.max_values`, 1, max) ?? Math.max(normal, min_values);
    if (min_values > max_values) {
      throw bad(
        `${at}.min_values`,
        `Int value should be less than or equal to ${max_values}.`,
        "NUMBER_TYPE_MAX",
      );
    }
    return { min_values, max_values };
  };
  const options = (v: unknown, at: string, min: number, max: number) => {
    const list = items(v, at, min, max).map((o, i) => {
      if (!isObject(o)) {
        throw bad(`${at}.${i}`, "Only dictionaries may be used in a DictType", "DICT_TYPE_CONVERT");
      }
      return {
        label: text(o.label, `${at}.${i}.label`, 100, true),
        value: text(o.value, `${at}.${i}.value`, 100, true),
        description: text(o.description, `${at}.${i}.description`, 100),
        emoji: emoji(o.emoji, `${at}.${i}.emoji`),
        ...(o.default ? { default: true } : {}),
      };
    });
    const twice = list.findIndex((o, i) => list.findIndex((x) => x.value === o.value) < i);
    if (twice > 0) {
      throw bad(
        `${at}.${twice}`,
        "The specified option value is already used",
        "COMPONENT_OPTION_VALUE_DUPLICATED",
      );
    }
    return list;
  };

  const one = (c: unknown, at: string, allowed: number[]): Any => {
    if (!isObject(c)) {
      throw bad(at, "Only dictionaries may be used in a DictType", "DICT_TYPE_CONVERT");
    }
    // Discord first asks if the type can be in any message, and then if it can be in this one.
    if (!allowed.includes(c.type)) {
      throw bad(
        at,
        `Value of field "type" must be one of (${shown(allowed, c.type)}).`,
        "UNION_TYPE_CHOICES",
      );
    }
    if (++count > 40) {
      throw bad(
        at,
        "The total number of components cannot exceed 40",
        "COMPONENT_MAX_TOTAL_COMPONENTS_EXCEEDED",
      );
    }
    const own = number(c.id, `${at}.id`, 0, 2 ** 31 - 1) || 0;
    if (own && used.has(own)) {
      throw bad(`${at}.id`, "Component id cannot be duplicated", "COMPONENT_ID_DUPLICATED");
    }
    while (!own && (used.has(nextId) || given.has(nextId))) {
      nextId++;
    }
    const id = own || nextId++;
    used.add(id);
    return JSON.parse(JSON.stringify({ type: c.type, id, ...body(c, at) }));
  };
  const all = (v: unknown, at: string, min: number, max: number, allowed: number[]) =>
    items(v, at, min, max).map((x, i) => one(x, `${at}.${i}`, allowed));

  const body = (c: Any, at: string): Any => {
    switch (c.type) {
      case 1: {
        const inside = all(
          c.components,
          `${at}.components`,
          1,
          5,
          kind === "form" ? [4] : [2, ...(kind === "new" ? [25] : []), ...SELECTS],
        );
        if (inside.length > 1 && inside.some((x) => x.type !== 2 && x.type !== 25)) {
          throw bad(
            `${at}.components.1`,
            "The specified component exceeds the maximum width",
            "COMPONENT_LAYOUT_WIDTH_EXCEEDED",
          );
        }
        return { components: inside };
      }
      case 2: {
        const style =
          c.style == null ? undefined : oneOf(c.style, `${at}.style`, [1, 2, 3, 4, 5, 6]);
        if (!style) {
          throw bad(`${at}.style`, "This field is required");
        }
        const label = text(c.label, `${at}.label`, 80);
        const icon = emoji(c.emoji, `${at}.emoji`);
        const disabled = c.disabled === true ? true : undefined;
        if (style === 6) {
          return {
            style,
            sku_id:
              String(c.sku_id ?? "") ||
              (() => {
                throw bad(`${at}.sku_id`, "This field is required");
              })(),
            disabled,
          };
        }
        if (!label && !icon) {
          throw bad(`${at}.label`, "This field is required");
        }
        if (style === 5) {
          if (!c.url) {
            throw bad(`${at}.url`, "A url is required", "COMPONENT_URL_REQUIRED");
          }
          if (c.custom_id) {
            throw both(at);
          }
          return { style, label, emoji: icon, url: link(c.url, `${at}.url`, 512), disabled };
        }
        if (c.url) {
          throw both(at);
        }
        return { style, label, emoji: icon, custom_id: name(c, at), disabled };
      }
      case 3:
      case 5:
      case 6:
      case 7:
      case 8: {
        const size = range(c, at, 25);
        const list = c.type === 3 ? options(c.options, `${at}.options`, 1, 25) : undefined;
        if (list && size.max_values > list.length) {
          throw bad(
            `${at}.options`,
            `Must be ${size.max_values} or more in length.`,
            "BASE_TYPE_MIN_LENGTH",
          );
        }
        return {
          custom_id: name(c, at),
          placeholder: text(c.placeholder, `${at}.placeholder`, 150),
          ...size,
          options: list,
          disabled: c.disabled === true ? true : undefined,
          ...(kind === "form" ? { required: c.required !== false } : {}),
          ...(c.type === 8 && Array.isArray(c.channel_types)
            ? { channel_types: c.channel_types.map(Number) }
            : {}),
          ...(c.type !== 3 && Array.isArray(c.default_values)
            ? {
                default_values: c.default_values.map((d: any) => ({
                  id: String(d?.id),
                  type: String(d?.type),
                })),
              }
            : {}),
        };
      }
      case 4: {
        const min_length = number(c.min_length, `${at}.min_length`, 0, 4000);
        const max_length = number(c.max_length, `${at}.max_length`, 1, 4000);
        return {
          custom_id: name(c, at),
          style: number(c.style, `${at}.style`, 1, 2) ?? 1,
          label: text(c.label, `${at}.label`, 45, /^components\.\d+\.components/.test(at)),
          value: text(c.value, `${at}.value`, 4000),
          placeholder: text(c.placeholder, `${at}.placeholder`, 100),
          required: c.required !== false,
          min_length,
          max_length,
        };
      }
      case 9:
        return {
          components: all(c.components, `${at}.components`, 1, 3, [10]),
          accessory: one(
            c.accessory ??
              (() => {
                throw bad(`${at}.accessory`, "This field is required");
              })(),
            `${at}.accessory`,
            [2, 11, 25],
          ),
        };
      case 10: {
        const content = str(c.content, `${at}.content`, 1, 4000);
        if ((letters += content.length) > 4000) {
          throw bad(
            `${at}.content`,
            "The total text of all components cannot exceed 4000",
            "COMPONENT_DISPLAYABLE_TEXT_SIZE_EXCEEDED",
          );
        }
        return { content };
      }
      case 11:
        return {
          media: media(c.media, `${at}.media`),
          description: text(c.description, `${at}.description`, 1024) ?? null,
          spoiler: c.spoiler === true,
          size: number(c.size, `${at}.size`, 0, 4),
        };
      case 12:
        return {
          items: items(c.items, `${at}.items`, 1, 10).map((x, i) => ({
            media: media(x?.media, `${at}.items.${i}.media`),
            description: text(x?.description, `${at}.items.${i}.description`, 1024) ?? null,
            spoiler: x?.spoiler === true,
          })),
        };
      case 13: {
        const file = media(c.file, `${at}.file`);
        // A message that is edited gives back the full link of its own file.
        if (!/^attachment:|\/attachments\//.test(file.url)) {
          throw bad(
            `${at}.file.url`,
            "This UnfurledMediaItem does not support arbitrary external urls. You must use the `attachment://` reference system.",
            "UNFURLED_MEDIA_ITEM_MUST_USE_ATTACHMENT_PROTOCOL",
          );
        }
        return { file, spoiler: c.spoiler === true };
      }
      case 14:
        return {
          divider: c.divider !== false,
          spacing: c.spacing == null ? 1 : oneOf(c.spacing, `${at}.spacing`, [1, 2]),
        };
      case 17:
        return {
          accent_color: number(c.accent_color, `${at}.accent_color`, 0, 0xffffff) ?? null,
          spoiler: c.spoiler === true,
          components: all(c.components, `${at}.components`, 1, 40, INSIDE),
        };
      case 18:
        return {
          label: text(c.label, `${at}.label`, 45, true),
          description: text(c.description, `${at}.description`, 100),
          component: one(c.component, `${at}.component`, IN_LABEL),
        };
      case 19:
        return {
          custom_id: name(c, at),
          ...range(c, at, 10),
          required: c.required !== false,
          file_types: Array.isArray(c.file_types) ? c.file_types.map(String) : undefined,
        };
      case 21:
        return {
          custom_id: name(c, at),
          required: c.required !== false,
          options: options(c.options, `${at}.options`, 2, 10),
        };
      case 22:
        return {
          custom_id: name(c, at),
          required: c.required !== false,
          options: options(c.options, `${at}.options`, 1, 10),
          ...range(c, at, 10, Array.isArray(c.options) ? c.options.length : 1),
        };
      case 23:
        return { custom_id: name(c, at), default: c.default === true };
      case 24:
        return {
          items: items(c.items, `${at}.items`, 1, 10).map((x, i) => ({
            label: text(x?.label, `${at}.items.${i}.label`, 100, true),
            description: text(x?.description, `${at}.items.${i}.description`, 100),
            expanded: x?.expanded === true,
            components: all(
              x?.components,
              `${at}.items.${i}.components`,
              1,
              40,
              [1, 9, 10, 12, 13, 14],
            ),
          })),
        };
      case 25:
        if (
          Array.isArray(c.groups) &&
          c.groups.reduce(
            (n: number, g: any) => n + (Array.isArray(g?.components) ? g.components.length : 0),
            0,
          ) > 8
        ) {
          throw bad(
            `${at}.groups`,
            "Must have 8 or fewer items in all groups.",
            "BASE_TYPE_BAD_LENGTH",
          );
        }
        return {
          groups: items(c.groups, `${at}.groups`, 1, 8).map((g, i) => ({
            label: text(g?.label, `${at}.groups.${i}.label`, 80),
            components: all(g?.components, `${at}.groups.${i}.components`, 1, 8, [26]),
          })),
        };
      case 26:
        return {
          label: text(c.label, `${at}.label`, 80, true),
          description: text(c.description, `${at}.description`, 100),
          emoji: emoji(c.emoji, `${at}.emoji`),
          style: number(c.style, `${at}.style`, 0, 10),
          disabled: c.disabled === true ? true : undefined,
          ...(c.url ? { url: link(c.url, `${at}.url`, 512) } : { custom_id: name(c, at) }),
        };
      default:
        return {
          custom_id: name(c, at),
          required: c.required !== false,
          default: number(c.default, `${at}.default`, 0, 0xffffff),
        };
    }
  };

  /** Ids that the bot chose itself. Our own numbers go around them. */
  const given = new Set<number>();
  JSON.stringify(input, function (k, v) {
    if (k === "id" && typeof v === "number") {
      given.add(v);
    }
    return v;
  });
  return kind === "form"
    ? all(input, "components", 1, 5, [1, 10, 18])
    : all(input, "components", 0, kind === "new" ? 40 : 5, kind === "new" ? NEW : OLD);
}

/** All components of a message or a form, at any depth. */
export function flat(list: Any[]): Any[] {
  return list.flatMap((c) => [
    c,
    ...flat([
      ...(c.components ?? []),
      ...(c.accessory ? [c.accessory] : []),
      ...(c.component ? [c.component] : []),
      ...(c.groups ?? []).flatMap((g: Any) => g.components),
      ...(c.type === 24 ? c.items.flatMap((x: Any) => x.components) : []),
    ]),
  ]);
}
