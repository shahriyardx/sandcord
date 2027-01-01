// Test purchases: SKUs (things to sell), entitlements (what somebody owns) and subscriptions. No real money exists here.
import { newId } from "../ids.ts";
import { idOf, json, type Kit, limitOf, none, object, type Router } from "../rest.ts";
import { ApiError, type Entitlement, type ID, type Sku, type Subscription } from "../types.ts";
import { invalidForm, SYSTEM, str, unknown, type World } from "../world.ts";

type Fields = Record<string, any>;
const MONTH = 30 * 86400_000;
const iso = (t: number) => new Date(t).toISOString();

export const skuJson = (s: Sku, group = false) => ({
  id: group ? s.group_id! : s.id,
  type: group ? 6 : s.type,
  dependent_sku_id: null,
  application_id: s.app_id,
  manifest_labels: null,
  access_type: 1,
  name: s.name,
  features: [],
  release_date: null,
  premium: false,
  slug: s.name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, ""),
  flags: 4 | (s.type === 5 ? (s.guild ? 128 : 256) : 0),
  show_age_gate: false,
});
export const entitlement = (e: Entitlement) => ({
  id: e.id,
  sku_id: e.sku_id,
  application_id: e.app_id,
  user_id: e.user_id,
  ...(e.guild_id ? { guild_id: e.guild_id } : {}),
  deleted: e.deleted,
  starts_at: e.starts_at,
  ends_at: e.ends_at,
  type: e.type,
  consumed: e.consumed,
});
export const subscription = (s: Subscription) => ({
  id: s.id,
  user_id: s.user_id,
  sku_ids: [s.sku_id],
  entitlement_ids: [s.entitlement_id],
  renewal_sku_ids: null,
  current_period_start: iso(s.start),
  current_period_end: iso(s.end),
  status: s.status,
  canceled_at: s.canceled_at,
});
const active = (e: Entitlement) =>
  !e.deleted && !e.consumed && (!e.ends_at || Date.parse(e.ends_at) > Date.now());

function save(w: World, e: Entitlement, event: "CREATE" | "UPDATE" | "DELETE") {
  w.entitlements.set(e.id, e);
  w.emit({
    t: `ENTITLEMENT_${event}`,
    guild_id: e.guild_id,
    only_app: e.app_id,
    d: entitlement(e),
  });
}
function saveSub(w: World, s: Subscription, event: "CREATE" | "UPDATE" | "DELETE") {
  w.subscriptions.set(s.id, s);
  w.emit({ t: `SUBSCRIPTION_${event}`, guild_id: null, only_app: s.app_id, d: subscription(s) });
}

/** What a person and a server own now. An interaction tells this to the bot. */
export const owned = (w: World, appId: ID, userId: ID, guildId: ID | null) =>
  [...w.entitlements.values()]
    .filter(
      (e) =>
        e.app_id === appId &&
        active(e) &&
        (e.guild_id ? e.guild_id === guildId : e.user_id === userId),
    )
    .map(entitlement);

function skuOf(w: World, id: unknown, appId?: ID): Sku {
  const s = w.skus.get(String(id));
  if (!s || (appId && s.app_id !== appId)) {
    throw unknown("SKU", 10027);
  }
  return s;
}

export function createSku(w: World, b: Fields): Sku {
  if (!w.apps.has(String(b.app_id))) {
    throw unknown("Application", 10002);
  }
  if (![2, 3, 5].includes(b.type)) {
    throw invalidForm("type", "BASE_TYPE_CHOICES", "Value must be one of (2, 3, 5).");
  }
  const s: Sku = {
    id: newId(),
    app_id: String(b.app_id),
    name: str(b.name, "name", 1, 100),
    type: b.type,
    guild: b.type === 5 && b.guild === true,
    ...(b.type === 5 ? { group_id: newId() } : {}),
  };
  w.skus.set(s.id, s);
  return s;
}
export function deleteSku(w: World, id: ID): void {
  const s = skuOf(w, id);
  for (const x of [...w.subscriptions.values()]) {
    if (x.sku_id === s.id) {
      if (x.status !== 1) {
        saveSub(w, { ...x, status: 1 }, "DELETE");
      }
      w.subscriptions.delete(x.id);
    }
  }
  for (const e of [...w.entitlements.values()]) {
    if (e.sku_id === s.id) {
      if (!e.deleted) {
        save(w, { ...e, deleted: true }, "DELETE");
      }
      w.entitlements.delete(e.id);
    }
  }
  w.skus.delete(s.id);
}

