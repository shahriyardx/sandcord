import { createPrivateKey, randomBytes, sign } from "node:crypto";
import { ownersOf } from "./commands.ts";
import { checkComponents, flat } from "./components.ts";
import { invalidForm } from "./embeds.ts";
import { launch } from "./features/lobbies.ts";
import { owned } from "./features/shop.ts";
import { MAX_FILE } from "./files.ts";
import type { Gateway } from "./gateway.ts";
import { newId, parseJson, toJson } from "./ids.ts";
import type { Log } from "./log.ts";
import { P } from "./permissions.ts";
import {
  type Activity,
  ApiError,
  type App,
  type Channel,
  type Command,
  type ID,
  type InteractionInfo,
  type Message,
  type Upload,
} from "./types.ts";
import * as wire from "./wire.ts";
import { MAY_SET, type NewMessage, type World } from "./world.ts";

type Any = Record<string, any>;
/** What the person who used the command or button sees. */
export type Result = {
  id: ID;
  result: "message" | "deferred" | "update" | "modal" | "choices" | "launch" | "premium" | "failed";
  message_id?: ID;
  modal?: Any;
  choices?: Any[];
  text?: string;
  activity?: Activity;
};
interface Interaction {
  id: ID;
  token: string;
  app_id: ID;
  type: number;
  user_id: ID;
  channel_id: ID;
  at: number;
  info: InteractionInfo;
  state: "waiting" | "answered" | "failed";
  source_id?: ID;
  original_id?: ID;
  modal?: Any /** The person sent the form. */;
  sent?: boolean /** The app is not here itself. */;
  guest: boolean /** Only the person may see the answers. */;
  quiet: boolean;
  more?: number;
  settle: (r: Omit<Result, "id">) => void;
}
const LIFE = 15 * 60_000;
const EPHEMERAL = 64;
const LOADING = 128;
/** What an app can do that works for one person only. */
const GUEST = P.ATTACH_FILES | P.EMBED_LINKS | P.MENTION_EVERYONE;

/** Reads a file that our own page sends as { filename, data: "data:..." }. */
const upload = (f: any, key: string): Upload => {
  const m = /^data:([^;,]*)[^,]*;base64,(.*)$/s.exec(String(f?.data));
  if (!m) {
    throw invalidForm(key, "BASE_TYPE_REQUIRED", "A file is required");
  }
  return {
    key: "0",
    filename: String(f.filename ?? "file"),
    type: m[1]!,
    bytes: new Uint8Array(Buffer.from(m[2]!, "base64")),
  };
};

/** Slash commands, buttons, menus and forms: from the person to the bot and back. */
export class Interactions {
  /** Discord gives a bot 3 seconds for its first answer. */
  wait = 3000;
  #byToken = new Map<string, Interaction>();
  constructor(
    private world: World,
    private gateway: Gateway,
    private log: Log,
  ) {
    world.onEvent((e) => {
      if (e.t.startsWith("ENTITLEMENT_") && e.only_app) {
        this.webhookEvent(e.only_app, e.t, e.d);
      }
    });
    world.tellApp = (app, type, data) => this.webhookEvent(app, type, data);
  }

