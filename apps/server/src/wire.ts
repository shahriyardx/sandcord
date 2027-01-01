// Turns our records into the JSON shapes of Discord API v10.
import { eventsOf, scheduledEvent } from "./features/scheduled.ts";
import { guildSound, soundsOf } from "./features/sounds.ts";
import { stage } from "./features/stage.ts";
import { P } from "./permissions.ts";
import type {
  App,
  Attachment,
  AuditEntry,
  Channel,
  Command,
  Emoji,
  Guild,
  GuildSettings,
  ID,
  InteractionInfo,
  Member,
  Message,
  Overwrite,
  Poll,
  Role,
  Sticker,
  ThreadMember,
  User,
  VoiceState,
} from "./types.ts";
import { isManaged } from "./types.ts";
import type { World } from "./world.ts";

export const user = (u: User) => ({
  id: u.id,
  username: u.username,
  discriminator: "0",
  global_name: u.global_name,
  avatar: u.avatar,
  bot: u.bot,
  system: false,
  public_flags: 0,
  flags: 0,
  banner: u.banner ?? null,
  accent_color: u.accent_color ?? null,
  avatar_decoration_data: null,
  collectibles: null,
  clan: u.tag ?? null,
  primary_guild: u.tag ?? null,
});

export const selfUser = (u: User) => ({
  ...user(u),
  mfa_enabled: true,
  locale: "en-US",
  verified: true,
  email: null,
  premium_type: 0,
});

export const memberOnly = (m: Member) => ({
  nick: m.nick,
  avatar: m.avatar ?? null,
  banner: m.banner ?? null,
  roles: m.roles,
  joined_at: m.joined_at,
  premium_since: m.premium_since ?? null,
  flags: (m.onboarded ? 2 | 8 : 0) | (m.quarantined ? 128 : 0),
  pending: !!m.pending,
  communication_disabled_until: m.timeout_until,
});

export const member = (w: World, m: Member) => {
  const v = w.voice.get(`${m.guild_id}:${m.user_id}`);
  return {
    ...memberOnly(m),
    deaf: v?.deaf ?? m.deaf ?? false,
    mute: v?.mute ?? m.mute ?? false,
    user: user(w.users.get(m.user_id)!),
  };
};

export const role = (r: Role) => ({
  id: r.id,
  name: r.name,
  description: null,
  color: r.color,
  colors: {
    primary_color: r.color,
    secondary_color: r.secondary_color ?? null,
    tertiary_color: r.tertiary_color ?? null,
  },
  hoist: r.hoist,
  icon: r.icon ?? null,
  unicode_emoji: r.unicode_emoji ?? null,
  position: r.position,
  permissions: r.permissions,
  managed: isManaged(r),
  mentionable: r.mentionable,
  flags: 0,
  ...(r.bot_id
    ? { tags: { bot_id: r.bot_id } }
    : r.booster
      ? { tags: { premium_subscriber: null } }
      : r.links
        ? { tags: { guild_connections: null } }
        : {}),
});

const overwrite = (o: Overwrite) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny });

