// Lists what is different between real Discord and sandcord.
import type { Answer } from "./run.ts";

/** Numbers and lists that depend on the server, not on the rules. */
const FREE =
  /\.(position|flags|public_flags|max_\w+|premium_\w+|approximate_\w+|member_count|features|bitrate|remaining|total|shards|accent_color|permissions\w*|app_permissions|system_channel_flags|verification_level|explicit_content_filter|default_message_notifications|mfa_level|nsfw_level|afk_timeout|version|size|proxy_\w+|roles|color)$/;
/** Fields that only one side has, and that do no harm: Discord does not describe them, or sandcord sends an empty one. */
const EXTRA = new RegExp(
  `\\.(${[
    // Discord sends these, but its documentation does not have them.
    "display_name_styles",
    "banner_color",
    "bio",
    "content_scan_version",
    "burst_me",
    "muted",
    "mute_config",
    "sku_ids",
    "profile",
    "icon_emoji",
    "theme_color",
    "template",
    "unusual_dm_activity_until",
    "member_gaming_leaderboard_data",
    "application_id",
    "collectibles",
    "verification_role_id",
    "hub_type",
    "premium_progress_bar_enabled_user_updated_at",
    "latest_onboarding_question_id",
    "owner_configured_content_level",
    "inventory_settings",
    "official_message_color",
    "theme",
    "linked_game_organization",
    "embed_enabled",
    "embed_channel_id",
    "below_requirements",
    "responses",
    "onboarding_prompts_seen",
    "onboarding_responses_seen",
    "premium_tier",
    "id",
    "applied_tags",
    "bitrate",
    "user_limit",
    "rtc_region",
    // Empty in sandcord, and not there in Discord. Libraries read both in the same way.
    "system",
    "bot",
    "reactions",
    "last_pin_timestamp",
    "topic",
    "status",
    "banner",
    "accent_color",
    "avatar_decoration_data",
    "flags",
    "creator",
    "user",
    "member",
    "thread",
  ].join("|")})$`,
);
/** Where the Python of Discord found a mistake in a regex. */
const PYTHON = /\.(regex_error_code|erroring_\w+)$|regex_patterns\..+\.description$/;
/** Steps where sandcord is different on purpose. */
const OWN = [
  "GET /applications/@me", // Many fields about the shop and the review of an app.
  "GET /nothing-here",
  "POST /gateway {}", // sandcord says that it does not support the address, so nobody thinks of a mistake in the bot.
  "GET /guilds/{guild}/channels", // The first channel is another one.
  "GET /voice/regions",
];
const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "list" : typeof v);
function walk(real: any, mine: any, path: string, error: boolean, out: string[]): void {
  const a = kind(real);
  const b = kind(mine);
  if (a !== b) {
    if (error || (a !== "null" && b !== "null")) {
      out.push(
        `${path || "."}: ${JSON.stringify(real)?.slice(0, 160)} but sandcord ${JSON.stringify(mine)?.slice(0, 160)}`,
      );
    }
    return;
  }
  if (a === "list") {
    if (error && real.length !== mine.length) {
      out.push(`${path}: ${real.length} and not ${mine.length} in the list`);
    }
    for (let i = 0; i < Math.min(real.length, mine.length, error ? 99 : 1); i++) {
      walk(real[i], mine[i], `${path}[]`, error, out);
    }
    return;
  }
  if (a === "object") {
    for (const k of Object.keys(real)) {
      if (k in mine) {
        walk(real[k], mine[k], `${path}.${k}`, error, out);
      } else if (!PYTHON.test(`${path}.${k}`) && (error || !EXTRA.test(`${path}.${k}`))) {
        out.push(`${path}.${k}: missing, Discord has ${JSON.stringify(real[k])?.slice(0, 120)}`);
      }
    }
    for (const k of Object.keys(mine)) {
      if (!(k in real) && (error || !EXTRA.test(`${path}.${k}`))) {
        out.push(`${path}.${k}: extra, sandcord has ${JSON.stringify(mine[k])?.slice(0, 120)}`);
      }
    }
    return;
  }
  if (
    real !== mine &&
    (error || !FREE.test(path)) &&
    !(String(real).startsWith("<") || String(mine).startsWith("<"))
  ) {
    out.push(`${path || "."}: ${JSON.stringify(real)} but sandcord ${JSON.stringify(mine)}`);
  }
}
export function compare(real: Answer[], mine: Answer[]): { step: string; differences: string[] }[] {
  const by = new Map<string, Answer[]>();
  for (const m of mine) {
    by.set(m.step, [...(by.get(m.step) ?? []), m]);
  }
  return real.flatMap((r) => {
    const m = by.get(r.step)?.shift();
    const out: string[] = [];
    if (r.body === "not sent" || OWN.includes(r.step)) {
      return [];
    }
    if (!m) {
      out.push("sandcord did not get this step");
    } else if (r.status !== m.status) {
      out.push(
        `status ${r.status} ${r.status >= 400 ? JSON.stringify(r.body).slice(0, 260) : ""} but sandcord ${m.status} ${m.status >= 400 ? JSON.stringify(m.body).slice(0, 260) : ""}`,
      );
    } else {
      walk(r.body, m.body, "", r.status >= 400, out);
    }
    return out.length ? [{ step: r.step, differences: out }] : [];
  });
}
