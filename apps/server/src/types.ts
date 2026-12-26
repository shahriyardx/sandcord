export type ID = string;

export interface User {
  id: ID; username: string; global_name: string | null; avatar: string | null; bot: boolean;
  /** False: bots get "Cannot send messages to this user". */
  dms_open?: boolean;
}
/** A bot application. Its id is also the id of its bot user, as on modern Discord. */
export interface App { id: ID; privileged_intents: number; commands: Command[]; description?: string;
  /** Who can use which command. The key is "server:command", or "server:bot" for all commands of the bot. */
  command_permissions?: Record<string, CommandPermission[]>;
  interactions_endpoint_url?: string | null;
  /** The secret that signs requests to the bot's web address, and its public half. */
  key?: string; public_key?: string;
}
/** Types: 1 role, 2 user, 3 channel. */
export interface CommandPermission { id: ID; type: 1 | 2 | 3; permission: boolean }
/** Why a bot wrote a message: which command, button or form a person used. */
export interface InteractionInfo {
  id: ID; type: number; user_id: ID; name?: string; command_type?: number; target_user?: ID; target_message?: ID;
  /** The message with the button. */
  source?: ID;
  /** What opened the form. */
  parent?: InteractionInfo;
  original?: ID;
}
export interface Command { id: ID; guild_id: ID | null; body: Record<string, unknown> }

export interface GuildSettings {
  description: string | null; verification_level: number; default_message_notifications: number; explicit_content_filter: number;
  afk_channel_id: ID | null; afk_timeout: number; rules_channel_id: ID | null; public_updates_channel_id: ID | null;
  preferred_locale: string; system_channel_flags: number; premium_progress_bar_enabled: boolean;
}
export interface Guild { id: ID; name: string; owner_id: ID; system_channel_id: ID | null; icon?: string | null; settings?: Partial<GuildSettings> }
export interface Role {
  id: ID; guild_id: ID; name: string; color: number; hoist: boolean; mentionable: boolean;
  permissions: string; position: number; bot_id: ID | null;
}
export interface Overwrite { id: ID; type: 0 | 1; allow: string; deny: string }
/** Types: 0 text, 1 direct message, 2 voice, 4 category, 5 announcement. */
export interface Channel {
  id: ID; guild_id: ID | null; type: number; name: string; topic: string | null; position: number;
  parent_id: ID | null; overwrites: Overwrite[]; last_message_id: ID | null;
  nsfw?: boolean; rate_limit_per_user?: number; bitrate?: number; user_limit?: number; last_pin_timestamp?: string | null;
  status?: string | null; recipient_ids?: ID[];
}
export interface GuildChannel extends Channel { guild_id: ID }
export interface Member {
  guild_id: ID; user_id: ID; nick: string | null; roles: ID[]; joined_at: string; timeout_until: string | null;
}
export interface Ban { guild_id: ID; user_id: ID; reason: string | null }
export interface Attachment {
  id: ID; filename: string; size: number; content_type: string; width?: number; height?: number; description?: string;
  duration_secs?: number; waveform?: string;
}
export interface Upload { key: string; filename: string; type: string; bytes: Uint8Array }
export interface Message {
  id: ID; channel_id: ID; author_id: ID; content: string; timestamp: string; edited_timestamp: string | null;
  embeds: unknown[]; components: unknown[]; reply_to: ID | null; flags: number;
  mention_ids: ID[]; mention_role_ids: ID[]; mention_everyone: boolean;
  reactions: { emoji: string; user_ids: ID[] }[];
  /** 0 normal, 6 pin notice, 7 member joined, 19 reply, 20 slash command, 23 command on a user or message. */
  type: number; attachments?: Attachment[]; pinned_at?: string | null; tts?: boolean;
  application_id?: ID; webhook_id?: ID; interaction?: InteractionInfo;
  /** Only this person can see the message. */
  ephemeral_to?: ID;
}
export interface VoiceState {
  guild_id: ID; user_id: ID; channel_id: ID; session_id: string; self_mute: boolean; self_deaf: boolean; mute: boolean; deaf: boolean;
  self_video: boolean; self_stream: boolean;
}
export interface Presence { status: "online" | "idle" | "dnd" | "offline"; activities: any[] }
export interface AuditEntry {
  id: ID; guild_id: ID; action_type: number; user_id: ID | null; target_id: ID | null;
  changes?: { key: string; old_value?: unknown; new_value?: unknown }[]; options?: Record<string, string>; reason?: string;
}

/** One thing that happened. `d` is in Discord's wire format. For a direct message, guild_id is null. */
export interface WorldEvent {
  t: string; d: any; guild_id: ID | null; channel_id?: ID;
  /** Send to this bot only. */
  only_app?: ID;
  /** Show to this person only. Bots do not get it. */
  only_user?: ID;
}

export class ApiError extends Error {
  constructor(public status: number, public code: number, message: string, public errors?: unknown, public extra?: object) { super(message); }
}