  /** Sends an event to the web address of the app, if the app wants this type. */
  /** When a web address misses an event, it gets it again after these times. Discord also gives up after about 10 minutes. */
  again = [2_000, 10_000, 60_000, 180_000, 340_000];
  webhookEvent(appId: ID, type: string, data: unknown): void {
    const app = this.world.apps.get(appId);
    if (
      !app?.event_webhooks_url ||
      app.event_webhooks_status !== 2 ||
      !app.event_webhooks_types?.includes(type)
    ) {
      return;
    }
    const event = { type, timestamp: new Date().toISOString(), data };
    const note = (text: string) =>
      this.log.add({
        kind: "event",
        app_id: appId,
        t: type,
        d: data,
        ...(text ? { skipped: text } : {}),
      });
    const url = app.event_webhooks_url;
    const go = (n: number): void => {
      const missed = (why: string) => {
        const wait = this.again[n];
        note(
          `${why}${wait === undefined ? ", and this was the last try" : `, next try in ${wait / 1000} s`}`,
        );
        // Not when the app has another address by then.
        if (wait !== undefined) {
          setTimeout(() => {
            if (this.world.apps.get(appId)?.event_webhooks_url === url) {
              go(n + 1);
            }
          }, wait).unref();
        }
      };
      this.#post(url, app, { version: 1, application_id: appId, type: 1, event }, 3000).then(
        (r) => (r.ok ? note("") : missed(`the web address gave status ${r.status}`)),
        (e) => missed(`the web address did not answer: ${(e as Error).message}`),
      );
    };
    go(0);
  }
  /** Discord sends a ping before it saves the address. */
  async checkEventsUrl(app: App, url: unknown): Promise<string | null> {
    if (url === null || url === "") {
      return null;
    }
    const wrong = (why: string) =>
      invalidForm(
        "event_webhooks_url",
        "APPLICATION_EVENT_WEBHOOKS_URL_VALIDATION_FAILED",
        `The specified event webhook url could not be verified. ${why}`,
      );
    if (typeof url !== "string" || !/^https?:\/\//.test(url)) {
      throw wrong("It must start with http:// or https://.");
    }
    const r = await this.#post(
      url,
      app,
      { version: 1, application_id: app.id, type: 0 },
      3000,
    ).catch((e) => {
      throw wrong((e as Error).message);
    });
    if (!r.ok) {
      throw wrong(`It must answer the ping with status 204. It gave ${r.status}.`);
    }
    return url;
  }

  /** The commands that one person can use in a channel. */
  available(userId: ID, channelId: ID) {
    const w = this.world;
    const c = w.channel(userId, channelId);
    return [...w.apps.values()].flatMap((a) =>
      a.commands
        .filter((x) => ownersOf(w, a, x, userId, c))
        .map((x) => ({ ...wire.command(a, x), bot: wire.user(w.users.get(a.id)!) })),
    );
  }
  /** Is the app here, for all people or for this one? */
  #present(a: App, c: Channel, user: ID) {
    return (
      (c.guild_id ? !!this.world.member(c.guild_id, a.id) : !!c.recipient_ids?.includes(a.id)) ||
      !!a.user_installs?.includes(user)
    );
  }

  /** The newest form that a bot opened for a person, and that is not sent yet. */
  form(userId: ID) {
    const i = [...this.#byToken.values()].findLast(
      (x) => x.user_id === userId && x.modal && !x.sent,
    );
    if (!i) {
      throw new ApiError(404, 0, "No form is open for this person.");
    }
    return { id: i.id, channel_id: i.channel_id, modal: i.modal };
  }

  /** Someone uses a command (2), a button or menu (3), types in an option (4), or sends a form (5). */
  async run(b: Any): Promise<Result> {
    const w = this.world;
    const user = w.requireUser(String(b.user_id));
    const type = Number(b.type);
    const parent =
      type === 5
        ? [...this.#byToken.values()].find(
            (x) => x.id === b.parent_id && x.user_id === user.id && x.modal,
          )
        : undefined;
    if (type === 5 && !parent) {
      throw new ApiError(404, 10062, "Unknown interaction");
    }
    const c = w.channel(user.id, parent?.channel_id ?? String(b.channel_id));
    const found = new Resolved(w, c, user.id);
    const info: InteractionInfo = { id: newId(), type, user_id: user.id };
    let appId: ID;
    let data: Any;
    let message: Message | undefined;

    if (type === 2 || type === 4) {
      const app = w.apps.get(String(b.app_id));
      const command = app?.commands.find((x) => x.id === b.command_id);
      if (!app || !command || !this.#present(app, c, user.id)) {
        throw new ApiError(404, 10063, "Unknown application command");
      }
      const owners = ownersOf(w, app, command, user.id, c);
      if (owners) {
        info.owners = owners;
      } else {
        throw new ApiError(403, 50013, "You cannot use this command here.");
      }
      found.app = appId = app.id;
      data = this.#command(command, b, found, type === 4, info);
    } else if (type === 3) {
      message = w.message(c.id, String(b.message_id), user.id);
      const part = flat(message.components as Any[]).find((x) => x.custom_id === b.custom_id);
      if (!part || part.disabled) {
        throw invalidForm(
          "custom_id",
          "COMPONENT_VALIDATION_FAILED",
          "Component validation failed",
        );
      }
      const owner = message.webhook_author ? (message.application_id ?? "") : message.author_id;
      if (!w.apps.has(owner)) {
        throw new ApiError(400, 0, "sandcord: this message is not from a bot");
      }
      found.app = appId = owner;
      data = {
        custom_id: part.custom_id,
        component_type: part.type,
        id: part.id,
        ...(part.min_values !== undefined ? { values: found.values(part, b.values) } : {}),
        ...(part.type !== 2 && part.type !== 3 ? found.json() : {}),
      };
      info.source = message.id;
      if (message.interaction?.owners) {
        info.owners = message.interaction.owners;
      }
    } else if (type === 5) {
      found.app = appId = parent!.app_id;
      if (parent!.source_id) {
        message = w.messages.get(parent!.source_id);
      }
      const answer = (f: Any): Any => {
        const base = { type: f.type, id: f.id };
        const v = b.values?.[f.custom_id];
        if (f.type === 1) {
          return { ...base, components: f.components.map(answer) };
        }
        if (f.type === 18) {
          return { ...base, component: answer(f.component) };
        }
        if (f.type === 10) {
          return base;
        }
        return { ...base, custom_id: f.custom_id, ...found.field(f, v, b.files?.[f.custom_id]) };
      };
      data = {
        custom_id: parent!.modal!.custom_id,
        components: parent!.modal!.components.map(answer),
        ...found.json(),
      };
      info.parent = parent!.info;
      if (parent!.info.owners) {
        info.owners = parent!.info.owners;
      }
      parent!.sent = true;
    } else {
      throw invalidForm("type", "BASE_TYPE_CHOICES", "Value must be one of (2, 3, 4, 5).");
    }

    const guild = c.guild_id ? w.guilds.get(c.guild_id)! : undefined;
    const perms = (id: ID) => w.permissions(id, c.guild_id, c).toString();
    // The app is not in this server or chat itself: it works for one person only.
    const guest = !!info.owners && !info.owners["0"];
    const mine = guild ? w.permissions(user.id, guild.id, c) : 0n;
    const quiet =
      guest &&
      !!guild &&
      (mine & (P.USE_EXTERNAL_APPS | P.SEND_MESSAGES)) !== (P.USE_EXTERNAL_APPS | P.SEND_MESSAGES);
    let settle!: Interaction["settle"];
    const settled = new Promise<Omit<Result, "id">>((f) => {
      settle = f;
    });
    const i: Interaction = {
      id: info.id,
      token: `aW50ZXJhY3Rpb246${randomBytes(48).toString("base64url")}`,
      app_id: appId,
      type,
      user_id: user.id,
      channel_id: c.id,
      at: Date.now(),
      info,
      state: "waiting",
      source_id: message?.id,
      settle,
      guest,
      quiet,
    };
    for (const [k, old] of this.#byToken) {
      if (Date.now() - old.at > LIFE) {
        this.#byToken.delete(k);
      }
    }
    this.#byToken.set(i.token, i);
    const owns = owned(w, appId, user.id, c.guild_id);
    const payload = {
      id: i.id,
      application_id: appId,
      type,
      data,
      token: i.token,
      version: 1,
      channel_id: c.id,
      channel: { ...wire.channel(w, c, appId), permissions: perms(user.id) },
      ...(guild
        ? {
            guild_id: guild.id,
            guild: { id: guild.id, locale: w.settings(guild).preferred_locale, features: [] },
            guild_locale: w.settings(guild).preferred_locale,
            member: {
              ...wire.member(w, w.member(guild.id, user.id)!),
              permissions: perms(user.id),
            },
          }
        : { user: wire.user(user) }),
      ...(message ? { message: wire.message(w, message, appId) } : {}),
      app_permissions:
        guest || !guild
          ? (guild
              ? GUEST & mine
              : c.type === 1 && c.recipient_ids!.includes(appId)
                ? GUEST | P.USE_EXTERNAL_EMOJIS
                : GUEST
            ).toString()
          : perms(appId),
      locale: String(b.locale ?? "en-US"),
      entitlements: owns,
      entitlement_sku_ids: owns.map((x) => x.sku_id),
      authorizing_integration_owners: info.owners ?? { 0: guild?.id ?? "0" },
      context: guild ? 0 : c.type === 1 && c.recipient_ids!.includes(appId) ? 1 : 2,
      attachment_size_limit: MAX_FILE,
    };
    const fail = (text: string) => {
      if (i.state === "waiting") {
        i.state = "failed";
        settle({ result: "failed", text });
      }
    };
    const timer = setTimeout(() => fail("The application did not respond"), this.wait);
    const url = w.apps.get(appId)!.interactions_endpoint_url;
    if (url) {
      this.log.add({ kind: "event", app_id: appId, t: "INTERACTION_CREATE", d: payload });
      void this.#post(url, w.apps.get(appId)!, payload)
        .then(async (r) => {
          if (!r.ok) {
            throw new Error(`status ${r.status}`);
          }
          const form = r.headers.get("content-type")?.startsWith("multipart/")
            ? await r.formData()
            : null;
          const uploads = form
            ? await Promise.all(
                ([...form.entries()] as [string, string | File][])
                  .filter((x): x is [string, File] => typeof x[1] !== "string")
                  .map(async ([k, f]) => ({
                    key: /\d+/.exec(k)?.[0] ?? "0",
                    filename: f.name,
                    type: f.type,
                    bytes: new Uint8Array(await f.arrayBuffer()),
                  })),
              )
            : [];
          // A bot can also send its answer to the callback address, and give an empty answer here.
          const text = form ? String(form.get("payload_json")) : await r.text();
          if (text && i.state === "waiting") {
            this.callback(i.id, i.token, parseJson(text), uploads);
          }
        })
        .catch((e) => {
          this.log.add({
            kind: "gateway",
            app_id: appId,
            text: `${url} gave a wrong answer: ${(e as Error).message}`,
          });
          fail("The application did not respond");
        });
    } else if (!this.gateway.deliver(appId, c.guild_id, "INTERACTION_CREATE", payload)) {
      fail("The bot is offline, so nobody can answer.");
    }
    const r = await settled;
    clearTimeout(timer);
    return { ...r, id: i.id };
  }

  #command(command: Command, b: Any, found: Resolved, typing: boolean, info: InteractionInfo): Any {
    const def = command.body as Any;
    const base = {
      id: command.id,
      name: def.name,
      type: def.type,
      ...(command.guild_id ? { guild_id: command.guild_id } : {}),
    };
    info.name = def.name;
    info.command_type = def.type;
    if (def.type === 2) {
      const id = String(b.target_id);
      found.user(id);
      info.target_user = id;
      return { ...base, target_id: id, ...found.json() };
    }
    if (def.type === 3) {
      const id = String(b.target_id);
      found.message(id);
      info.target_message = id;
      return { ...base, target_id: id, ...found.json() };
    }
    const words = [def.name];
    const fill = (defs: Any[], given: unknown): Any[] => {
      const list = Array.isArray(given) ? given : [];
      for (const g of list) {
        if (!defs.some((d) => d.name === g?.name)) {
          throw invalidForm(
            `options.${g?.name}`,
            "UNKNOWN_OPTION",
            `This command has no option "${g?.name}".`,
          );
        }
      }
      if (defs.some((d) => d.type <= 2)) {
        const d = defs.find((x) => x.name === list[0]?.name);
        if (!d) {
          throw invalidForm("options", "BASE_TYPE_REQUIRED", "Choose a sub-command.");
        }
        words.push(d.name);
        return [{ name: d.name, type: d.type, options: fill(d.options ?? [], list[0].options) }];
      }
      return defs.flatMap((d) => {
        const g = list.find((x) => x.name === d.name);
        if (typing) {
          return g
            ? [
                {
                  name: d.name,
                  type: d.type,
                  value: g.value,
                  ...(g.focused ? { focused: true } : {}),
                },
              ]
            : [];
        }
        if (g?.value === undefined || g.value === null || g.value === "") {
          if (d.type === 11 && b.files?.[d.name]) {
            return [{ name: d.name, type: 11, value: found.file(b.files[d.name], d.name) }];
          }
          if (d.required) {
            throw invalidForm(
              `options.${d.name}`,
              "BASE_TYPE_REQUIRED",
              `Option "${d.name}" is required.`,
            );
          }
          return [];
        }
        return [{ name: d.name, type: d.type, value: found.option(d, g.value) }];
      });
    };
    const options = fill(def.options ?? [], b.options);
    info.name = words.join(" ");
    return { ...base, options, ...found.json() };
  }

  // ---- What the bot sends back ----
  #answerable(i: Interaction, t: number) {
    if (i.type === 4 || t === 8) {
      return i.type === 4 && t === 8;
    }
    if (t === 6 || t === 7) {
      return !!i.source_id;
    }
    return t === 4 || t === 5 || t === 10 || t === 12 || (t === 9 && i.type !== 5);
  }
  /** The app of an address that has an interaction or its token in it. */
  appOf(path: string): ID | null {
    return this.#byToken.get(path.split("/")[3] ?? "")?.app_id ?? null;
  }
  callback(id: ID, token: string, body: Any, uploads: Upload[] = []): Any {
    const i = this.#byToken.get(token);
    const w = this.world;
    const t = Number(body.type);
    const data: Any = body.data ?? {};
    if (!i || i.id !== id || i.state === "failed") {
      throw new ApiError(404, 10062, "Unknown interaction");
    }
    if (i.state === "answered") {
      throw new ApiError(400, 40060, "Interaction has already been acknowledged.");
    }
    if (!this.#answerable(i, t)) {
      throw invalidForm(
        "type",
        "INTERACTION_TYPE_INVALID",
        "This callback type cannot answer this interaction.",
      );
    }
    let message: Message | undefined;
    let activity: Activity | undefined;
    let result: Omit<Result, "id">;
    if (t === 4 || t === 5) {
      const flags = Number(data.flags) | (i.quiet ? EPHEMERAL : 0);
      message = this.#send(i, t === 5 ? { flags: flags & EPHEMERAL } : data, uploads, {
        flags: (flags & (t === 5 ? EPHEMERAL : EPHEMERAL | MAY_SET)) | (t === 5 ? LOADING : 0),
        type: i.type === 2 ? (i.info.command_type === 1 ? 20 : 23) : i.source_id ? 19 : 0,
        reply_to: i.type === 2 ? null : (i.source_id ?? null),
      });
      result = { result: t === 4 ? "message" : "deferred", message_id: message.id };
    } else if (t === 6 || t === 7) {
      message = w.messages.get(i.source_id!);
      if (!message) {
        throw new ApiError(404, 10008, "Unknown Message");
      }
      if (t === 7) {
        message = w.rewrite(message, data, uploads);
      }
      result = { result: "update", message_id: message.id };
    } else if (t === 8) {
      if (!Array.isArray(data.choices) || data.choices.length > 25) {
        throw invalidForm("data.choices", "BASE_TYPE_MAX_LENGTH", "Must be 25 or fewer in length.");
      }
      data.choices.forEach((c: any, n: number) => {
        if (
          typeof c?.name !== "string" ||
          !c.name ||
          c.name.length > 100 ||
          !["string", "number"].includes(typeof c.value)
        ) {
          throw invalidForm(
            `data.choices.${n}`,
            "BASE_TYPE_BAD_LENGTH",
            "Must be between 1 and 100 in length.",
          );
        }
      });
      result = { result: "choices", choices: data.choices };
    } else if (t === 9) {
      for (const [k, max] of [
        ["custom_id", 100],
        ["title", 45],
      ] as const) {
        if (typeof data[k] !== "string" || !data[k] || data[k].length > max) {
          throw invalidForm(
            `data.${k}`,
            "BASE_TYPE_BAD_LENGTH",
            `Must be between 1 and ${max} in length.`,
          );
        }
      }
      i.modal = {
        custom_id: data.custom_id,
        title: data.title,
        components: checkComponents(data.components ?? null, "form"),
      };
      if (!i.modal.components.length) {
        throw invalidForm("data.components", "BASE_TYPE_REQUIRED", "This field is required");
      }
      result = { result: "modal", modal: i.modal };
    } else if (t === 10) {
      result = { result: "premium" };
    } else {
      activity = launch(w, i.app_id, i.channel_id, i.user_id);
      result = { result: "launch", activity };
    }
    i.state = "answered";
    i.original_id = message?.id;
    i.settle(result);
    return {
      interaction: {
        id: i.id,
        type: i.type,
        ...(message
          ? {
              response_message_id: message.id,
              response_message_loading: t === 5,
              response_message_ephemeral: !!message.ephemeral_to,
            }
          : {}),
        ...(activity ? { activity_instance_id: activity.instance_id } : {}),
      },
      ...(activity
        ? { resource: { type: t, activity_instance: { id: activity.instance_id } } }
        : {}),
      ...(message && t !== 6 && t !== 5
        ? { resource: { type: t, message: wire.message(w, message, i.app_id) } }
        : {}),
    };
  }
  #send(i: Interaction, body: NewMessage, uploads: Upload[], extra: Partial<Message>): Message {
    return this.world.postAs(
      i.app_id,
      i.channel_id,
      body,
      uploads,
      {
        ...extra,
        application_id: i.app_id,
        webhook_id: i.app_id,
        interaction: { ...i.info, ...(i.original_id ? { original: i.original_id } : {}) },
        ...((extra.flags ?? 0) & EPHEMERAL ? { ephemeral_to: i.user_id } : {}),
      },
      ((extra.flags ?? 0) & LOADING) !== 0,
    );
  }

  /** The bot can use the token for 15 minutes to change its answer and to send more. Undefined: not an interaction token. */
  has(appId: ID, token: string): boolean {
    return this.#byToken.get(token)?.app_id === appId;
  }
  #open(appId: ID, token: string): Interaction {
    const i = this.#byToken.get(token);
    if (!i || i.app_id !== appId || Date.now() - i.at > LIFE) {
      throw new ApiError(401, 50027, "Invalid Webhook Token");
    }
    if (i.state !== "answered") {
      throw new ApiError(404, 10015, "Unknown Webhook");
    }
    return i;
  }
  followUp(appId: ID, token: string, body: Any, uploads: Upload[]): Message {
    const i = this.#open(appId, token);
    const first = i.original_id ? this.world.messages.get(i.original_id) : undefined;
    if (first && first.flags & LOADING) {
      return this.world.rewrite(first, body, uploads);
    }
    if (i.guest && (i.more = (i.more ?? 0) + 1) > 5) {
      throw new ApiError(
        400,
        40094,
        "This interaction has hit the maximum number of follow up messages",
      );
    }
    const flags = Number(body.flags) | (i.quiet ? EPHEMERAL : 0);
    return this.#send(i, body, uploads, {
      flags: flags & EPHEMERAL,
      type: first ? 19 : 0,
      reply_to: first?.id ?? null,
    });
  }
  /** `id` is a message, or "@original" for the first answer. */
  find(appId: ID, token: string, id: string): Message {
    const i = this.#open(appId, token);
    const m = this.world.messages.get(id === "@original" ? (i.original_id ?? "") : id);
    if (
      !m ||
      (m.webhook_author ? m.application_id : m.author_id) !== appId ||
      (m.id !== i.source_id && m.interaction?.id !== i.id)
    ) {
      throw new ApiError(404, 10008, "Unknown Message");
    }
    return m;
  }

  // ---- Bots that get interactions at a web address ----
  #post(
    url: string,
    app: App,
    payload: object,
    wait = this.wait,
    forged = false,
  ): Promise<Response> {
    const text = toJson(payload);
    const at = String(Math.floor(Date.now() / 1000));
    const key = createPrivateKey({
      key: Buffer.from(this.world.appKey(app).key!, "base64"),
      format: "der",
      type: "pkcs8",
    });
    return fetch(url, {
      method: "POST",
      body: text,
      redirect: "error",
      signal: AbortSignal.timeout(wait),
      headers: {
        "content-type": "application/json",
        "user-agent": "Discord-Interactions/1.0 (+https://discord.com)",
        "x-signature-timestamp": at,
        "x-signature-ed25519": forged
          ? "00".repeat(64)
          : sign(null, Buffer.from(at + text), key).toString("hex"),
      },
    });
  }
  /** Asks a web address if it is ready, as Discord does before it saves the address. */
  async checkUrl(app: App, url: unknown): Promise<string | null> {
    if (url === null || url === "") {
      return null;
    }
    const wrong = (why: string) =>
      invalidForm(
        "interactions_endpoint_url",
        "APPLICATION_INTERACTIONS_ENDPOINT_VALIDATION_FAILED",
        `The specified interactions endpoint url could not be verified. ${why}`,
      );
    if (typeof url !== "string" || !/^https?:\/\//.test(url)) {
      throw wrong("It must start with http:// or https://.");
    }
    const ping = {
      id: newId(),
      application_id: app.id,
      type: 1,
      token: "ping",
      version: 1,
      user: wire.user([...this.world.users.values()].find((u) => !u.bot)!),
    };
    const r = await this.#post(url, app, ping).catch((e) => {
      throw wrong((e as Error).message);
    });
    const text = await r.text();
    if (!r.ok || !/"type"\s*:\s*1\b/.test(text)) {
      throw wrong(`It must answer the ping with type 1. It gave status ${r.status}.`);
    }
    // Discord also sends a wrong signature. Who believes it would believe anybody.
    const lie = await this.#post(url, app, ping, this.wait, true).catch((e) => {
      throw wrong((e as Error).message);
    });
    if (lie.ok) {
      throw wrong("It must check the signature, and answer a wrong one with status 401.");
    }
    return url;
  }
}