export const channel = (w: World, c: Channel, viewer?: ID | null): any => {
  if (c.type === 1) {
    return {
      id: c.id,
      type: 1,
      last_message_id: c.last_message_id,
      last_pin_timestamp: c.last_pin_timestamp ?? null,
      flags: 0,
      recipients: c
        .recipient_ids!.filter((id) => id !== viewer)
        .map((id) => user(w.users.get(id)!)),
    };
  }
  if (c.type === 3) {
    return {
      id: c.id,
      type: 3,
      last_message_id: c.last_message_id,
      last_pin_timestamp: c.last_pin_timestamp ?? null,
      flags: 0,
      name: c.name || null,
      icon: c.group!.icon,
      owner_id: c.group!.owner_id,
      managed: true,
      application_id: c.group!.owner_id,
      recipients: c
        .recipient_ids!.filter(
          (id) => id !== viewer && !(viewer === undefined && w.users.get(id)?.bot),
        )
        .map((id) => user(w.users.get(id)!)),
      nicks: Object.entries(c.group!.nicks)
        .filter(([id]) => c.recipient_ids!.includes(id))
        .map(([id, nick]) => ({ id, nick })),
    };
  }
  if (c.thread) {
    return thread(w, c, viewer);
  }
  const base = {
    id: c.id,
    type: c.type,
    guild_id: c.guild_id,
    name: c.name,
    position: c.position,
    parent_id: c.parent_id,
    permission_overwrites: c.overwrites.map(overwrite),
    flags: c.flags ?? 0,
  };
  if (c.type === 4) {
    return base;
  }
  const text = {
    ...base,
    topic: c.topic,
    nsfw: c.nsfw ?? false,
    last_message_id: c.last_message_id,
    last_pin_timestamp: c.last_pin_timestamp ?? null,
    rate_limit_per_user: c.rate_limit_per_user ?? 0,
    ...(c.default_auto_archive_duration
      ? { default_auto_archive_duration: c.default_auto_archive_duration }
      : {}),
    ...(c.default_thread_rate_limit_per_user
      ? { default_thread_rate_limit_per_user: c.default_thread_rate_limit_per_user }
      : {}),
  };
  if (c.type === 15 || c.type === 16) {
    return {
      ...text,
      available_tags: c.available_tags ?? [],
      default_reaction_emoji: c.default_reaction_emoji ?? null,
      default_sort_order: c.default_sort_order ?? null,
      default_forum_layout: c.default_forum_layout ?? 0,
      default_tag_setting: c.default_tag_setting ?? null,
    };
  }
  return c.type === 2 || c.type === 13
    ? {
        ...text,
        bitrate: c.bitrate ?? 64000,
        user_limit: c.user_limit ?? 0,
        rtc_region: c.rtc_region ?? null,
        ...(c.video_quality_mode ? { video_quality_mode: c.video_quality_mode } : {}),
        status: c.status ?? null,
      }
    : text;
};

/** A bot can see a category if it can see a channel in it, and it can see the voice channel that it is in. */
export const canSee = (w: World, c: Channel, appId: ID): boolean =>
  !!(w.permissions(appId, c.guild_id, c) & P.VIEW_CHANNEL) ||
  w.voice.get(`${c.guild_id}:${appId}`)?.channel_id === c.id ||
  (c.type === 4 &&
    w.channelsOf(c.guild_id!).some((x) => x.parent_id === c.id && canSee(w, x, appId)));
/** The gateway tells a bot that a hidden channel exists, but not what it is. */
export const channelFor = (w: World, c: Channel, appId: ID) =>
  canSee(w, c, appId)
    ? channel(w, c)
    : channel(w, {
        id: c.id,
        guild_id: c.guild_id,
        type: c.type,
        position: c.position,
        parent_id: c.parent_id,
        name: "___hidden___",
        topic: null,
        last_message_id: null,
        flags: 1 << 17,
        overwrites: [{ id: c.guild_id!, type: 0, allow: "0", deny: P.VIEW_CHANNEL.toString() }],
      });