/** A test person buys something. */
export function buy(w: World, b: Fields) {
  const s = skuOf(w, b.sku_id);
  const user = w.requireUser(String(b.user_id));
  const guild_id = s.guild ? String(b.guild_id ?? "") : null;
  const now = Date.now();
  if (user.bot) {
    throw invalidForm("user_id", "BASE_TYPE_CHOICES", "A bot cannot buy.");
  }
  if (s.guild) {
    if (!guild_id) {
      throw invalidForm("guild_id", "BASE_TYPE_REQUIRED", "Choose the server for this plan.");
    }
    w.guild(user.id, guild_id);
  }
  if (
    [...w.entitlements.values()].some(
      (e) =>
        e.sku_id === s.id &&
        active(e) &&
        (guild_id ? e.guild_id === guild_id : e.user_id === user.id),
    )
  ) {
    throw new ApiError(400, 40074, "An entitlement has already been granted for this resource");
  }
  return w.atomic(() => {
    const plan = s.type === 5;
    const e: Entitlement = {
      id: newId(),
      app_id: s.app_id,
      sku_id: s.id,
      user_id: user.id,
      guild_id,
      type: plan ? 8 : 1,
      starts_at: plan ? iso(now) : null,
      ends_at: null,
      deleted: false,
      consumed: false,
    };
    save(w, e, "CREATE");
    if (!plan) {
      return entitlement(e);
    }
    const sub: Subscription = {
      id: newId(),
      app_id: s.app_id,
      sku_id: s.id,
      user_id: user.id,
      entitlement_id: e.id,
      start: now,
      end: now + MONTH,
      status: 0,
      canceled_at: null,
    };
    saveSub(w, sub, "CREATE");
    return { ...entitlement(e), subscription_id: sub.id };
  });
}

/** cancel: it ends at the end of the month. resume: takes that back. renew: the next month starts. end: the time is over now. refund: the money goes back. */
export function changeSubscription(
  w: World,
  id: ID,
  action: unknown,
  now = Date.now(),
): Subscription {
  const s = w.subscriptions.get(id);
  const e = s && w.entitlements.get(s.entitlement_id);
  if (!s || !e) {
    throw unknown("Subscription", 10085);
  }
  if (s.status === 1) {
    throw new ApiError(400, 0, "sandcord: this subscription has ended");
  }
  const to = (x: Partial<Subscription>) => {
    const n = { ...s, ...x };
    saveSub(w, n, "UPDATE");
    return n;
  };
  if (action === "cancel") {
    return to({ status: 2, canceled_at: iso(now) });
  }
  if (action === "resume") {
    return to({ status: 0, canceled_at: null });
  }
  if (action === "renew") {
    return to({ status: 0, canceled_at: null, start: s.end, end: s.end + MONTH });
  }
  if (action !== "end" && action !== "refund") {
    throw invalidForm(
      "action",
      "BASE_TYPE_CHOICES",
      "Value must be one of (cancel, resume, renew, end, refund).",
    );
  }
  const done = to({ status: 1, canceled_at: s.canceled_at ?? iso(now) });
  // The clock can be ahead of the real time, but the plan must count as ended now.
  const ends_at = iso(Math.min(now, Date.now()));
  save(
    w,
    { ...e, ends_at, ...(action === "refund" ? { deleted: true } : {}) },
    action === "refund" ? "DELETE" : "UPDATE",
  );
  return done;
}
/** Months that are over: a plan renews, or it ends if the person canceled it. */
export function runSubscriptions(w: World, now: number): void {
  for (const s of [...w.subscriptions.values()]) {
    for (let x = s; x.status !== 1 && x.end <= now; ) {
      x = changeSubscription(w, x.id, x.status === 2 ? "end" : "renew", now);
    }
  }
}

