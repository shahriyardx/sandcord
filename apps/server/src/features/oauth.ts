// "Log in with Discord" (OAuth2), linked roles and connected accounts.
import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
  timingSafeEqual,
} from "node:crypto";
import { newId } from "../ids.ts";
import { P } from "../permissions.ts";
import { PROVIDERS } from "../providers.ts";
import { type C, json, type Kit, list, object, type Router } from "../rest.ts";
import { ApiError, type App, type ID, isManaged, type Login, type RoleLink } from "../types.ts";
import * as wire from "../wire.ts";
import { invalidForm, SYSTEM, str, unknown, type World } from "../world.ts";
import { createWebhook, webhook } from "./webhooks.ts";

type Fields = Record<string, any>;
const ISSUER = "https://discord.com";
const WEEK = 604800;
const CODE_LIFE = 600_000;
export const SCOPES = [
  "identify",
  "email",
  "connections",
  "guilds",
  "guilds.join",
  "guilds.members.read",
  "gdm.join",
  "application_identities.write",
  "bot",
  "rpc",
  "rpc.notifications.read",
  "rpc.voice.read",
  "rpc.voice.write",
  "rpc.video.read",
  "rpc.video.write",
  "rpc.screenshare.read",
  "rpc.screenshare.write",
  "rpc.activities.write",
  "webhook.incoming",
  "messages.read",
  "applications.builds.upload",
  "applications.builds.read",
  "applications.commands",
  "applications.commands.permissions.update",
  "applications.commands.update",
  "applications.store.update",
  "applications.entitlements",
  "activities.read",
  "activities.write",
  "activities.invites.write",
  "relationships.read",
  "voice",
  "dm_channels.read",
  "role_connections.write",
  "openid",
  "identify.premium",
  "sdk.social_layer",
  "sdk.social_layer_presence",
];

/** What was allowed on the "authorize" page, until the app gets its token. */
interface Code {
  app_id: ID;
  user_id: ID;
  scopes: string[];
  redirect_uri: string;
  challenge?: string;
  nonce?: string;
  guild_id?: ID;
  webhook_id?: ID;
  at: number;
}
interface Temp {
  codes: Map<string, Code>;
  key?: { pem: KeyObject; jwk: Fields };
}
const temps = new WeakMap<World, Temp>();
const temp = (w: World): Temp => {
  let t = temps.get(w);
  if (!t) {
    temps.set(w, (t = { codes: new Map() }));
  }
  return t;
};
const secret = () => randomBytes(24).toString("base64url");
const hash = (text: string) => createHash("sha256").update(text).digest("base64url");

/** We keep only a hash of a token, so the database file cannot log anybody in. */
export const findLogin = (w: World, token: unknown): Login | undefined => {
  const l = typeof token === "string" ? w.logins.get(hash(token)) : undefined;
  return l && l.expires > Date.now() ? l : undefined;
};
export function giveLogin(
  w: World,
  appId: ID,
  userId: ID,
  scopes: string[],
  more: { refresh?: boolean; public?: boolean } = {},
) {
  const access_token = secret();
  const refresh_token = more.refresh ? secret() : undefined;
  w.logins.set(hash(access_token), {
    id: newId(),
    app_id: appId,
    user_id: userId,
    scopes,
    expires: Date.now() + WEEK * 1000,
    ...(refresh_token ? { refresh: hash(refresh_token) } : {}),
    ...(more.public ? { public: true } : {}),
  });
  return {
    token_type: "Bearer",
    access_token,
    expires_in: WEEK,
    ...(refresh_token ? { refresh_token } : {}),
    scope: scopes.join(" "),
  };
}
export const dropLogins = (w: World, appId: ID, userId: ID): void => {
  const mine = [...w.logins].filter(([, l]) => l.app_id === appId && l.user_id === userId);
  for (const [k] of mine) {
    w.logins.delete(k);
  }
  if (mine.length) {
    w.tellApp(appId, "APPLICATION_DEAUTHORIZED", { user: wire.user(w.users.get(userId)!) });
  }
};