export const threadMember = (w: World, m: ThreadMember, full = false) => ({
  id: m.thread_id,
  user_id: m.user_id,
  join_timestamp: m.join_timestamp,
  flags: m.flags,
  ...(full
    ? { member: member(w, w.member(w.channels.get(m.thread_id)!.guild_id!, m.user_id)!) }
    : {}),
});
const thread = (w: World, c: Channel, viewer?: ID | null) => {
  const t = c.thread!;
  const me = viewer && w.threadMembers.get(`${c.id}:${viewer}`);
  const parent = w.channels.get(c.parent_id!);
  return {
    id: c.id,
    type: c.type,
    guild_id: c.guild_id,
    parent_id: c.parent_id,
    owner_id: t.owner_id,
    name: c.name,
    last_message_id: c.last_message_id,
    last_pin_timestamp: c.last_pin_timestamp ?? null,
    rate_limit_per_user: c.rate_limit_per_user ?? 0,
    flags: c.flags ?? 0,
    message_count: t.message_count,
    total_message_sent: t.total_message_sent,
    member_count: Math.min(50, threadMembers(w, c.id).length),
    thread_metadata: {
      archived: t.archived,
      archive_timestamp: t.archive_timestamp,
      auto_archive_duration: t.auto_archive_duration,
      locked: t.locked,
      create_timestamp: t.create_timestamp,
      ...(c.type === 12 ? { invitable: t.invitable } : {}),
    },
    ...(parent?.available_tags ? { applied_tags: t.applied_tags } : {}),
    ...(me ? { member: threadMember(w, me) } : {}),
  };
};
export const threadMembers = (w: World, id: ID) =>
  [...w.threadMembers.values()].filter((m) => m.thread_id === id);
export const threadList = (w: World, list: Channel[], viewer: ID | null) => ({
  threads: list.map((t) => channel(w, t, viewer)),
  members: list.flatMap((t) => {
    const m = viewer && w.threadMembers.get(`${t.id}:${viewer}`);
    return m ? [threadMember(w, m)] : [];
  }),
});

export const guildEmoji = (w: World, e: Emoji, withUser = false) => ({
  id: e.id,
  name: e.name,
  roles: e.roles,
  require_colons: true,
  managed: false,
  animated: e.animated,
  available: true,
  ...(withUser && w.users.has(e.user_id) ? { user: user(w.users.get(e.user_id)!) } : {}),
});
export const guildSticker = (w: World, s: Sticker, withUser = false) => ({
  id: s.id,
  name: s.name,
  tags: s.tags,
  type: 2,
  format_type: s.format_type,
  description: s.description,
  available: true,
  guild_id: s.guild_id,
  ...(withUser && w.users.has(s.user_id) ? { user: user(w.users.get(s.user_id)!) } : {}),
});
/** The one sticker pack that everybody has. The pictures are our own. */
export const PACK = {
  id: "100000000000000000",
  sku_id: "100000000000000000",
  name: "sandcord basics",
  description: "Simple stickers for tests",
  stickers: ["Hello", "Yes", "No", "Party", "Oops", "Love"].map((name, i) => ({
    id: String(100000000000000001n + BigInt(i)),
    name,
    tags: name.toLowerCase(),
    type: 1,
    format_type: 1,
    description: name,
    pack_id: "100000000000000000",
    sort_value: i,
  })),
};
export const packSticker = (id: ID) => PACK.stickers.find((s) => s.id === id);

export const DEFAULT_SETTINGS: GuildSettings = {
  description: null,
  verification_level: 0,
  default_message_notifications: 0,
  explicit_content_filter: 0,
  afk_channel_id: null,
  afk_timeout: 300,
  rules_channel_id: null,
  public_updates_channel_id: null,
  preferred_locale: "en-US",
  system_channel_flags: 0,
  premium_progress_bar_enabled: false,
  mfa_level: 0,
  nsfw_level: 0,
  safety_alerts_channel_id: null,
};

export const boostTier = (n: number) => (n >= 14 ? 3 : n >= 7 ? 2 : n >= 2 ? 1 : 0);

/** What the server can do. Bots look at this list before they use some calls. */
export const features = (w: World, g: Guild): string[] => {
  const c = g.community ?? {};
  const boosts = w.boosts(g.id);
  const tier = boostTier(boosts);
  const perks = [
    ...(tier >= 1 ? ["ANIMATED_ICON", "INVITE_SPLASH"] : []),
    ...(boosts >= 3 ? ["ENHANCED_ROLE_COLORS"] : []),
    ...(c.tag ? ["GUILD_TAGS"] : []),
    ...(tier >= 2 ? ["BANNER", "ROLE_ICONS"] : []),
    ...(tier >= 3 ? ["ANIMATED_BANNER", "VANITY_URL"] : []),
  ];
  return [
    ...new Set([
      ...(c.features ?? []),
      ...perks,
      ...(c.features?.includes("COMMUNITY") ? ["NEWS"] : []),
      ...(g.vanity ? ["VANITY_URL"] : []),
      ...(c.rules?.enabled ? ["MEMBER_VERIFICATION_GATE_ENABLED"] : []),
      ...(c.welcome_screen?.enabled ? ["WELCOME_SCREEN_ENABLED"] : []),
      ...([...w.rules.values()].some((r) => r.guild_id === g.id) ? ["AUTO_MODERATION"] : []),
    ]),
  ];
};