export function shop(r: Router, { world: w, ownApp, appOf, me }: Kit): void {
  const base = "/applications/:app";
  const all = `${base}/entitlements`;
  r.get(`${base}/skus`, (c) => {
    const a = ownApp(c);
    return json(
      [...w.skus.values()]
        .filter((s) => s.app_id === a.id)
        .flatMap((s) => (s.group_id ? [skuJson(s, true), skuJson(s)] : [skuJson(s)])),
    );
  });
  const page = <T extends { id: ID }>(
    c: Parameters<typeof idOf>[0],
    list: T[],
    max: number,
    normal: number,
  ) => {
    const before = idOf(c, "before");
    const after = idOf(c, "after");
    const n = limitOf(c, max, normal);
    list = list.filter(
      (x) => (!before || BigInt(x.id) < BigInt(before)) && (!after || BigInt(x.id) > BigInt(after)),
    );
    return before && !after ? list.slice(-n) : list.slice(0, n);
  };
  r.get(all, (c) => {
    const a = ownApp(c);
    const user = idOf(c, "user_id");
    const guild = idOf(c, "guild_id");
    const skus = c.req
      .queries("sku_ids")
      ?.flatMap((x) => x.split(","))
      .filter(Boolean);
    const is = (k: string) => c.req.query(k)?.toLowerCase();
    const on = (k: string) => is(k) === "true" || is(k) === "1";
    const list = [...w.entitlements.values()].filter(
      (e) =>
        e.app_id === a.id &&
        (!user || e.user_id === user) &&
        (!guild || e.guild_id === guild) &&
        (!skus?.length || skus.includes(e.sku_id)) &&
        (!(on("exclude_ended") || on("only_active")) ||
          !e.ends_at ||
          Date.parse(e.ends_at) > Date.now()) &&
        (is("exclude_deleted") === "false" || is("exclude_deleted") === "0" || !e.deleted),
    );
    return json(page(c, list, 100, 100).map(entitlement));
  });
  const find = (c: Parameters<typeof ownApp>[0]) => {
    const e = w.entitlements.get(c.req.param("entitlement")!);
    if (!e || e.app_id !== ownApp(c).id) {
      throw unknown("entitlement", 10029);
    }
    return e;
  };
  r.post(all, (c) => {
    const a = ownApp(c);
    const b = object(c.get("body"));
    const s = skuOf(w, b.sku_id, a.id);
    const owner = String(b.owner_id);
    if (b.owner_type !== 1 && b.owner_type !== 2) {
      throw invalidForm("owner_type", "BASE_TYPE_CHOICES", "Value must be one of (1, 2).");
    }
    if (b.owner_type === 1) {
      w.guild(SYSTEM, owner);
    } else {
      w.requireUser(owner);
    }
    const e: Entitlement = {
      id: newId(),
      app_id: a.id,
      sku_id: s.id,
      user_id: b.owner_type === 2 ? owner : w.guilds.get(owner)!.owner_id,
      guild_id: b.owner_type === 1 ? owner : null,
      type: 8,
      starts_at: null,
      ends_at: null,
      deleted: false,
      consumed: false,
      test: true,
    };
    save(w, e, "CREATE");
    return json(entitlement(e));
  });
  r.get(`${all}/:entitlement`, (c) => json(entitlement(find(c))));
  r.delete(`${all}/:entitlement`, (c) => {
    const e = find(c);
    if (!e.test) {
      throw new ApiError(403, 40019, "You can only delete sandbox entitlements.");
    }
    save(w, { ...e, deleted: true }, "DELETE");
    w.entitlements.delete(e.id);
    return none();
  });
  r.post(`${all}/:entitlement/consume`, (c) => {
    const e = find(c);
    if (w.skus.get(e.sku_id)?.type !== 3) {
      throw new ApiError(400, 40018, "Only consumable SKUs can be consumed");
    }
    save(w, { ...e, consumed: true }, "UPDATE");
    return none();
  });

  r.get("/skus/:sku/subscriptions", (c) => {
    const s = skuOf(w, c.req.param("sku"), appOf(c).id);
    const user = idOf(c, "user_id");
    if (!user) {
      throw invalidForm("user_id", "BASE_TYPE_REQUIRED", "This field is required");
    }
    return json(
      page(
        c,
        [...w.subscriptions.values()].filter((x) => x.sku_id === s.id && x.user_id === user),
        100,
        50,
      ).map(subscription),
    );
  });
  r.get("/skus/:sku/subscriptions/:subscription", (c) => {
    const s = skuOf(w, c.req.param("sku"), appOf(c).id);
    const x = w.subscriptions.get(c.req.param("subscription"));
    if (!x || x.sku_id !== s.id) {
      throw unknown("Subscription", 10085);
    }
    return json(subscription(x));
  });
  /** What the person that logged in owns. */
  r.get("/users/@me/applications/:app/entitlements", (c) =>
    json(
      [...w.entitlements.values()]
        .filter(
          (e) =>
            e.app_id === c.req.param("app") && e.user_id === me(c) && !e.guild_id && !e.deleted,
        )
        .map(entitlement),
    ),
  );
}
