// Automatic moderation: rules that check each message before it is saved.
import { newId } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, json, type Kit, none, object, type Router } from "../rest.ts";
import { ApiError, type AutomodRule, type Channel, type ID, type Message } from "../types.ts";
import { type Actor, diff, int, invalidForm, SYSTEM, str, type World } from "../world.ts";

type Fields = Record<string, any>;
interface Hit {
  rule: AutomodRule;
  keyword: string | null;
  found: string | null;
}

// ponytail: Discord keeps its word lists secret. These few words are for tests only.
const LISTS: Record<number, string[]> = {
  1: ["damn", "shit", "fuck*", "bastard", "crap"],
  2: ["porn*", "nude", "nudes", "xxx"],
  3: ["fakeslur"],
};
/** How many of each type of rule a server can have. */
const MOST: Record<number, number> = { 1: 6, 3: 1, 4: 1, 5: 1, 6: 1 };

/** Finds a word in a text. A star at an end of the word means "and any letters". */
function findWord(text: string, word: string): string | null {
  const w = word.replace(/^\*|\*$/g, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!w) {
    return null;
  }
  return (
    new RegExp(
      `${word.startsWith("*") ? "" : "(?<![\\p{L}\\p{N}_])"}${w}${word.endsWith("*") ? "" : "(?![\\p{L}\\p{N}_])"}`,
      "iu",
    ).exec(text)?.[0] ?? null
  );
}
// ponytail: Discord uses Rust patterns, which are always fast. Bun stops a slow pattern after about half a second, so it cannot hang the server.
const pattern = (p: string) => new RegExp(p.replace(/^\(\?i\)/, ""), "iu");
function words(
  text: string,
  keywords: string[],
  patterns: string[],
  allow: string[],
): Pick<Hit, "keyword" | "found"> | null {
  // Words that are allowed do not count, also when a rule would find them.
  let left = text;
  for (const a of allow) {
    for (let hit = findWord(left, a); hit; hit = findWord(left, a)) {
      left = left.replace(hit, "\u0000");
    }
  }
  for (const keyword of keywords) {
    const found = findWord(left, keyword);
    if (found) {
      return { keyword, found };
    }
  }
  for (const keyword of patterns) {
    const found = pattern(keyword).exec(left)?.[0];
    if (found) {
      return { keyword, found };
    }
  }
  return null;
}
function check(
  w: World,
  rule: AutomodRule,
  text: string,
  author: ID,
  mentions: number,
): Hit | null {
  const t = rule.trigger_metadata;
  if (rule.trigger_type === 5) {
    return mentions > (t.mention_total_limit ?? 0) ? { rule, keyword: null, found: null } : null;
  }
  // ponytail: Discord uses a trained model for spam. We look for the same text five times in ten seconds.
  if (rule.trigger_type === 3) {
    return text &&
      [...w.messages.values()]
        .slice(-50)
        .filter(
          (m) =>
            m.author_id === author &&
            m.content === text &&
            Date.parse(m.timestamp) > Date.now() - 10_000,
        ).length >= 4
      ? { rule, keyword: null, found: text }
      : null;
  }
  const hit = words(
    text,
    rule.trigger_type === 4
      ? (t.presets ?? []).flatMap((p) => LISTS[p] ?? [])
      : (t.keyword_filter ?? []),
    t.regex_patterns ?? [],
    t.allow_list ?? [],
  );
  return hit && { rule, ...hit };
}
const rulesOf = (w: World, guild: ID) => [...w.rules.values()].filter((r) => r.guild_id === guild);
const isFree = (w: World, r: AutomodRule, user: ID): boolean =>
  !!(w.permissions(user, r.guild_id) & (P.ADMINISTRATOR | P.MANAGE_GUILD)) ||
  w.member(r.guild_id, user)!.roles.some((id) => r.exempt_roles.includes(id));