/** Which scope lets a person's token use a route. A route that is not here is for bots only. */
const RULES: [RegExp, string[]][] = [
  [/^GET \/(oauth2\/@me|gateway)$/, []],
  [/^GET \/users\/@me$/, ["identify"]],
  [/^GET \/users\/@me\/guilds$/, ["guilds"]],
  [/^GET \/users\/@me\/guilds\/\d+\/member$/, ["guilds.members.read"]],
  [/^GET \/users\/@me\/connections$/, ["connections"]],
  [
    /^(GET|PUT|DELETE) \/users\/@me\/applications\/\d+\/role-connection$/,
    ["role_connections.write"],
  ],
  [/^GET \/users\/@me\/applications\/\d+\/entitlements$/, ["applications.entitlements"]],
  [/^GET \/oauth2\/userinfo$/, ["openid"]],
  [
    /^\w+ \/applications\/(\d+|@me)(\/guilds\/\d+)?\/commands(\/\d+)?$/,
    ["applications.commands.update"],
  ],
  [
    /^(GET|PUT) \/applications\/(\d+|@me)\/guilds\/\d+\/commands(\/\d+)?\/permissions$/,
    ["applications.commands.permissions.update"],
  ],
  [
    /^PUT \/lobbies$|^PATCH \/lobbies\/\d+\/channel-linking$|^DELETE \/lobbies\/\d+\/members\/@me$|^POST \/lobbies\/\d+\/members\/@me\/invites$|^(GET|POST) \/lobbies\/\d+\/messages$/,
    ["sdk.social_layer"],
  ],
  [/^POST \/applications\/(\d+|@me)\/attachment$/, []],
];
export function checkScope(l: Login, method: string, path: string): void {
  const rule = RULES.find(([re]) => re.test(`${method} ${path}`));
  if (
    !rule ||
    !rule[1].every((s) => l.scopes.includes(s)) ||
    (/\/applications\/(\d+)/.exec(path)?.[1] ?? l.app_id) !== l.app_id
  ) {
    throw new ApiError(401, 0, "401: Unauthorized");
  }
}

// ---- The page where a person says yes ----
const bad = (key: string, why: string) => invalidForm(key, "BASE_TYPE_CHOICES", why);
/** An address that can take the person back. A "javascript:" address would run code in our page. */
export function checkRedirect(text: unknown): string {
  let u: URL;
  try {
    u = new URL(String(text));
  } catch {
    throw bad("redirect_uri", "Not a well formed URL.");
  }
  if (/^(javascript|data|vbscript|file|blob|about|view-source):$/.test(u.protocol)) {
    throw bad("redirect_uri", "This type of address is not allowed.");
  }
  return String(text);
}

