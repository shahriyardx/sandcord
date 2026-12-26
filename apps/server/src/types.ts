export type ID = string;

export interface User { id: ID; username: string; global_name: string | null; avatar: string | null; bot: boolean }
/** A bot application. Its id is also the id of its bot user, as on modern Discord. */
export interface App { id: ID; privileged_intents: number; commands: Command[] }
export interface Command { id: ID; guild_id: ID | null; body: Record<string, unknown> }
export interface Guild { id: ID; name: string; owner_id: ID; system_channel_id: ID | null }
export interface Role {
  id: ID; guild_id: ID; name: string; color: number; hoist: boolean; mentionable: boolean;
  permissions: string; position: number; bot_id: ID | null;
}
export interface Overwrite { id: ID; type: 0 | 1; allow: string; deny: string }
export interface Channel {
  id: ID; guild_id: ID; type: number; name: string; topic: string | null; position: number;
  parent_id: ID | null; overwrites: Overwrite[]; last_message_id: ID | null;
}
export interface Member {
  guild_id: ID; user_id: ID; nick: string | null; roles: ID[]; joined_at: string; timeout_until: string | null;
}
export interface Ban { guild_id: ID; user_id: ID; reason: string | null }
export interface Message {
  id: ID; channel_id: ID; author_id: ID; content: string; timestamp: string; edited_timestamp: string | null;
  embeds: unknown[]; components: unknown[]; reply_to: ID | null; flags: number;
  mention_ids: ID[]; mention_role_ids: ID[]; mention_everyone: boolean;
  reactions: { emoji: string; user_ids: ID[] }[];
}

/** One thing that happened. `d` is in Discord's wire format. */
export interface WorldEvent {
  t: string; d: any; guild_id: ID; channel_id?: ID;
  /** Send to this bot only. */
  only_app?: ID;
}

export class ApiError extends Error {
  constructor(public status: number, public code: number, message: string, public errors?: unknown) { super(message); }
}
