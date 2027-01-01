// Game profiles: what a game tells Discord about a player ("application identities").
import { type C, json, type Kit, none, object, type Router } from "../rest.ts";
import { ApiError, type App, type Identity } from "../types.ts";
import { invalidForm, str } from "../world.ts";

type Fields = Record<string, any>;
const WORDS = ["season", "rank_name", "highest_rank", "featured_played_character"];
const PICTURES = ["rank_image", "highest_rank_image", "featured_played_character_image"];
const COUNTS = [
  "total_wins",
  "current_period_wins",
  "total_games",
  "current_period_games",
  "total_kills",
  "current_period_kills",
  "total_assists",
  "current_period_assists",
  "total_deaths",
  "current_period_deaths",
];
const picture = (v: any, at: string) => {
  const url = str(v?.url, `${at}.url`, 1, 2048);
  if (!/^https?:\/\//.test(url)) {
    throw invalidForm(`${at}.url`, "URL_TYPE_INVALID_URL", "Not a well formed URL.");
  }
  return { url };
};
const number = (v: unknown, at: string, whole = false) => {
  if (typeof v !== "number" || !Number.isFinite(v) || (whole && !Number.isInteger(v))) {
    throw invalidForm(at, "NUMBER_TYPE_COERCE", `Value is not ${whole ? "int" : "float"}.`);
  }
  return v;
};

/** Checks the game data. The result has only the fields that Discord knows. */
function profileData(input: unknown): Fields | null {
  if (input == null) {
    return null;
  }
  const b = object(input);
  const out: Fields = {};
  if (JSON.stringify(b).length > 10_240) {
    throw new ApiError(400, 50035, "Profile data is too large, must be less than 10KB");
  }
  if (b.primary != null) {
    const p = object(b.primary);
    const at = (k: string) => `data.primary.${k}`;
    out.primary = {
      ...Object.fromEntries(
        WORDS.filter((k) => p[k] != null).map((k) => [k, str(p[k], at(k), 1, 100)]),
      ),
      ...Object.fromEntries(
        PICTURES.filter((k) => p[k] != null).map((k) => [k, picture(p[k], at(k))]),
      ),
      ...(p.playtime_hours != null
        ? { playtime_hours: number(p.playtime_hours, at("playtime_hours")) }
        : {}),
      ...Object.fromEntries(
        COUNTS.filter((k) => p[k] != null).map((k) => [k, number(p[k], at(k), true)]),
      ),
    };
  }
  if (b.dynamic != null) {
    if (!Array.isArray(b.dynamic) || b.dynamic.length > 30) {
      throw invalidForm("data.dynamic", "BASE_TYPE_MAX_LENGTH", "Must be 30 or fewer in length.");
    }
    out.dynamic = b.dynamic.map((f: any, i: number) => {
      const at = `data.dynamic.${i}`;
      const name = str(f?.name, `${at}.name`, 1, 100);
      if (![1, 2, 3].includes(f.type)) {
        throw invalidForm(`${at}.type`, "BASE_TYPE_CHOICES", "Value must be one of (1, 2, 3).");
      }
      return {
        type: f.type,
        name,
        value:
          f.type === 1
            ? str(f.value, `${at}.value`, 0, 256)
            : f.type === 2
              ? number(f.value, `${at}.value`)
              : picture(f.value, `${at}.value`),
      };
    });
  }
  return out;
}
const show = (x: Identity) => ({ username: x.username, metadata: x.metadata, data: x.data });
const about = (x: Identity) => ({
  user_id: x.user_id,
  provider_type: x.provider_type,
  ...(x.provider_id ? { provider_id: x.provider_id } : {}),
  provider_issued_user_id: x.external,
});

export function profiles(r: Router, { world: w, ownApp }: Kit): void {
  const all = (app: App) => app.identities ?? [];
  const save = (app: App, identities: Identity[]) => w.apps.set(app.id, { ...app, identities });
  /** The person must have let the app do this. */
  const allowed = (app: App, user: string) => {
    if (
      ![...w.logins.values()].some(
        (l) =>
          l.app_id === app.id &&
          l.user_id === user &&
          l.scopes.some((s) => s === "application_identities.write" || s === "sdk.social_layer"),
      )
    ) {
      throw new ApiError(
        403,
        50025,
        "The user did not authorize this application with the scope application_identities.write",
      );
    }
  };
  const one = "/applications/:app/users/:user/identities/:external/profile";
  const unknown = () => new ApiError(404, 0, "Unknown Application Identity");
  const start = (c: C) => {
    const app = ownApp(c);
    const user = w.requireUser(c.req.param("user")!).id;
    allowed(app, user);
    return { app, user, external: c.req.param("external")! };
  };
  r.patch(one, (c) => {
    const { app, user, external } = start(c);
    const b = object(c.get("body"));
    const mine = all(app).filter((x) => x.user_id === user);
    const old = mine.find((x) => x.external === external);
    if (all(app).some((x) => x.external === external && x.user_id !== user)) {
      throw new ApiError(
        400,
        0,
        "Application identity for this external account already exists for another user",
      );
    }
    if (mine.length && !old) {
      throw new ApiError(
        400,
        0,
        `Provider user ID ${external} does not match existing identity record`,
      );
    }
    const next: Identity = {
      user_id: user,
      external,
      provider_type: old?.provider_type ?? "NONE",
      username:
        b.username === undefined
          ? (old?.username ?? null)
          : b.username === null
            ? null
            : str(b.username, "username", 0, 1024),
      metadata:
        b.metadata === undefined ? (old?.metadata ?? null) : b.metadata && object(b.metadata),
      data: b.data === undefined ? (old?.data ?? null) : profileData(b.data),
    };
    save(app, [...all(app).filter((x) => x !== old), next]);
    return old ? none() : json(show(next), 201);
  });
  r.get(one, (c) => {
    const { app, user, external } = start(c);
    const x = all(app).find((y) => y.user_id === user && y.external === external);
    if (!x) {
      throw unknown();
    }
    return json(show(x));
  });
  r.get("/users/:user/application-identities/:app", (c) => {
    const { app, user } = start(c);
    return json({
      identities: all(app)
        .filter((x) => x.user_id === user)
        .map(about),
    });
  });
  r.get("/applications/:app/application-identities/:type/:external", (c) => {
    const app = ownApp(c);
    const hit = all(app).find(
      (x) =>
        x.provider_type === c.req.param("type") &&
        x.external === c.req.param("external") &&
        (x.provider_id ?? "") === (c.req.query("provider_id") ?? ""),
    );
    if (hit) {
      allowed(app, hit.user_id);
    }
    return json({
      identities: hit
        ? all(app)
            .filter((x) => x.user_id === hit.user_id)
            .map(about)
        : [],
    });
  });
  r.post("/users/:user/application-identities/:app/:type/:external/delete", (c) => {
    const { app, user, external } = start(c);
    const x = all(app).find(
      (y) =>
        y.user_id === user && y.external === external && y.provider_type === c.req.param("type"),
    );
    if (!x) {
      throw unknown();
    }
    save(
      app,
      all(app).filter((y) => y !== x),
    );
    return none();
  });
}