/** Checks a message before it is saved. It throws when a rule blocks the message, and gives the other work to do after the save. */
export function moderate(
  w: World,
  author: ID,
  c: Channel,
  content: string,
  mentions: number,
): ((m: Message) => void) | null {
  if (!c.guild_id || w.users.get(author)?.bot) {
    return null;
  }
  const guild = c.guild_id;
  const hits = rulesOf(w, guild)
    .filter(
      (r) =>
        r.enabled &&
        r.event_type === 1 &&
        !r.exempt_channels.some((id) => id === c.id || id === c.parent_id) &&
        !isFree(w, r, author),
    )
    .flatMap((r) => check(w, r, content, author, mentions) ?? []);
  if (!hits.length) {
    return null;
  }
  const blocks = hits.flatMap((h) => h.rule.actions.filter((a) => a.type === 1));
  const run = (m?: Message) => {
    for (const h of hits) {
      act(w, h, author, content, c, m);
    }
  };
  if (!blocks.length) {
    return run;
  }
  run();
  throw new ApiError(
    400,
    200000,
    blocks.find((a) => a.metadata.custom_message)?.metadata.custom_message ??
      "Message was blocked by automatic moderation",
  );
}
/** Checks the name of a person who joins or changes the name. */
export function moderateName(w: World, guild: ID, user: ID): void {
  const m = w.member(guild, user);
  const u = w.users.get(user);
  if (!m || !u || u.bot) {
    return;
  }
  const name = m.nick ?? u.global_name ?? u.username;
  const hit = rulesOf(w, guild)
    .filter((r) => r.enabled && r.event_type === 2 && !isFree(w, r, user))
    .flatMap((r) => check(w, r, name, user, 0) ?? [])[0];
  const stop = !!hit?.rule.actions.some((a) => a.type === 4);
  if (!!m.quarantined !== stop) {
    w.members.set(`${guild}:${user}`, { ...m, quarantined: stop });
    w.emitMember(w.member(guild, user)!);
  }
  if (hit) {
    act(w, hit, user, name, null);
  }
}

function act(w: World, h: Hit, user: ID, content: string, c: Channel | null, m?: Message): void {
  const { rule } = h;
  const guild_id = rule.guild_id;
  const info = {
    auto_moderation_rule_name: rule.name,
    auto_moderation_rule_trigger_type: String(rule.trigger_type),
    ...(c ? { channel_id: c.id } : {}),
  };
  for (const action of rule.actions) {
    let alert: Message | undefined;
    if (action.type === 2) {
      const to = w.channels.get(action.metadata.channel_id!);
      if (to) {
        alert = w.post(to, user, {
          type: 24,
          embeds: [
            {
              type: "auto_moderation_message",
              description: content,
              fields: Object.entries({
                rule_name: rule.name,
                ...(c ? { channel_id: c.id } : {}),
                decision_id: crypto.randomUUID(),
                ...(h.keyword ? { keyword: h.keyword, keyword_matched_content: h.found! } : {}),
                ...(m ? { flagged_message_id: m.id } : { decision_outcome: "blocked" }),
              }).map(([name, value]) => ({ name, value, inline: false })),
            },
          ],
        });
      }
    }
    if (action.type === 3) {
      w.editMember(SYSTEM, guild_id, user, {
        communication_disabled_until: new Date(
          Date.now() + (action.metadata.duration_seconds ?? 60) * 1000,
        ).toISOString(),
      });
    }
    w.emit({
      t: "AUTO_MODERATION_ACTION_EXECUTION",
      guild_id,
      ...(c ? { channel_id: c.id } : {}),
      d: {
        guild_id,
        action,
        rule_id: rule.id,
        rule_trigger_type: rule.trigger_type,
        user_id: user,
        ...(c ? { channel_id: c.id } : {}),
        ...(m ? { message_id: m.id } : {}),
        ...(alert ? { alert_system_message_id: alert.id } : {}),
        content,
        matched_keyword: h.keyword,
        matched_content: h.found,
      },
    });
    w.writeAudit(guild_id, user, 142 + action.type, user, { options: info });
  }
}