export const guild = (w: World, g: Guild) => ({
  id: g.id,
  name: g.name,
  icon: g.icon ?? null,
  home_header: null,
  splash: g.splash ?? null,
  discovery_splash: g.discovery_splash ?? null,
  owner_id: g.owner_id,
  roles: w.rolesOf(g.id).map(role),
  emojis: [...w.emojis.values()].filter((e) => e.guild_id === g.id).map((e) => guildEmoji(w, e)),
  stickers: [...w.stickers.values()]
    .filter((s) => s.guild_id === g.id)
    .map((s) => guildSticker(w, s)),
  features: features(w, g),
  application_id: null,
  system_channel_id: g.system_channel_id,
  max_members: 500000,
  max_presences: null,
  max_video_channel_users: 25,
  max_stage_video_channel_users: 50,
  vanity_url_code: g.vanity?.code ?? null,
  banner: g.banner ?? null,
  premium_tier: boostTier(w.boosts(g.id)),
  premium_subscription_count: w.boosts(g.id),
  nsfw: g.settings?.nsfw_level === 3,
  widget_enabled: g.community?.widget?.enabled ?? false,
  widget_channel_id: g.community?.widget?.channel_id ?? null,
  region: "deprecated",
  incidents_data: g.community?.incidents
    ? { ...g.community.incidents, dm_spam_detected_at: null, raid_detected_at: null }
    : null,
  ...DEFAULT_SETTINGS,
  ...g.settings,
});

export const presence = (w: World, guildId: ID, userId: ID) => {
  const p = w.presence(userId);
  return {
    user: { id: userId },
    guild_id: guildId,
    status: p.status,
    activities: p.activities,
    client_status:
      p.status === "offline"
        ? {}
        : { [p.device ?? (w.users.get(userId)!.bot ? "web" : "desktop")]: p.status },
  };
};

/** The large GUILD_CREATE object. Without the members intent a bot sees only itself. */
export const guildCreate = (
  w: World,
  g: Guild,
  appId: ID,
  allMembers: boolean,
  presences: boolean,
  threshold = 50,
  joined = false,
) => {
  const members = w.membersOf(g.id);
  const large = members.length > threshold;
  // Without both intents a bot gets itself and the people in voice. In a large server the offline people stay out. It can ask for the others.
  const first = members.filter(
    (m) =>
      m.user_id === appId ||
      w.voice.has(`${g.id}:${m.user_id}`) ||
      (allMembers && presences && (!large || w.presence(m.user_id).status !== "offline")),
  );
  return {
    ...guild(w, g),
    joined_at: w.member(g.id, appId)!.joined_at,
    large,
    ...(joined ? {} : { unavailable: false }), // Without this field, libraries know that the bot is new in the server.
    member_count: members.length,
    members: first.map((m) => member(w, m)),
    channels: w.channelsOf(g.id).map((c) => channelFor(w, c, appId)),
    threads: w
      .threadsOf(g.id)
      .filter((t) => !t.thread!.archived && w.permissions(appId, g.id, t) & P.VIEW_CHANNEL)
      .map((t) => channel(w, t, appId)),
    presences: presences
      ? members
          .filter((m) => w.presence(m.user_id).status !== "offline")
          .map((m) => presence(w, g.id, m.user_id))
      : [],
    voice_states: [...w.voice.values()]
      .filter((v) => v.guild_id === g.id)
      .map((v) => {
        const { guild_id: _, member: __, ...rest } = voiceState(w, v, v.channel_id);
        return rest;
      }),
    stage_instances: [...w.stages.values()].filter((s) => s.guild_id === g.id).map(stage),
    guild_scheduled_events: eventsOf(w, g.id)
      .filter(
        (e) =>
          !e.channel_id ||
          w.permissions(appId, g.id, w.channels.get(e.channel_id)) & P.VIEW_CHANNEL,
      )
      .map((e) => scheduledEvent(w, e, true)),
    soundboard_sounds: soundsOf(w, g.id).map((x) => guildSound(w, x)),
  };
};

