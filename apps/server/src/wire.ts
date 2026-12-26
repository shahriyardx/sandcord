// Turns our records into the JSON shapes of Discord API v10.
import type { World } from "./world.ts";
import type { App, Channel, Command, Guild, ID, Member, Message, Role, User } from "./types.ts";

export const user = (u: User) => ({
  id: u.id, username: u.username, discriminator: "0", global_name: u.global_name, avatar: u.avatar,
  bot: u.bot, system: false, public_flags: 0, flags: 0, banner: null, accent_color: null,
  avatar_decoration_data: null, collectibles: null, clan: null, primary_guild: null,
});

export const selfUser = (u: User) => ({
  ...user(u), mfa_enabled: true, locale: "en-US", verified: true, email: null, premium_type: 0,
});

export const memberOnly = (m: Member) => ({
  nick: m.nick, avatar: null, banner: null, roles: m.roles, joined_at: m.joined_at, premium_since: null,
  deaf: false, mute: false, flags: 0, pending: false, communication_disabled_until: m.timeout_until,
});

export const member = (w: World, m: Member) => ({ ...memberOnly(m), user: user(w.users.get(m.user_id)!) });

export const role = (r: Role) => ({
  id: r.id, name: r.name, color: r.color,
  colors: { primary_color: r.color, secondary_color: null, tertiary_color: null },
  hoist: r.hoist, icon: null, unicode_emoji: null, position: r.position, permissions: r.permissions,
  managed: r.bot_id !== null, mentionable: r.mentionable, flags: 0,
  ...(r.bot_id ? { tags: { bot_id: r.bot_id } } : {}),
});

export const channel = (c: Channel) => ({
  id: c.id, type: c.type, guild_id: c.guild_id, name: c.name, topic: c.topic, position: c.position,
  parent_id: c.parent_id, permission_overwrites: c.overwrites, nsfw: false,
  last_message_id: c.last_message_id, rate_limit_per_user: 0, flags: 0,
});

export const guild = (w: World, g: Guild) => ({
  id: g.id, name: g.name, icon: null, splash: null, discovery_splash: null, owner_id: g.owner_id,
  afk_channel_id: null, afk_timeout: 300, verification_level: 0, default_message_notifications: 0,
  explicit_content_filter: 0, roles: w.rolesOf(g.id).map(role), emojis: [], stickers: [], features: [],
  mfa_level: 0, application_id: null, system_channel_id: g.system_channel_id, system_channel_flags: 1,
  rules_channel_id: null, max_members: 500000, max_presences: null, vanity_url_code: null, description: null,
  banner: null, premium_tier: 0, premium_subscription_count: 0, preferred_locale: "en-US",
  public_updates_channel_id: null, safety_alerts_channel_id: null, nsfw_level: 0,
  premium_progress_bar_enabled: false, incidents_data: null,
});

/** The large GUILD_CREATE object. Without the members intent a bot sees only itself. */
export const guildCreate = (w: World, g: Guild, appId: ID, allMembers: boolean) => {
  const members = w.membersOf(g.id);
  return {
    ...guild(w, g), joined_at: w.member(g.id, appId)!.joined_at, large: members.length > 250, unavailable: false,
    member_count: members.length,
    members: members.filter((m) => allMembers || m.user_id === appId).map((m) => member(w, m)),
    channels: w.channelsOf(g.id).map(channel), threads: [], presences: [], voice_states: [],
    stage_instances: [], guild_scheduled_events: [], soundboard_sounds: [],
  };
};

export const emoji = (e: string) => ({ id: null, name: e });

export const message = (w: World, m: Message, viewer?: ID, withReply = true): any => {
  const reply = m.reply_to ? w.messages.get(m.reply_to) : undefined;
  return {
    id: m.id, channel_id: m.channel_id, author: user(w.users.get(m.author_id)!), content: m.content,
    timestamp: m.timestamp, edited_timestamp: m.edited_timestamp, tts: false,
    mention_everyone: m.mention_everyone, mentions: m.mention_ids.map((id) => user(w.users.get(id)!)),
    mention_roles: m.mention_role_ids, attachments: [], embeds: m.embeds, components: m.components,
    pinned: false, type: m.reply_to ? 19 : 0, flags: m.flags,
    reactions: m.reactions.map((r) => ({
      emoji: emoji(r.emoji), count: r.user_ids.length, count_details: { burst: 0, normal: r.user_ids.length },
      burst_colors: [], me: viewer ? r.user_ids.includes(viewer) : false, me_burst: false, burst_count: 0,
    })),
    ...(m.reply_to ? {
      message_reference: { type: 0, channel_id: m.channel_id, message_id: m.reply_to },
      ...(withReply ? { referenced_message: reply ? message(w, reply, viewer, false) : null } : {}),
    } : {}),
  };
};

/** Hides text from a bot that does not have the message content intent, by Discord's rules. */
export const redact = (msg: any, appId: ID, hasContentIntent: boolean): any => {
  if (hasContentIntent || msg.author.id === appId || msg.mentions.some((u: any) => u.id === appId)) return msg;
  const out = { ...msg, content: "", embeds: [], components: [], attachments: [] };
  if (out.referenced_message) out.referenced_message = redact(out.referenced_message, appId, false);
  return out;
};

export const application = (w: World, a: App) => {
  const u = w.users.get(a.id)!;
  const owner = [...w.users.values()].find((x) => !x.bot)!;
  return {
    id: a.id, name: u.username, icon: null, description: "", summary: "", bot_public: true,
    bot_require_code_grant: false, verify_key: "0".repeat(64), flags: 0, owner: user(owner), team: null,
    bot: user(u), terms_of_service_url: null, privacy_policy_url: null, integration_types_config: { "0": {} },
  };
};

export const command = (a: App, c: Command) => ({
  description: "", type: 1, options: [], default_member_permissions: null, nsfw: false, dm_permission: true,
  integration_types: [0], contexts: null, ...c.body,
  id: c.id, application_id: a.id, version: c.id, ...(c.guild_id ? { guild_id: c.guild_id } : {}),
});
