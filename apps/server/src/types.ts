export type ID = string;

export interface User {
  id: ID;
  username: string;
  global_name: string | null;
  avatar: string | null;
  bot: boolean;
  /** False: bots get "Cannot send messages to this user". */
  dms_open?: boolean;
  /** The status after a restart. Without it, a person is online. */
  status?: Presence["status"];
  /** Accounts on other services, such as GitHub. */
  connections?: { type: string; name: string }[];
  /** A game made this account for a player who has no Discord. */
  external?: { app_id: ID; id: string };
  banner?: string | null;
  accent_color?: number | null;
  /** The server whose tag this person wears after the name. */
  tag?: { identity_guild_id: ID; identity_enabled: boolean; tag: string; badge: string } | null;
}
/** Types: 2 one time, 3 can be used up, 5 plan for each month. `guild`: the plan is for a server, not a person. */
export interface Sku {
  id: ID;
  app_id: ID;
  name: string;
  type: 2 | 3 | 5;
  guild: boolean;
  group_id?: ID;
}
/** Something that a person or a server owns. */
export interface Entitlement {
  id: ID;
  app_id: ID;
  sku_id: ID /** For a server, the person who paid. */;
  user_id: ID;
  guild_id: ID | null;
  type: number;
  starts_at: string | null;
  ends_at: string | null;
  deleted: boolean;
  consumed: boolean;
  /** The bot made it for a test. */
  test?: boolean;
}
/** Status: 0 active, 1 ended, 2 active but it will end. */
export interface Subscription {
  id: ID;
  app_id: ID;
  sku_id: ID;
  user_id: ID;
  entitlement_id: ID;
  start: number;
  end: number;
  status: 0 | 1 | 2;
  canceled_at: string | null;
}
export interface LobbyMember {
  id: ID;
  metadata: Record<string, string> | null;
  flags: number;
  additional_name?: string;
}
/** `secret` is a hash. `idle` is in seconds, and `used` is the time of the last change. */
export interface Lobby {
  id: ID;
  app_id: ID;
  metadata: Record<string, string> | null;
  members: LobbyMember[];
  flags: number;
  secret?: string;
  channel_id?: ID;
  idle?: number;
  used: number;
  messages: {
    id: ID;
    user_id: ID;
    content: string;
    flags: number;
    additional_name?: string;
    metadata?: Record<string, string>;
    moderation?: Record<string, string>;
  }[];
}
/** A small app that runs in a channel. */
export interface Activity {
  application_id: ID;
  instance_id: string;
  launch_id: string;
  location: { id: string; kind: "gc" | "pc"; channel_id: ID; guild_id?: ID };
  users: ID[];
}
/** A person's token for an app. The key in the table is a hash of the token. */
export interface Login {
  id: ID;
  app_id: ID;
  user_id: ID;
  scopes: string[];
  expires: number;
  refresh?: string;
  public?: boolean;
}
export interface RoleMetadata {
  type: number;
  key: string;
  name: string;
  description: string;
  name_localizations?: unknown;
  description_localizations?: unknown;
}
/** A role that a person gets when an app says so. */
export interface RoleLink {
  app_id: ID;
  rules: { key: string; value: number }[];
}
export interface LinkData {
  platform_name: string | null;
  platform_username: string | null;
  metadata: Record<string, string>;
}
/** A bot application. Its id is also the id of its bot user, as on modern Discord. */
export interface App {
  id: ID;
  privileged_intents: number;
  commands: Command[];
  description?: string;
  /** Who can use which command. The key is "server:command", or "server:bot" for all commands of the bot. */
  command_permissions?: Record<string, CommandPermission[]>;
  interactions_endpoint_url?: string | null;
  /** What the app says about itself, in Discord's own format. */
  about?: {
    tags?: string[];
    custom_install_url?: string | null;
    install_params?: { scopes: string[]; permissions: string } | null;
    cover_image?: string | null;
    integration_types_config?: Record<
      string,
      { oauth2_install_params?: { scopes: string[]; permissions: string } }
    >;
  };
  /** What a game told about its players. */
  identities?: Identity[];
  /** The app has no secret, for example a game on a phone. */
  public_client?: boolean;
  /** The people who installed the app for themselves. */
  user_installs?: ID[];
  /** Status 1 is off, 2 is on. */
  event_webhooks_url?: string | null;
  event_webhooks_status?: 1 | 2;
  event_webhooks_types?: string[];
  redirect_uris?: string[];
  role_metadata?: RoleMetadata[];
  role_connections_verification_url?: string | null;
  /** The secret that signs requests to the bot's web address, and its public half. */
  key?: string;
  public_key?: string;
}
/** Types: 1 role, 2 user, 3 channel. */
export interface CommandPermission {
  id: ID;
  type: 1 | 2 | 3;
  permission: boolean;
}
/** Why a bot wrote a message: which command, button or form a person used. */
export interface InteractionInfo {
  id: ID;
  type: number;
  user_id: ID;
  name?: string;
  command_type?: number;
  target_user?: ID;
  target_message?: ID;
  /** The message with the button. */
  source?: ID;
  /** What opened the form. */
  parent?: InteractionInfo;
  original?: ID;
  /** Who has the app: "0" is the server, or 0 in a private chat, and "1" is a person who installed it. */
  owners?: Record<string, ID>;
}
export interface Command {
  id: ID;
  guild_id: ID | null;
  body: Record<string, unknown>;
}