const wireRule = ({
  id,
  guild_id,
  creator_id,
  name,
  event_type,
  actions,
  trigger_type,
  trigger_metadata,
  enabled,
  exempt_roles,
  exempt_channels,
}: AutomodRule) => ({
  id,
  guild_id,
  creator_id,
  name,
  event_type,
  actions,
  trigger_type,
  trigger_metadata,
  enabled,
  exempt_roles,
  exempt_channels,
});

function fill(w: World, old: AutomodRule, b: Fields): AutomodRule {
  const r = { ...old };
  const strings = (v: unknown, field: string, most: number, long: number): string[] => {
    if (v == null) {
      return [];
    }
    if (!Array.isArray(v) || v.length > most) {
      throw invalidForm(field, "BASE_TYPE_MAX_LENGTH", `Must be ${most} or fewer in length.`);
    }
    return v.map((x, i) => str(x, `${field}.${i}`, 1, long));
  };
  if (b.name !== undefined) {
    r.name = b.name ? str(b.name, "name", 0, 100) : str(b.name, "name", 1, 100);
  }
  if (b.enabled != null) {
    r.enabled = b.enabled === true;
  }
  if (b.event_type != null) {
    r.event_type = int(b.event_type, "event_type", 1, 2);
  }
  if ((r.trigger_type === 6) !== (r.event_type === 2)) {
    throw invalidForm(
      "event_type",
      "BASE_TYPE_CHOICES",
      "This event type does not fit the trigger type.",
    );
  }
  if (b.exempt_roles !== undefined) {
    r.exempt_roles = strings(b.exempt_roles, "exempt_roles", 20, 20).map(
      (id) => w.role(r.guild_id, id).id,
    );
  }
  if (b.exempt_channels !== undefined) {
    r.exempt_channels = strings(b.exempt_channels, "exempt_channels", 50, 20);
  }
  if (b.trigger_metadata != null) {
    const t = object(b.trigger_metadata);
    const at = "trigger_metadata";
    if (r.trigger_type === 1 || r.trigger_type === 6) {
      r.trigger_metadata = {
        keyword_filter: strings(t.keyword_filter, `${at}.keyword_filter`, 1000, 60),
        regex_patterns: strings(t.regex_patterns, `${at}.regex_patterns`, 10, 260),
        allow_list: strings(t.allow_list, `${at}.allow_list`, 100, 60),
      };
      for (const p of r.trigger_metadata.regex_patterns!) {
        try {
          pattern(p);
        } catch {
          throw new ApiError(400, 50035, "Invalid Form Body", {
            trigger_metadata: {
              regex_patterns: {
                [p]: {
                  _errors: [
                    { code: "AUTO_MODERATION_REGEX_SYNTAX", message: `"${p}" has invalid syntax` },
                  ],
                },
              },
            },
          });
        }
      }
    } else if (r.trigger_type === 4) {
      r.trigger_metadata = {
        presets: (t.presets ?? []).map((p: unknown) => int(p, `${at}.presets`, 1, 3)),
        allow_list: strings(t.allow_list, `${at}.allow_list`, 1000, 60),
      };
    } else if (r.trigger_type === 5) {
      r.trigger_metadata = {
        mention_total_limit: int(t.mention_total_limit ?? 0, `${at}.mention_total_limit`, 0, 50),
        mention_raid_protection_enabled: t.mention_raid_protection_enabled === true,
      };
    }
  }
  if (b.actions !== undefined) {
    if (!Array.isArray(b.actions) || !b.actions.length || b.actions.length > 5) {
      throw invalidForm("actions", "BASE_TYPE_BAD_LENGTH", "Must be between 1 and 5 in length.");
    }
    r.actions = b.actions.map((a: Fields, i: number) => {
      const type = int(a?.type, `actions.${i}.type`, 1, 4);
      const m = a.metadata ?? {};
      if (type === 2 && w.channels.get(String(m.channel_id))?.guild_id !== r.guild_id) {
        throw invalidForm(
          `actions.${i}.metadata.channel_id`,
          "CHANNEL_INVALID",
          "This channel is not in the server.",
        );
      }
      if (
        (type === 3 && ![1, 5].includes(r.trigger_type)) ||
        (type === 4 && r.trigger_type !== 6)
      ) {
        throw invalidForm(
          `actions.${i}.type`,
          "BASE_TYPE_CHOICES",
          "This action does not fit the trigger type.",
        );
      }
      return {
        type,
        metadata:
          type === 1
            ? m.custom_message
              ? {
                  custom_message: str(
                    m.custom_message,
                    `actions.${i}.metadata.custom_message`,
                    1,
                    150,
                  ),
                }
              : {}
            : type === 2
              ? { channel_id: String(m.channel_id) }
              : type === 3
                ? {
                    duration_seconds: int(
                      m.duration_seconds ?? 60,
                      `actions.${i}.metadata.duration_seconds`,
                      0,
                      2419200,
                    ),
                  }
                : {},
      };
    });
  }
  return r;
}