export const voiceState = (w: World, v: VoiceState, channelId: ID | null) => {
  const m = w.member(v.guild_id, v.user_id);
  return {
    guild_id: v.guild_id as ID | undefined,
    channel_id: channelId,
    user_id: v.user_id,
    session_id: v.session_id,
    deaf: v.deaf,
    mute: v.mute,
    self_deaf: v.self_deaf,
    self_mute: v.self_mute,
    self_stream: v.self_stream,
    self_video: v.self_video,
    suppress: v.suppress,
    request_to_speak_timestamp: v.request_to_speak,
    ...(m ? { member: member(w, m) as any } : {}),
  };
};

export const emoji = (w: World, e: string) => {
  const own = /^(\w+):(\d+)$/.exec(e);
  return own
    ? {
        id: own[2]!,
        name: w.emojis.get(own[2]!)?.name ?? own[1]!,
        animated: w.emojis.get(own[2]!)?.animated ?? false,
      }
    : { id: null, name: e };
};

const poll = (p: Poll, viewer?: ID | null) => ({
  question: p.question,
  answers: p.answers,
  expiry: p.expiry,
  allow_multiselect: p.allow_multiselect,
  layout_type: p.layout_type,
  results: {
    is_finalized: p.finalized,
    answer_counts: Object.entries(p.votes)
      .filter(([, ids]) => ids.length)
      .map(([id, ids]) => ({
        id: Number(id),
        count: ids.length,
        me_voted: !!viewer && ids.includes(viewer),
      })),
  },
});

export const attachment = (w: World, channelId: ID, a: Attachment) => {
  const path = `attachments/${channelId}/${a.id}`;
  const url = `${w.baseUrl}/cdn/${path}/${encodeURIComponent(a.filename)}${w.sign(path)}`;
  return {
    ...a,
    flags: a.flags ?? (a.filename.startsWith("SPOILER_") ? 8 : 0),
    url,
    proxy_url: url,
  };
};

const metadata = (w: World, i: InteractionInfo, guildId: ID | null): any => ({
  id: i.id,
  type: i.type,
  user: user(w.users.get(i.user_id)!),
  authorizing_integration_owners: i.owners ?? { 0: guildId ?? "0" },
  ...(i.original ? { original_response_message_id: i.original } : {}),
  ...(i.name ? { name: i.name, command_type: i.command_type } : {}),
  ...(i.target_user ? { target_user: user(w.users.get(i.target_user)!) } : {}),
  ...(i.target_message ? { target_message_id: i.target_message } : {}),
  ...(i.type === 3 ? { interacted_message_id: i.source } : {}),
  ...(i.parent ? { triggering_interaction_metadata: metadata(w, i.parent, guildId) } : {}),
});
const interaction = (w: World, m: Message) => ({
  interaction_metadata: metadata(w, m.interaction!, w.channels.get(m.channel_id)?.guild_id ?? null),
  // The old form of the same news. Discord sends it for commands only.
  ...(m.interaction!.type === 2
    ? {
        interaction: {
          id: m.interaction!.id,
          type: 2,
          name: m.interaction!.name,
          user: user(w.users.get(m.interaction!.user_id)!),
        },
      }
    : {}),
});