/** Collects the full objects behind the ids that a person chose. */
class Resolved {
  #all: Record<string, Any> = {};
  constructor(
    private w: World,
    private c: Channel,
    private who: ID,
  ) {}
  /** The app that gets the interaction. */
  app?: ID;
  json() {
    return Object.keys(this.#all).length ? { resolved: this.#all } : {};
  }
  #put(kind: string, id: ID, v: unknown) {
    (this.#all[kind] ??= {})[id] = v;
  }
  #wrong(what: string) {
    return invalidForm(what, "BASE_TYPE_REQUIRED", `Unknown ${what}.`);
  }

  user(id: ID) {
    const u = this.w.users.get(id);
    const g = this.c.guild_id;
    const m = g && this.w.member(g, id);
    if (!u) {
      throw this.#wrong("user");
    }
    this.#put("users", id, wire.user(u));
    if (m) {
      this.#put("members", id, {
        ...wire.memberOnly(m),
        permissions: this.w.permissions(id, g, this.c).toString(),
      });
    }
  }
  role(id: ID) {
    const r = this.w.roles.get(id);
    if (!r || r.guild_id !== this.c.guild_id) {
      throw this.#wrong("role");
    }
    this.#put("roles", id, wire.role(r));
  }
  channel(id: ID) {
    const c = this.w.channels.get(id);
    const perms =
      c && c.guild_id === this.c.guild_id ? this.w.permissions(this.who, c.guild_id, c) : 0n;
    if (!c || !(perms & P.VIEW_CHANNEL)) {
      throw this.#wrong("channel");
    }
    this.#put("channels", id, {
      ...wire.channel(this.w, c),
      permissions: perms.toString(),
      ...(this.app && this.w.member(c.guild_id!, this.app)
        ? { app_permissions: this.w.permissions(this.app, c.guild_id, c).toString() }
        : {}),
    });
    return c;
  }
  message(id: ID) {
    this.w.channel(this.who, this.c.id, P.READ_MESSAGE_HISTORY);
    this.#put("messages", id, wire.message(this.w, this.w.message(this.c.id, id)));
  }
  file(f: unknown, at: string): ID {
    const a = this.w.storeFiles(this.c.id, [upload(f, at)])[0]!;
    this.#put("attachments", a.id, wire.attachment(this.w, this.c.id, a));
    return a.id;
  }

  /** One option of a slash command. */
  option(d: Any, v: any): unknown {
    const bad = (why: string) =>
      invalidForm(`options.${d.name}`, "BASE_TYPE_CONVERT", `Option "${d.name}": ${why}`);
    if (d.type === 5) {
      if (typeof v !== "boolean") {
        throw bad("choose true or false.");
      }
      return v;
    }
    if (d.type === 6) {
      this.user(String(v));
      return String(v);
    }
    if (d.type === 7) {
      const c = this.channel(String(v));
      if (d.channel_types?.length && !d.channel_types.includes(c.type)) {
        throw bad("this type of channel is not allowed.");
      }
      return String(v);
    }
    if (d.type === 8) {
      this.role(String(v));
      return String(v);
    }
    if (d.type === 9) {
      this.w.roles.has(String(v)) ? this.role(String(v)) : this.user(String(v));
      return String(v);
    }
    if (d.type === 3) {
      if (
        typeof v !== "string" ||
        v.length > (d.max_length ?? 6000) ||
        v.length < (d.min_length ?? 0)
      ) {
        throw bad(`the text must have ${d.min_length ?? 0} to ${d.max_length ?? 6000} letters.`);
      }
    } else if (
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      (d.type === 4 && !Number.isSafeInteger(v))
    ) {
      throw bad(d.type === 4 ? "give a whole number." : "give a number.");
    } else if (v < (d.min_value ?? -Infinity) || v > (d.max_value ?? Infinity)) {
      throw bad(`the number must be from ${d.min_value ?? "any"} to ${d.max_value ?? "any"}.`);
    }
    if (d.choices?.length && !d.choices.some((c: Any) => c.value === v)) {
      throw bad("choose one from the list.");
    }
    return v;
  }
  /** The chosen values of a select menu or a list. */
  values(part: Any, input: unknown): string[] {
    const list = [...new Set((Array.isArray(input) ? input : []).map(String))];
    const bad = (why: string) => invalidForm(part.custom_id, "COMPONENT_VALIDATION_FAILED", why);
    if (
      (list.length < part.min_values && !(part.required === false && !list.length)) ||
      list.length > part.max_values
    ) {
      throw bad(`Choose ${part.min_values} to ${part.max_values}.`);
    }
    for (const v of list) {
      if (part.options) {
        if (!part.options.some((o: Any) => o.value === v)) {
          throw bad(`Unknown value "${v}".`);
        }
      } else if (part.type === 5) {
        this.user(v);
      } else if (part.type === 6) {
        this.role(v);
      } else if (part.type === 7) {
        this.w.roles.has(v) ? this.role(v) : this.user(v);
      } else if (part.type === 8) {
        const c = this.channel(v);
        if (part.channel_types?.length && !part.channel_types.includes(c.type)) {
          throw bad("This type of channel is not allowed.");
        }
      }
    }
    return list;
  }
  /** One field of a form. */
  field(f: Any, v: any, files: unknown): Any {
    const bad = (why: string) => invalidForm(f.custom_id, "BASE_TYPE_REQUIRED", why);
    if (f.type === 4) {
      const text = v == null ? "" : String(v);
      if (
        !text
          ? f.required
          : text.length < (f.min_length ?? 0) || text.length > (f.max_length ?? 4000)
      ) {
        throw bad(
          text
            ? `The text must have ${f.min_length ?? 0} to ${f.max_length ?? 4000} letters.`
            : "This field is required.",
        );
      }
      return { value: text };
    }
    if (f.type === 19) {
      const list = Array.isArray(files) ? files : [];
      if (
        list.length
          ? list.length < f.min_values || list.length > f.max_values
          : f.required && f.min_values
      ) {
        throw bad(`Add ${f.min_values} to ${f.max_values} files.`);
      }
      return { values: list.map((x) => this.file(x, f.custom_id)) };
    }
    if (f.type === 21) {
      if ((v == null && f.required) || (v != null && !f.options.some((o: Any) => o.value === v))) {
        throw bad("Choose one.");
      }
      return { value: v ?? null };
    }
    if (f.type === 23) {
      return { value: v === true };
    }
    if (f.type === 28) {
      if (v == null ? f.required : !Number.isInteger(v) || v < 0 || v > 0xffffff) {
        throw bad("Choose a color.");
      }
      return { value: v ?? null };
    }
    return { values: this.values(f, v) };
  }
}