export function automod(r: Router, { world: w, me, guildOf }: Kit): void {
  const base = "/guilds/:guild/auto-moderation/rules";
  const mine = (c: C) => guildOf(c, P.MANAGE_GUILD);
  const find = (c: C) => {
    const g = mine(c);
    const x = w.rules.get(c.req.param("rule")!);
    if (x?.guild_id !== g.id) {
      throw new ApiError(404, 0, "404: Not Found");
    }
    return x;
  };
  const told = (t: string, x: AutomodRule, actor: Actor, action: number, changes: any[]) => {
    w.emit({ t: `AUTO_MODERATION_RULE_${t}`, guild_id: x.guild_id, d: wireRule(x) });
    w.writeAudit(x.guild_id, actor, action, x.id, { changes });
  };
  r.get(base, (c) => json(rulesOf(w, mine(c).id).map(wireRule)));
  r.get(`${base}/:rule`, (c) => json(wireRule(find(c))));
  r.post(base, (c) => {
    const g = mine(c);
    const b = object(c.get("body"));
    const type = b.trigger_type;
    if (!MOST[type]) {
      throw new ApiError(400, 50035, "Invalid Form Body", {
        _errors: [
          type == null
            ? {
                code: "TAG_FIELD_MISSING",
                message: 'Field "trigger_type" is required to determine the model type.',
              }
            : {
                code: "UNION_TYPE_CHOICES",
                message: 'Value of field "trigger_type" must be one of (1, 3, 4, 5, 6, 7, 8).',
              },
        ],
      });
    }
    if (rulesOf(w, g.id).filter((x) => x.trigger_type === type).length >= MOST[type]!) {
      throw invalidForm(
        "trigger_type",
        "AUTO_MODERATION_MAX_RULES_OF_TYPE_EXCEEDED",
        `Maximum number of rules of this type reached (${MOST[type]})`,
      );
    }
    const x = fill(
      w,
      {
        id: newId(),
        guild_id: g.id,
        creator_id: me(c) ?? g.owner_id,
        name: "",
        event_type: 1,
        trigger_type: type,
        trigger_metadata: {},
        actions: [],
        enabled: false,
        exempt_roles: [],
        exempt_channels: [],
      },
      { trigger_metadata: {}, ...b, name: b.name ?? "", actions: b.actions ?? [] },
    );
    w.rules.set(x.id, x);
    told(
      "CREATE",
      x,
      me(c),
      140,
      diff({}, x as any, ["name", "event_type", "trigger_type", "enabled"]),
    );
    return json(wireRule(x));
  });
  r.patch(`${base}/:rule`, (c) => {
    const old = find(c);
    const x = fill(w, old, object(c.get("body")));
    w.rules.set(x.id, x);
    told(
      "UPDATE",
      x,
      me(c),
      141,
      diff(old as any, x as any, [
        "name",
        "event_type",
        "enabled",
        "trigger_metadata",
        "actions",
        "exempt_roles",
        "exempt_channels",
      ]),
    );
    return json(wireRule(x));
  });
  r.delete(`${base}/:rule`, (c) => {
    const x = find(c);
    w.rules.delete(x.id);
    told("DELETE", x, me(c), 142, [{ key: "name", old_value: x.name }]);
    return none();
  });
}