/** A webhook writes with a name and a picture of its own. */
const author = (w: World, m: Message) =>
  m.webhook_author
    ? {
        ...user({ id: m.webhook_id!, global_name: null, bot: true, ...m.webhook_author }),
        bot: true,
      }
    : user(w.users.get(m.author_id)!);

export const message = (w: World, m: Message, viewer?: ID | null, withReply = true): any => {
  const own = w.channels.get(m.id);
  const reply = m.reply_to ? w.messages.get(m.reply_to) : undefined;
  const attachments = (m.attachments ?? []).map((a) => attachment(w, m.channel_id, a));
  // "attachment://name" in an embed or a component means a file of the same message.
  const links = (list: unknown[]) =>
    list.map((e) =>
      JSON.parse(JSON.stringify(e), (_k, v) => {
        if (typeof v !== "string" || !v.startsWith("attachment://")) {
          return v;
        }
        return attachments.find((a) => a.filename === v.slice(13))?.url ?? v;
      }),
    );
  const embeds = links(m.embeds);
  const media = ({ url }: { url: string }) => {
    const a = attachments.find((x) => x.url === url);
    return {
      id: a?.id ?? "0",
      url,
      proxy_url: url,
      width: a?.width ?? null,
      height: a?.height ?? null,
      content_type: a?.content_type ?? null,
      flags: 0,
      ...(a ? { attachment_id: a.id } : {}),
    };
  };
  const fill = (c: any): any => {
    const file = c.file && attachments.find((x) => x.url === c.file.url);
    return {
      ...c,
      ...(c.media ? { media: media(c.media) } : {}),
      ...(c.file
        ? { file: media(c.file), name: file?.filename ?? null, size: file?.size ?? null }
        : {}),
      ...(c.components ? { components: c.components.map(fill) } : {}),
      ...(c.accessory ? { accessory: fill(c.accessory) } : {}),
      ...(c.items ? { items: c.items.map(fill) } : {}),
    };
  };
  const components = links(m.components).map(fill);
  return {
    id: m.id,
    channel_id: m.channel_id,
    author: author(w, m),
    content: m.content,
    timestamp: m.timestamp,
    edited_timestamp: m.edited_timestamp,
    tts: m.tts ?? false,
    mention_everyone: m.mention_everyone,
    mentions: m.mention_ids.map((id) => user(w.users.get(id)!)),
    mention_roles: m.mention_role_ids,
    attachments,
    embeds,
    components,
    ...(m.actor_id && w.users.has(m.actor_id) ? { actor: user(w.users.get(m.actor_id)!) } : {}),
    pinned: !!m.pinned_at,
    type: m.type,
    flags: m.flags | (own?.thread ? 32 : 0),
    ...(own?.thread ? { thread: channel(w, own, viewer) } : {}),
    ...(m.position !== undefined ? { position: m.position } : {}),
    ...(m.poll ? { poll: poll(m.poll, viewer) } : {}),
    ...(m.sticker_ids
      ? {
          sticker_items: m.sticker_ids.flatMap((id) => {
            const s = w.stickers.get(id) ?? packSticker(id);
            return s ? [{ id, name: s.name, format_type: s.format_type }] : [];
          }),
        }
      : {}),
    ...(m.snapshot ? { message_snapshots: [{ message: m.snapshot }] } : {}),
    ...(m.webhook_id ? { webhook_id: m.webhook_id } : {}),
    ...(m.application_id ? { application_id: m.application_id } : {}),
    ...(m.interaction ? interaction(w, m) : {}),
    reactions: m.reactions.map((r) => ({
      emoji: emoji(w, r.emoji),
      count: r.user_ids.length,
      count_details: { burst: 0, normal: r.user_ids.length },
      burst_colors: [],
      me: viewer ? r.user_ids.includes(viewer) : false,
      me_burst: false,
      burst_count: 0,
    })),
    ...(m.reference
      ? {
          message_reference: m.reference,
          ...(withReply && m.type === 21
            ? {
                referenced_message: w.messages.has(m.reference.message_id!)
                  ? message(w, w.messages.get(m.reference.message_id!)!, viewer, false)
                  : null,
              }
            : {}),
        }
      : {}),
    ...(m.reply_to
      ? {
          message_reference: {
            type: 0,
            channel_id: m.channel_id,
            message_id: m.reply_to,
            ...(w.channels.get(m.channel_id)?.guild_id
              ? { guild_id: w.channels.get(m.channel_id)!.guild_id }
              : {}),
          },
          ...(withReply && m.type === 19
            ? { referenced_message: reply ? message(w, reply, viewer, false) : null }
            : {}),
        }
      : {}),
  };
};