/** A person gets an app for themselves, or removes it. */
export function installFor(w: World, appId: ID, userId: ID, on: boolean): void {
  const app = w.apps.get(appId);
  if (!app) {
    throw unknown("Application", 10002);
  }
  const others = (app.user_installs ?? []).filter((id) => id !== userId);
  if (!on && others.length === (app.user_installs ?? []).length) {
    return;
  }
  w.apps.set(app.id, { ...app, user_installs: on ? [...others, userId] : others });
  if (!on) {
    w.tellApp(app.id, "APPLICATION_DEAUTHORIZED", { user: wire.user(w.requireUser(userId)) });
  }
  for (const g of w.guildsOf(userId)) {
    w.emit({ t: "SANDCORD_REFRESH", guild_id: g.id, only_app: "", d: {} });
  }
}
/** With `check`, it only tells the page what the app asks for. Gives null as the address if the app wants no answer. */
export function authorize(w: World, b: Fields) {
  const app = w.apps.get(String(b.client_id));
  const user = w.requireUser(String(b.user_id));
  if (!app) {
    throw unknown("Application", 10002);
  }
  if (user.bot) {
    throw bad("user_id", "A bot cannot log in.");
  }
  const config = app.about?.integration_types_config ?? { "0": {} };
  const own = b.integration_type != null && String(b.integration_type) === "1";
  if (b.integration_type != null && !(String(b.integration_type) in config)) {
    throw bad(
      "integration_type",
      "The app does not support this way to be installed. Change it on the page Installation.",
    );
  }
  const scopes = [
    ...new Set(
      String(
        b.scope ||
          (own
            ? config["1"]?.oauth2_install_params?.scopes.join(" ") || "applications.commands"
            : app.about?.install_params?.scopes.join(" ")) ||
          "bot applications.commands",
      )
        .split(/[\s+]+/)
        .filter(Boolean),
    ),
  ];
  const has = (s: string) => scopes.includes(s);
  for (const s of scopes) {
    if (!SCOPES.includes(s)) {
      throw bad("scope", `Unknown scope "${s}".`);
    }
  }
  const type =
    b.response_type ||
    (scopes.every((s) => s === "bot" || s === "applications.commands") ? null : "code");
  if (own && has("bot")) {
    throw bad("scope", "An app for one person has no bot in a server.");
  }
  if (type && type !== "code" && type !== "token") {
    throw bad("response_type", "Value must be one of ('code', 'token').");
  }
  const redirect = type ? checkRedirect(b.redirect_uri) : null;
  const saved = app.redirect_uris ?? [];
  if (redirect && (saved.length ? !saved.includes(redirect) : !/^https?:/.test(redirect))) {
    throw bad(
      "redirect_uri",
      `"${redirect}" is not in the list of redirect addresses of this app. Add it on the developer page.`,
    );
  }
  if (b.code_challenge && b.code_challenge_method !== "S256") {
    throw bad("code_challenge_method", "Value must be S256.");
  }
  if (has("role_connections.write") && (b.code_challenge || type === "token")) {
    throw bad("scope", "role_connections.write needs the code login with a client secret.");
  }
  // An address with only the ID of the app uses the default rights of the app.
  const asked = b.permissions ?? (b.scope ? 0 : (app.about?.install_params?.permissions ?? 0));
  const permissions = /^\d{1,20}$/.test(String(asked)) ? BigInt(asked) : null;
  if (permissions === null) {
    throw bad("permissions", "Must be a number.");
  }

  const back = (values: Fields, hash = false) => {
    const u = new URL(redirect!);
    const q = hash ? new URLSearchParams() : u.searchParams;
    for (const [k, v] of Object.entries({
      ...values,
      ...(b.state != null ? { state: b.state } : {}),
      iss: ISSUER,
    })) {
      q.set(k, String(v));
    }
    if (hash) {
      u.hash = q.toString();
    }
    return u.href;
  };
  if (b.check) {
    const known = new Set(
      [...w.logins.values()]
        .filter((l) => l.app_id === app.id && l.user_id === user.id)
        .flatMap((l) => l.scopes),
    );
    return {
      application: wire.application(w, app),
      scopes,
      permissions: permissions.toString(),
      redirect,
      ways: Object.keys(config),
      own,
      needs_guild: has("bot"),
      needs_channel: has("webhook.incoming"),
      authorized: !has("bot") && !has("webhook.incoming") && scopes.every((s) => known.has(s)),
      guilds: w
        .guildsOf(user.id)
        .filter((g) => (w.permissions(user.id, g.id) & P.MANAGE_GUILD) === P.MANAGE_GUILD)
        .map((g) => ({ id: g.id, name: g.name, added: !!w.member(g.id, app.id) })),
    };
  }
  if (b.deny) {
    return {
      location:
        redirect &&
        back(
          {
            error: "access_denied",
            error_description: "The resource owner or authorization server denied the request",
          },
          type === "token",
        ),
    };
  }

  let guild_id: ID | undefined;
  const done = w.atomic(() => {
    let webhook_id: ID | undefined;
    if (has("bot")) {
      if (!b.guild_id) {
        throw invalidForm("guild_id", "BASE_TYPE_REQUIRED", "Choose a server.");
      }
      guild_id = w.guild(user.id, String(b.guild_id), P.MANAGE_GUILD).id;
    }
    if (has("webhook.incoming")) {
      const h = createWebhook(w, user.id, String(b.channel_id ?? ""), {
        name: w.users.get(app.id)!.username,
      });
      w.webhooks.set(h.id, { ...h, app_id: app.id });
      webhook_id = h.id;
    }
    if (guild_id) {
      w.addBot(guild_id, app.id, permissions, user.id); // Last, because the server hears about it at once.
    }
    if (own && has("applications.commands")) {
      installFor(w, app.id, user.id, true);
    }
    const kept = scopes.filter((s) => s !== "bot");
    if (!type) {
      return { location: null };
    }
    if (type === "token") {
      return { location: back(giveLogin(w, app.id, user.id, kept), true) };
    }
    const code = secret();
    const { codes } = temp(w);
    for (const [k, v] of codes) {
      if (Date.now() - v.at > CODE_LIFE) {
        codes.delete(k);
      }
    }
    codes.set(code, {
      app_id: app.id,
      user_id: user.id,
      scopes: kept,
      redirect_uri: redirect!,
      at: Date.now(),
      ...(b.code_challenge ? { challenge: String(b.code_challenge) } : {}),
      ...(b.nonce ? { nonce: String(b.nonce) } : {}),
      ...(guild_id ? { guild_id } : {}),
      ...(webhook_id ? { webhook_id } : {}),
    });
    return {
      location: back({
        code,
        ...(guild_id ? { guild_id, permissions: permissions.toString() } : {}),
      }),
    };
  });
  w.tellApp(app.id, "APPLICATION_AUTHORIZED", {
    ...(guild_id
      ? { integration_type: 0 }
      : own || has("applications.commands")
        ? { integration_type: 1 }
        : {}),
    user: wire.user(user),
    scopes,
    ...(guild_id ? { guild: wire.guild(w, w.guilds.get(guild_id)!) } : {}),
  });
  return done;
}