export interface GuildSettings {
  description: string | null;
  verification_level: number;
  default_message_notifications: number;
  explicit_content_filter: number;
  afk_channel_id: ID | null;
  afk_timeout: number;
  rules_channel_id: ID | null;
  public_updates_channel_id: ID | null;
  preferred_locale: string;
  system_channel_flags: number;
  premium_progress_bar_enabled: boolean;
  mfa_level: number;
  nsfw_level: number;
  safety_alerts_channel_id: ID | null;
}
export interface Guild {
  banner?: string | null;
  splash?: string | null;
  discovery_splash?: string | null;
  id: ID;
  name: string;
  owner_id: ID;
  system_channel_id: ID | null;
  icon?: string | null;
  settings?: Partial<GuildSettings>;
  /** The short address of the server. */
  vanity?: { code: string; uses: number };
  /** Settings that few servers use, in Discord's own format. */
  community?: {
    tag?: { text: string; badge: string } | null;
    rules?: { enabled: boolean; description: string | null; form_fields: any[] };
    features?: string[];
    welcome_screen?: any;
    onboarding?: any;
    widget?: { enabled: boolean; channel_id: ID | null };
    incidents?: { invites_disabled_until: string | null; dms_disabled_until: string | null };
    home?: any;
  };
}
export interface Role {
  id: ID;
  guild_id: ID;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: string;
  position: number;
  bot_id: ID | null;
  links?: RoleLink;
  /** The role of all people who boost the server. */
  booster?: boolean;
  secondary_color?: number | null;
  tertiary_color?: number | null;
  icon?: string | null;
  unicode_emoji?: string | null;
}
export interface Overwrite {
  id: ID;
  type: 0 | 1;
  allow: string;
  deny: string;
}
/** Types: 0 text, 1 direct message, 2 voice, 4 category, 5 announcement, 10 to 12 threads, 13 stage, 15 forum, 16 media. */
export interface Channel {
  id: ID;
  guild_id: ID | null;
  type: number;
  name: string;
  topic: string | null;
  position: number;
  parent_id: ID | null;
  overwrites: Overwrite[];
  last_message_id: ID | null;
  nsfw?: boolean;
  rate_limit_per_user?: number;
  bitrate?: number;
  user_limit?: number;
  last_pin_timestamp?: string | null;
  status?: string | null;
  recipient_ids?: ID[];
  flags?: number;
  /** Group chats only. */
  group?: { owner_id: ID; icon: string | null; nicks: Record<ID, string> };
  default_auto_archive_duration?: number;
  default_thread_rate_limit_per_user?: number;
  /** Forums only. */
  available_tags?: ForumTag[];
  default_reaction_emoji?: { emoji_id: ID | null; emoji_name: string | null } | null;
  default_sort_order?: number | null;
  default_forum_layout?: number;
  default_tag_setting?: string | null;
  thread?: Thread;
  rtc_region?: string | null;
  video_quality_mode?: number;
}
export interface ForumTag {
  id: ID;
  name: string;
  moderated: boolean;
  emoji_id: ID | null;
  emoji_name: string | null;
}
export interface Thread {
  owner_id: ID;
  archived: boolean;
  archive_timestamp: string;
  auto_archive_duration: number;
  locked: boolean;
  invitable: boolean;
  create_timestamp: string;
  message_count: number;
  total_message_sent: number;
  applied_tags: ID[];
}
export interface ThreadMember {
  thread_id: ID;
  user_id: ID;
  join_timestamp: string;
  flags: number;
}
/** guild_id is null for the emoji of a bot. */
export interface Emoji {
  id: ID;
  guild_id: ID | null;
  app_id: ID | null;
  name: string;
  animated: boolean;
  roles: ID[];
  user_id: ID;
}
export interface Sticker {
  id: ID;
  guild_id: ID;
  name: string;
  tags: string;
  description: string | null;
  format_type: number;
  user_id: ID;
}
/** Types: 1 normal, 2 from a followed channel. */
export interface Webhook {
  id: ID;
  type: number;
  guild_id: ID;
  channel_id: ID;
  name: string;
  avatar: string | null;
  token: string | null;
  user_id: ID;
  app_id: ID | null;
  source_channel_id?: ID;
}
export interface Invite {
  code: string;
  guild_id: ID;
  channel_id: ID;
  inviter_id: ID;
  max_age: number;
  max_uses: number;
  temporary: boolean;
  uses: number;
  created_at: string;
  role_ids: ID[];
  target_type?: number;
  target_user_id?: ID;
  target_app_id?: ID;
  /** Only these people can use the invite. */
  target_ids?: ID[];
  targets_at?: string;
}
/** Status: 1 planned, 2 now, 3 done, 4 canceled. Entity type: 1 stage, 2 voice, 3 another place. */
/** A player: the person here, and the ID in the game. */
export interface Identity {
  user_id: ID;
  external: string;
  provider_type: string;
  provider_id?: string;
  username: string | null;
  metadata: Record<string, unknown> | null;
  data: Record<string, unknown> | null;
}
/** How often an event comes again. Frequency: 0 each year, 1 each month, 2 each week, 3 each day. Days: 0 is Monday. All days are those of UTC. */
export interface Repeat {
  start: string;
  end: string | null;
  frequency: 0 | 1 | 2 | 3;
  interval: number;
  by_weekday: number[] | null;
  by_n_weekday: { n: number; day: number }[] | null;
  by_month: number[] | null;
  by_month_day: number[] | null;
  by_year_day: number[] | null;
  count: number | null;
}
export interface ScheduledEvent {
  id: ID;
  guild_id: ID;
  name: string;
  description: string | null;
  channel_id: ID | null;
  creator_id: ID;
  image: string | null;
  start: string;
  end: string | null;
  status: number;
  entity_type: number;
  location: string | null;
  recurrence_rule: Repeat | null /** When this round would be without its exception. */;
  round?: { start: string; end: string | null };
  exceptions: { id: ID; start: string | null; end: string | null; is_canceled: boolean }[];
  users: ID[];
  exception_users: Record<ID, ID[]>;
}
/** Trigger: 1 words, 3 spam, 4 word lists, 5 mentions, 6 names. Action: 1 block, 2 alert, 3 timeout, 4 quarantine. */
export interface AutomodRule {
  id: ID;
  guild_id: ID;
  creator_id: ID;
  name: string;
  event_type: number;
  trigger_type: number;
  enabled: boolean;
  exempt_roles: ID[];
  exempt_channels: ID[];
  trigger_metadata: {
    keyword_filter?: string[];
    regex_patterns?: string[];
    allow_list?: string[];
    presets?: number[];
    mention_total_limit?: number;
    mention_raid_protection_enabled?: boolean;
  };
  actions: {
    type: number;
    metadata: { custom_message?: string; channel_id?: ID; duration_seconds?: number };
  }[];
}
export interface JoinRequest {
  id: ID;
  guild_id: ID;
  user_id: ID;
  created_at: string;
  reviewed_at: string | null;
  status: "SUBMITTED" | "APPROVED" | "REJECTED";
  reason: string | null;
  answers: Record<string, string>;
  actor_id: ID | null;
}
export interface Template {
  code: string;
  guild_id: ID;
  name: string;
  description: string | null;
  usage_count: number;
  creator_id: ID;
  created_at: string;
  updated_at: string;
  data: unknown;
}
export interface Poll {
  question: { text: string };
  answers: {
    answer_id: number;
    poll_media: {
      text?: string;
      emoji?: { id: ID | null; name: string | null; animated?: boolean };
    };
  }[];
  expiry: string;
  allow_multiselect: boolean;
  layout_type: number;
  finalized: boolean;
  votes: Record<number, ID[]>;
}

