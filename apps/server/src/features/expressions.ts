// Emoji and stickers of servers and bots.
import { newId } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, json, type Kit, list, none, object, type Router } from "../rest.ts";
import { ApiError, type Emoji, type ID, type Sticker } from "../types.ts";
import * as wire from "../wire.ts";
import {
  type Actor,
  diff,
  invalidForm,
  missingPermissions,
  SYSTEM,
  str,
  unknown,
  type World,
} from "../world.ts";

/** Finds an emoji that a person can use, and gives its stored form. */
export function findEmoji(w: World, actor: Actor, id: ID): string {
  const e = w.emojis.get(id);
  if (!e || (actor !== SYSTEM && !(e.app_id ? e.app_id === actor : w.member(e.guild_id!, actor)))) {
    throw new ApiError(400, 10014, "Unknown Emoji");
  }
  return `${e.name}:${id}`;
}
const goodName = (v: unknown) => {
  const name = str(v, "name", 2, 32);
  if (!/^\w+$/.test(name)) {
    throw invalidForm("name", "STRING_TYPE_REGEX", "String value did not match validation regex.");
  }
  return name;
};
const animated = (type: string, bytes: Uint8Array) =>
  type === "image/gif" ||
  (type === "image/webp" && Buffer.from(bytes.subarray(0, 64)).includes("ANIM"));
/** You can change your own emoji with one permission, and those of others with the other. */
export const mayManage = (w: World, actor: Actor, guild: ID, owner: ID) => {
  const perms = w.permissions(actor, guild);
  if (
    !(perms & P.MANAGE_GUILD_EXPRESSIONS) &&
    !(owner === actor && perms & P.CREATE_GUILD_EXPRESSIONS)
  ) {
    throw missingPermissions();
  }
};
export const mayCreate = (w: World, actor: Actor, guild: ID) => {
  if (!(w.permissions(actor, guild) & (P.CREATE_GUILD_EXPRESSIONS | P.MANAGE_GUILD_EXPRESSIONS))) {
    throw missingPermissions();
  }
};