/** Hides text from a bot that does not have the message content intent, by Discord's rules. */
export const redact = (msg: any, appId: ID, hasContentIntent: boolean, isDm = false): any => {
  if (
    hasContentIntent ||
    isDm ||
    msg.author.id === appId ||
    msg.mentions.some((u: any) => u.id === appId)
  ) {
    return msg;
  }
  const out = { ...msg, content: "", embeds: [], components: [], attachments: [] };
  delete out.poll;
  if (out.message_snapshots) {
    out.message_snapshots = out.message_snapshots.map(({ message: m }: any) => ({
      message: { ...m, content: "", embeds: [], components: [], attachments: [] },
    }));
  }
  if (out.referenced_message) {
    out.referenced_message = redact(out.referenced_message, appId, false);
  }
  return out;
};

export const auditEntry = ({ guild_id: _, ...e }: AuditEntry) => e;

/** Each privileged intent and its flag. "Limited" is the flag for apps in fewer than 100 servers. */
const INTENT_FLAGS = [
  [1 << 8, 1 << 13],
  [1 << 1, 1 << 15],
  [1 << 15, 1 << 19],
] as const;
export const intentsOf = (flags: number) =>
  INTENT_FLAGS.reduce(
    (sum, [intent, flag]) => sum | (flags & (flag | (flag >> 1)) ? intent : 0),
    0,
  );

export const application = (w: World, a: App) => {
  const flags = INTENT_FLAGS.reduce(
    (sum, [intent, flag]) => sum | (a.privileged_intents & intent ? flag : 0),
    0,
  );
  const u = w.users.get(a.id)!;
  const owner = w.ownerOf(a);
  return {
    id: a.id,
    name: u.username,
    icon: u.avatar,
    description: a.description ?? "",
    summary: "",
    type: null,
    bot_public: true,
    bot_require_code_grant: false,
    verify_key: w.appKey(a).public_key,
    flags,
    flags_new: String(flags),
    eligible_oauth2_scopes: ["bot", "applications.commands"],
    owner: user(owner),
    team: null,
    bot: user(u),
    max_participants: null,
    redirect_uris: a.redirect_uris ?? [],
    interactions_endpoint_url: a.interactions_endpoint_url ?? null,
    event_webhooks_url: a.event_webhooks_url ?? null,
    event_webhooks_status: a.event_webhooks_status ?? 1,
    event_webhooks_types: a.event_webhooks_types ?? [],
    role_connections_verification_url: a.role_connections_verification_url ?? null,
    approximate_guild_count: w.guildsOf(a.id).length,
    approximate_user_install_count: a.user_installs?.length ?? 0,
    approximate_user_authorization_count: 0,
    explicit_content_filter: 0,
    integration_types_config: { "0": {} },
    ...a.about,
  };
};

export const command = (a: App, c: Command) => ({
  description: "",
  type: 1,
  options: [],
  default_member_permissions: null,
  nsfw: false,
  name_localizations: null,
  description_localizations: null,
  // A command of one server has no place where it can be used.
  ...(c.guild_id ? {} : { dm_permission: true, integration_types: [0], contexts: null }),
  ...c.body,
  id: c.id,
  application_id: a.id,
  version: c.id,
  ...(c.guild_id ? { guild_id: c.guild_id } : {}),
});