// ---- Tokens ----
const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** An error in the form that OAuth2 has, not Discord's own. */
const wrong = (error: string, error_description: string, status = 400) =>
  json({ error, error_description }, status);
/** Any secret is right, as any bot token is right. But an app that sends none is told so. */
export function clientOf(c: C, w: World): { app: App; secret: boolean } | null {
  const b = c.get("body");
  const basic = /^Basic (.+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  const [user, pass] = basic
    ? Buffer.from(basic, "base64")
        .toString()
        .split(/:(.*)/s)
        .map((x) => {
          try {
            return decodeURIComponent(x);
          } catch {
            return x;
          }
        })
    : [];
  const id = String(user ?? b.client_id ?? "");
  const app = /^\d{17,20}$/.test(id) ? w.apps.get(id) : undefined;
  return app ? { app, secret: !!(pass ?? b.client_secret) } : null;
}
function rsa(w: World) {
  const t = temp(w);
  // ponytail: the key lives until the server stops. Save it if an id_token must stay valid after a restart.
  if (!t.key) {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    t.key = {
      pem: privateKey,
      jwk: { ...publicKey.export({ format: "jwk" }), use: "sig", alg: "RS256", kid: newId() },
    };
  }
  return t.key;
}
const email = (w: World, id: ID) =>
  `${
    w.users
      .get(id)!
      .username.toLowerCase()
      .replace(/[^a-z0-9._-]/g, "") || "user"
  }@example.com`;
const about = (w: World, l: { user_id: ID; scopes: string[] }) => {
  const u = w.users.get(l.user_id)!;
  return {
    sub: u.id,
    ...(l.scopes.includes("email") ? { email: email(w, u.id), email_verified: true } : {}),
    ...(l.scopes.includes("identify")
      ? {
          preferred_username: u.username,
          nickname: u.global_name,
          ...(u.avatar ? { picture: `${w.baseUrl}/cdn/avatars/${u.id}/${u.avatar}.png` } : {}),
          locale: "en-US",
        }
      : {}),
  };
};
export function idToken(w: World, appId: ID, userId: ID, scopes: string[], nonce?: string): string {
  const key = rsa(w);
  const now = Math.floor(Date.now() / 1000);
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const text = `${part({ alg: "RS256", typ: "JWT", kid: key.jwk.kid })}.${part({ iss: ISSUER, aud: appId, iat: now, auth_time: now, exp: now + 3600, ...(nonce ? { nonce } : {}), ...about(w, { user_id: userId, scopes }) })}`;
  return `${text}.${sign("sha256", Buffer.from(text), key.pem).toString("base64url")}`;
}
export const metadata = (origin: string) => ({
  issuer: ISSUER,
  authorization_endpoint: `${origin}/oauth2/authorize`,
  token_endpoint: `${origin}/api/oauth2/token`,
  revocation_endpoint: `${origin}/api/oauth2/token/revoke`,
  userinfo_endpoint: `${origin}/api/oauth2/userinfo`,
  jwks_uri: `${origin}/api/oauth2/keys`,
  scopes_supported: SCOPES,
  response_types_supported: ["code", "token"],
  grant_types_supported: ["authorization_code", "refresh_token", "client_credentials", "implicit"],
  subject_types_supported: ["public"],
  id_token_signing_alg_values_supported: ["RS256"],
  token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
  code_challenge_methods_supported: ["S256"],
  authorization_response_iss_parameter_supported: true,
});

// ---- Linked roles ----
/** 1 to 4 compare numbers, 5 and 6 compare a date with "days ago", 7 and 8 compare yes or no. */
const passes = (type: number, have: string | undefined, want: number): boolean => {
  if (have === undefined) {
    return false;
  }
  const n = type === 5 || type === 6 ? Date.parse(have) : Number(have);
  const day = Date.now() - want * 86400_000;
  return (
    [n <= want, n >= want, n === want, n !== want, n <= day, n >= day, n === want, n !== want][
      type - 1
    ] ?? false
  );
};
/** Gives and takes linked roles, so that they fit the data that the app stored. */
export function syncLinks(w: World, userId: ID): void {
  for (const g of w.guildsOf(userId)) {
    for (const r of w.rolesOf(g.id)) {
      if (!r.links) {
        continue;
      }
      const app = w.apps.get(r.links.app_id);
      const data = w.links.get(`${r.links.app_id}:${userId}`);
      const fits =
        !!data &&
        r.links.rules.every((x) => {
          const m = app?.role_metadata?.find((y) => y.key === x.key);
          return m && passes(m.type, data.metadata[x.key], x.value);
        });
      if (fits !== w.member(g.id, userId)!.roles.includes(r.id)) {
        w.setMemberRole(SYSTEM, g.id, userId, r.id, fits);
      }
    }
  }
}
export function setRoleLinks(w: World, b: Fields) {
  const r = w.roles.get(String(b.role_id));
  const app = b.app_id ? w.apps.get(String(b.app_id)) : null;
  if (!r || r.guild_id !== b.guild_id || isManaged(r) || r.id === r.guild_id) {
    throw unknown("Role", 10011);
  }
  if (app === undefined) {
    throw unknown("Application", 10002);
  }
  const rules = (Array.isArray(b.rules) ? b.rules : []).map((x: Fields) => {
    if (!app?.role_metadata?.some((m) => m.key === x?.key)) {
      throw bad("rules", `Unknown key "${x?.key}".`);
    }
    if (!Number.isFinite(x.value)) {
      throw bad("rules", "The value must be a number.");
    }
    return { key: String(x.key), value: Number(x.value) };
  });
  const { links: _, ...rest } = r;
  const next = app ? { ...rest, links: { app_id: app.id, rules } satisfies RoleLink } : rest;
  w.roles.set(r.id, next);
  w.emit({
    t: "GUILD_ROLE_UPDATE",
    guild_id: r.guild_id,
    d: { guild_id: r.guild_id, role: wire.role(next) },
  });
  if (app) {
    for (const m of w.membersOf(r.guild_id)) {
      syncLinks(w, m.user_id);
    }
  }
  return wire.role(next);
}
export function setConnections(w: World, userId: ID, items: unknown): void {
  const u = w.requireUser(userId);
  w.users.set(u.id, {
    ...u,
    connections: list(items)
      .slice(0, 50)
      .map((x) => {
        if (!PROVIDERS.includes(x?.type)) {
          throw bad("connections", `Unknown service "${x?.type}".`);
        }
        return { type: String(x.type), name: str(x.name, "name", 1, 100) };
      }),
  });
}

/** For a route that is for people. A bot token cannot use it, but our own pages can. */
export const person = (c: C): ID => {
  const id = c.get("actor");
  if (c.get("app") && !c.get("login")) {
    throw new ApiError(403, 20001, "Bots cannot use this endpoint");
  }
  if (id === SYSTEM) {
    throw new ApiError(400, 0, "sandcord: choose a user for this action");
  }
  return id;
};

export function oauth(r: Router, { world: w, me, self, ownApp }: Kit): void {
  r.post("/oauth2/token", (c) => {
    const b = object(c.get("body"));
    const who = clientOf(c, w);
    const grant = b.grant_type;
    if (!who) {
      return wrong("invalid_client", "Unknown client id.", 401);
    }
    const { app } = who;
    const needSecret = () => wrong("invalid_client", "Send the client secret, or use PKCE.", 401);
    if (grant === "authorization_code") {
      const { codes } = temp(w);
      const x = codes.get(String(b.code));
      if (x && !x.challenge && !who.secret) {
        return needSecret();
      }
      codes.delete(String(b.code));
      if (!x || !w.users.has(x.user_id) || x.app_id !== app.id || Date.now() - x.at > CODE_LIFE) {
        return wrong("invalid_grant", 'Invalid "code" in request.');
      }
      if (x.redirect_uri !== b.redirect_uri) {
        return wrong("invalid_grant", 'Invalid "redirect_uri" in request.');
      }
      if (x.challenge && !same(hash(String(b.code_verifier ?? "")), x.challenge)) {
        return wrong("invalid_grant", 'Invalid "code_verifier" in request.');
      }
      const h = x.webhook_id ? w.webhooks.get(x.webhook_id) : undefined;
      const g = x.guild_id ? w.guilds.get(x.guild_id) : undefined;
      return json({
        ...giveLogin(w, app.id, x.user_id, x.scopes, { refresh: true, public: !who.secret }),
        ...(x.scopes.includes("openid")
          ? { id_token: idToken(w, app.id, x.user_id, x.scopes, x.nonce) }
          : {}),
        ...(g ? { guild: wire.guild(w, g) } : {}),
        ...(h
          ? {
              webhook: {
                ...webhook(w, h, SYSTEM, false),
                url: `${w.baseUrl}${w.secretPath}/api/webhooks/${h.id}/${h.token}`,
              },
            }
          : {}),
      });
    }
    if (grant === "refresh_token") {
      const key = hash(String(b.refresh_token));
      const old = [...w.logins].find(([, l]) => l.refresh === key && l.app_id === app.id);
      if (!who.secret && !app.public_client) {
        return needSecret();
      }
      if (!old) {
        return wrong("invalid_grant", 'Invalid "refresh_token" in request.');
      }
      w.logins.delete(old[0]);
      const { user_id, scopes } = old[1];
      return json({
        ...giveLogin(w, app.id, user_id, scopes, { refresh: true, public: old[1].public }),
        ...(scopes.includes("openid") ? { id_token: idToken(w, app.id, user_id, scopes) } : {}),
      });
    }
    if (grant === "client_credentials") {
      if (!who.secret) {
        return needSecret();
      }
      const scopes = String(b.scope ?? "identify")
        .split(/\s+/)
        .filter(Boolean);
      const odd = scopes.find((s) => !SCOPES.includes(s));
      if (odd) {
        return wrong(
          "invalid_scope",
          `The requested scope "${odd}" is invalid, unknown, or malformed.`,
        );
      }
      return json(giveLogin(w, app.id, w.ownerOf(app).id, scopes));
    }
    return wrong(
      grant ? "unsupported_grant_type" : "invalid_request",
      "Grant type must be authorization_code, refresh_token or client_credentials.",
    );
  });
  r.post("/oauth2/token/revoke", (c) => {
    const who = clientOf(c, w);
    const key = hash(String(object(c.get("body")).token));
    if (!who) {
      return wrong("invalid_client", "Unknown client id.", 401);
    }
    const l = [...w.logins].find(
      ([k, l]) => (k === key || l.refresh === key) && l.app_id === who.app.id,
    )?.[1];
    if (l && !who.secret && !l.public) {
      return wrong("invalid_client", "Send the client secret.", 401);
    }
    if (l) {
      dropLogins(w, l.app_id, l.user_id);
    }
    return json({});
  });
  r.get("/oauth2/keys", () => json({ keys: [rsa(w).jwk] }));
  r.get("/oauth2/@me", (c) => {
    const l = c.get("login");
    const app = l ? w.apps.get(l.app_id)! : ownApp(c);
    const user = l ? l.scopes.includes("identify") && w.users.get(l.user_id) : w.users.get(app.id);
    return json({
      application: wire.application(w, app),
      scopes: l?.scopes ?? ["bot", "applications.commands"],
      expires: new Date(l?.expires ?? Date.now() + WEEK * 1000).toISOString(),
      ...(user ? { user: wire.user(user) } : {}),
    });
  });
  r.get("/oauth2/userinfo", (c) =>
    json(about(w, { user_id: person(c), scopes: c.get("login")?.scopes ?? ["identify", "email"] })),
  );
  r.get("/users/@me", (c) => {
    const l = c.get("login");
    const u = w.requireUser(self(c));
    const { email: _, ...rest } = wire.selfUser(u);
    return json(
      u.bot
        ? { ...rest, email: null }
        : { ...rest, ...(!l || l.scopes.includes("email") ? { email: email(w, u.id) } : {}) },
    );
  });
  r.get("/users/@me/guilds/:guild/member", (c) =>
    json(wire.member(w, w.requireMember(c.req.param("guild"), person(c)))),
  );
  r.get("/users/@me/connections", (c) =>
    json(
      (w.users.get(person(c))!.connections ?? []).map((x) => ({
        id: hash(`${x.type}:${x.name}`).slice(0, 16),
        name: x.name,
        type: x.type,
        friend_sync: false,
        show_activity: true,
        two_way_link: false,
        verified: true,
        visibility: 1,
      })),
    ),
  );

  const meta = "/applications/:app/role-connections/metadata";
  r.get(meta, (c) => json(ownApp(c).role_metadata ?? []));
  r.put(meta, (c) => {
    const app = ownApp(c);
    const items = list(c.get("body"));
    if (items.length > 5) {
      throw invalidForm("_root", "BASE_TYPE_MAX_LENGTH", "Must be 5 or fewer in length.");
    }
    const next = items.map((x) => {
      object(x);
      if (!Number.isInteger(x.type) || x.type < 1 || x.type > 8) {
        throw bad("type", "Value must be one of (1, 2, 3, 4, 5, 6, 7, 8).");
      }
      if (!/^[a-z0-9_]{1,50}$/.test(String(x.key))) {
        throw invalidForm("key", "STRING_TYPE_REGEX", "Use 1 to 50 of a-z, 0-9 and _.");
      }
      return {
        type: x.type,
        key: String(x.key),
        name: str(x.name, "name", 1, 100),
        description: str(x.description, "description", 1, 200),
        ...(x.name_localizations ? { name_localizations: x.name_localizations } : {}),
        ...(x.description_localizations
          ? { description_localizations: x.description_localizations }
          : {}),
      };
    });
    if (new Set(items.map((x) => x.key)).size !== items.length) {
      throw bad("key", "Each key must be different.");
    }
    app.role_metadata = next;
    w.apps.set(app.id, app);
    return json(next);
  });

  const link = "/users/@me/applications/:app/role-connection";
  const keyOf = (c: C) => `${c.req.param("app")}:${person(c)}`;
  const shown = (key: string) => {
    const x = w.links.get(key);
    return json({
      ...(x?.platform_name ? { platform_name: x.platform_name } : {}),
      platform_username: x?.platform_username ?? null,
      metadata: x?.metadata ?? {},
    });
  };
  r.get(link, (c) => shown(keyOf(c)));
  r.put(link, (c) => {
    const key = keyOf(c);
    const app = w.apps.get(c.req.param("app"));
    const b = object(c.get("body"));
    if (!app) {
      throw unknown("Application", 10002);
    }
    const values = Object.fromEntries(
      Object.entries(b.metadata ?? {}).map(([k, v]) => {
        const m = app.role_metadata?.find((x) => x.key === k);
        const text = typeof v === "boolean" ? String(Number(v)) : String(v);
        if (!m) {
          throw bad(`metadata.${k}`, "Unknown key. Register it first.");
        }
        if (
          text.length > 100 ||
          (m.type === 5 || m.type === 6
            ? Number.isNaN(Date.parse(text))
            : m.type > 6
              ? text !== "0" && text !== "1"
              : !/^-?\d+$/.test(text))
        ) {
          throw bad(`metadata.${k}`, "The value does not fit the type of this key.");
        }
        return [k, text];
      }),
    );
    w.links.set(key, {
      platform_name: b.platform_name ? str(b.platform_name, "platform_name", 0, 50) : null,
      platform_username: b.platform_username
        ? str(b.platform_username, "platform_username", 0, 100)
        : null,
      metadata: values,
    });
    syncLinks(w, me(c)!);
    return shown(key);
  });
  r.delete(link, (c) => {
    w.links.delete(keyOf(c));
    syncLinks(w, me(c)!);
    return new Response(null, { status: 204 });
  });
}