export function expressions(r: Router, { world: w, me, ownApp, guildOf }: Kit): void {
  const owner = (c: C) => me(c) ?? guildOf(c).owner_id;
  const emojisOf = (id: ID) =>
    [...w.emojis.values()].filter((e) => e.guild_id === id || e.app_id === id);
  const told = (guild: ID) =>
    w.emit({
      t: "GUILD_EMOJIS_UPDATE",
      guild_id: guild,
      d: { guild_id: guild, emojis: emojisOf(guild).map((e) => wire.guildEmoji(w, e)) },
    });

  for (const base of ["/guilds/:guild/emojis", "/applications/:app/emojis"]) {
    const isApp = base.startsWith("/app");
    const place = (c: C) => (isApp ? ownApp(c).id : guildOf(c).id);
    const show = (e: Emoji) => json(wire.guildEmoji(w, e, true));
    const find = (c: C) => {
      const at = place(c);
      const e = w.emojis.get(c.req.param("emoji")!);
      if (!e || (e.guild_id ?? e.app_id) !== at) {
        throw unknown("Emoji", 10014);
      }
      return e;
    };
    r.get(base, (c) => {
      const all = emojisOf(place(c)).map((e) => wire.guildEmoji(w, e, true));
      return json(isApp ? { items: all } : all);
    });
    r.get(`${base}/:emoji`, (c) => show(find(c)));
    r.post(base, (c) => {
      const at = place(c);
      const b = object(c.get("body"));
      const name = goodName(b.name);
      const { type, bytes } = w.files.image(b.image, "image", 256 * 1024);
      const moves = animated(type, bytes);
      if (!isApp) {
        mayCreate(w, me(c), at);
      }
      if (emojisOf(at).filter((e) => isApp || e.animated === moves).length >= (isApp ? 2000 : 50)) {
        throw new ApiError(
          400,
          moves && !isApp ? 30018 : 30008,
          `Maximum number of ${moves && !isApp ? "animated " : ""}emojis reached (${isApp ? 2000 : 50})`,
        );
      }
      const roles =
        Array.isArray(b.roles) && !isApp
          ? b.roles.map((id: unknown) => w.role(at, String(id)).id)
          : [];
      const e: Emoji = {
        id: newId(),
        guild_id: isApp ? null : at,
        app_id: isApp ? at : null,
        name,
        animated: moves,
        roles,
        user_id: isApp ? at : owner(c),
      };
      w.files.put(`emojis/${e.id}`, type, bytes);
      w.emojis.set(e.id, e);
      if (!isApp) {
        told(at);
        w.writeAudit(at, me(c), 60, e.id, { changes: [{ key: "name", new_value: name }] });
      }
      return json(wire.guildEmoji(w, e, true), 201);
    });
    r.patch(`${base}/:emoji`, (c) => {
      const old = find(c);
      const b = object(c.get("body"));
      const at = place(c);
      if (!isApp) {
        mayManage(w, me(c), at, old.user_id);
      }
      const e = {
        ...old,
        ...(b.name !== undefined ? { name: goodName(b.name) } : {}),
        ...(b.roles !== undefined && !isApp
          ? { roles: list(b.roles ?? []).map((id: unknown) => w.role(at, String(id)).id) }
          : {}),
      };
      w.emojis.set(e.id, e);
      if (!isApp) {
        told(at);
        w.writeAudit(at, me(c), 61, e.id, { changes: diff(old, e, ["name", "roles"]) });
      }
      return show(e);
    });
    r.delete(`${base}/:emoji`, (c) => {
      const e = find(c);
      const at = place(c);
      if (!isApp) {
        mayManage(w, me(c), at, e.user_id);
      }
      w.emojis.delete(e.id);
      w.files.delete(`emojis/${e.id}`);
      if (!isApp) {
        told(at);
        w.writeAudit(at, me(c), 62, e.id, { changes: [{ key: "name", old_value: e.name }] });
      }
      return none();
    });
  }

  // ---- Stickers ----
  const base = "/guilds/:guild/stickers";
  const stickersOf = (id: ID) => [...w.stickers.values()].filter((x) => x.guild_id === id);
  const news = (guild: ID) =>
    w.emit({
      t: "GUILD_STICKERS_UPDATE",
      guild_id: guild,
      d: { guild_id: guild, stickers: stickersOf(guild).map((x) => wire.guildSticker(w, x)) },
    });
  const find = (c: C) => {
    const g = guildOf(c);
    const x = w.stickers.get(c.req.param("sticker")!);
    if (x?.guild_id !== g.id) {
      throw unknown("sticker", 10060);
    }
    return x;
  };
  const fields = (b: Record<string, any>): Partial<Sticker> => ({
    ...(b.name !== undefined ? { name: str(b.name, "name", 2, 30) } : {}),
    ...(b.tags !== undefined ? { tags: str(b.tags, "tags", 1, 200) } : {}),
    ...(b.description !== undefined
      ? { description: b.description ? str(b.description, "description", 2, 100) : null }
      : {}),
  });
  r.get("/sticker-packs", () => json({ sticker_packs: [wire.PACK] }));
  r.get("/sticker-packs/:pack", (c) => {
    if (c.req.param("pack") !== wire.PACK.id) {
      throw unknown("Sticker Pack", 10061);
    }
    return json(wire.PACK);
  });
  r.get("/stickers/:sticker", (c) => {
    const id = c.req.param("sticker");
    const own = w.stickers.get(id);
    const found = own ? wire.guildSticker(w, own) : wire.packSticker(id);
    if (!found) {
      throw unknown("sticker", 10060);
    }
    return json(found);
  });
  r.get(base, (c) => json(stickersOf(guildOf(c).id).map((x) => wire.guildSticker(w, x, true))));
  r.get(`${base}/:sticker`, (c) => json(wire.guildSticker(w, find(c), true)));
  r.post(base, (c) => {
    const g = guildOf(c);
    const b = object(c.get("body"));
    const file = c.get("uploads")?.[0];
    mayCreate(w, me(c), g.id);
    if (!file) {
      throw invalidForm("file", "BASE_TYPE_REQUIRED", "This field is required");
    }
    if (stickersOf(g.id).length >= 60) {
      throw new ApiError(400, 30039, "Maximum number of stickers reached (60)");
    }
    if (file.bytes.length > 512 * 1024) {
      throw new ApiError(400, 50045, "File uploaded exceeds the maximum size");
    }
    const head = Buffer.from(file.bytes);
    const png = head.subarray(1, 4).toString() === "PNG";
    const format_type = png
      ? head.includes("acTL")
        ? 2
        : 1
      : head.subarray(0, 3).toString() === "GIF"
        ? 4
        : head[0] === 0x7b
          ? 3
          : 0;
    if (!format_type) {
      throw new ApiError(400, 50046, "Invalid file uploaded");
    }
    const x = {
      id: newId(),
      guild_id: g.id,
      user_id: owner(c),
      format_type,
      description: null,
      ...fields({ description: b.description ?? null, name: b.name ?? "", tags: b.tags ?? "" }),
    } as Sticker;
    w.files.put(
      `stickers/${x.id}`,
      ["", "image/png", "image/png", "application/json", "image/gif"][format_type]!,
      file.bytes,
    );
    w.stickers.set(x.id, x);
    news(g.id);
    w.writeAudit(g.id, me(c), 90, x.id, { changes: [{ key: "name", new_value: x.name }] });
    return json(wire.guildSticker(w, x, true), 201);
  });
  r.patch(`${base}/:sticker`, (c) => {
    const old = find(c);
    const x = { ...old, ...fields(object(c.get("body"))) };
    mayManage(w, me(c), old.guild_id, old.user_id);
    w.stickers.set(x.id, x);
    news(x.guild_id);
    w.writeAudit(x.guild_id, me(c), 91, x.id, {
      changes: diff(old, x, ["name", "tags", "description"]),
    });
    return json(wire.guildSticker(w, x, true));
  });
  r.delete(`${base}/:sticker`, (c) => {
    const x = find(c);
    mayManage(w, me(c), x.guild_id, x.user_id);
    w.stickers.delete(x.id);
    w.files.delete(`stickers/${x.id}`);
    news(x.guild_id);
    w.writeAudit(x.guild_id, me(c), 92, x.id, { changes: [{ key: "name", old_value: x.name }] });
    return none();
  });
}