export interface GuildChannel extends Channel {
  guild_id: ID;
}
/** Discord controls these roles. People cannot give, take or delete them. */
export const isManaged = (r: Role): boolean => r.bot_id !== null || !!r.booster;
export interface Member {
  guild_id: ID;
  user_id: ID;
  nick: string | null;
  roles: ID[];
  joined_at: string;
  timeout_until:
    | string
    | null /** Muted or deafened by a moderator. It stays when the person leaves voice. */;
  mute?: boolean;
  deaf?: boolean;
  /** Automod stopped this person because of the name. */
  quarantined?: boolean;
  onboarded?: boolean;
  /** This person has not agreed to the server rules yet. */
  pending?: boolean;
  premium_since?: string | null;
  boosts?: number;
  /** The look of this person in this server only. */
  avatar?: string | null;
  banner?: string | null;
  bio?: string | null;
}
export interface Ban {
  guild_id: ID;
  user_id: ID;
  reason: string | null;
}
export interface Attachment {
  id: ID;
  filename: string;
  size: number;
  content_type: string;
  width?: number;
  height?: number;
  description?: string;
  duration_secs?: number;
  waveform?: string /** 8 is a spoiler. */;
  flags?: number;
}
export interface Upload {
  key: string /** The name of the form field. */;
  field?: string;
  filename: string;
  type: string;
  bytes: Uint8Array;
}
export interface Message {
  id: ID;
  channel_id: ID /** What an app wrote about it after a check. */;
  moderation?: Record<string, string> /** Who added the bot that this join message is about. */;
  actor_id?: ID;
  author_id: ID;
  content: string;
  timestamp: string;
  edited_timestamp: string | null;
  embeds: unknown[];
  components: unknown[];
  reply_to: ID | null;
  flags: number;
  mention_ids: ID[];
  mention_role_ids: ID[];
  mention_everyone: boolean;
  reactions: { emoji: string; user_ids: ID[] }[];
  /** 0 normal, 6 pin notice, 7 member joined, 19 reply, 20 slash command, 23 command on a user or message,
   *  12 followed channel, 18 thread made, 21 first message of a thread, 24 automod alert, 46 poll result. */
  type: number;
  attachments?: Attachment[];
  pinned_at?: string | null;
  tts?: boolean;
  application_id?: ID;
  webhook_id?: ID;
  interaction?: InteractionInfo;
  /** Only this person can see the message. */
  ephemeral_to?: ID;
  /** The name and picture of a webhook message. */
  webhook_author?: { username: string; avatar: string | null };
  /** Points to a message or channel in another place. `reply_to` is for the same channel. */
  reference?: { type: number; guild_id?: ID; channel_id: ID; message_id?: ID };
  /** The copy that a forward keeps, in Discord's format. */
  snapshot?: any;
  poll?: Poll;
  sticker_ids?: ID[];
  position?: number;
}
export interface VoiceState {
  guild_id: ID;
  user_id: ID;
  channel_id: ID;
  session_id: string;
  self_mute: boolean;
  self_deaf: boolean;
  mute: boolean;
  deaf: boolean;
  self_video: boolean;
  self_stream: boolean;
  /** True for a listener in a stage channel, and for a person who has no permission to speak. */
  suppress: boolean;
  request_to_speak: string | null;
}
export interface SoundboardSound {
  id: ID;
  guild_id: ID;
  user_id: ID;
  name: string;
  volume: number;
  emoji_id: ID | null;
  emoji_name: string | null;
}
export interface Stage {
  id: ID;
  guild_id: ID;
  channel_id: ID;
  topic: string;
  privacy_level: number;
  guild_scheduled_event_id: ID | null;
  quiet_since: number | null;
}
export interface Presence {
  status: "online" | "idle" | "dnd" | "offline";
  activities: any[] /** Where the person is: desktop, mobile or web. */;
  device?: string /** The person is online again after this time. */;
  until?: number;
}
export interface AuditEntry {
  id: ID;
  guild_id: ID;
  action_type: number;
  user_id: ID | null;
  target_id: ID | null;
  changes?: { key: string; old_value?: unknown; new_value?: unknown }[];
  options?: Record<string, string>;
  reason?: string;
}

/** One thing that happened. `d` is in Discord's wire format. For a direct message, guild_id is null. */
export interface WorldEvent {
  t: string;
  d: any;
  guild_id: ID | null;
  channel_id?: ID;
  /** Send to this bot only. */
  only_app?: ID;
  /** Show to this person only. Bots do not get it. */
  only_user?: ID;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: number,
    message: string,
    public errors?: unknown,
    public extra?: object,
  ) {
    super(message);
  }
}
