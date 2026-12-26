import { type ReactNode, useSyncExternalStore } from "react";
import { toast as note } from "sonner";

export interface User { id: string; username: string; global_name: string | null; avatar: string | null; bot: boolean; dms_open?: boolean; connections?: { type: string; name: string }[] }
export interface Member { user: User; nick: string | null; roles: string[]; joined_at: string; communication_disabled_until: string | null; status: string; activities: { name: string; type: number; state?: string }[]; mute: boolean; deaf: boolean }
export interface Role { id: string; name: string; color: number; hoist: boolean; mentionable: boolean; permissions: string; position: number; managed: boolean; links?: { app_id: string; rules: { key: string; value: number }[] } }
export interface Overwrite { id: string; type: 0 | 1; allow: string; deny: string }
export interface Emoji { id: string; name: string; animated: boolean }
export interface Sticker { id: string; name: string; format_type: number; description?: string | null; tags: string; guild_id?: string }
export interface Tag { id: string; name: string; moderated: boolean; emoji_id: string | null; emoji_name: string | null }
export interface Channel {
  id: string; type: number; guild_id?: string; name: string; topic?: string | null; position: number; parent_id: string | null; permissions: string;
  permission_overwrites: Overwrite[]; nsfw?: boolean; rate_limit_per_user?: number; user_limit?: number; bitrate?: number; recipients?: User[]; last_message_id?: string | null; status?: string | null; flags?: number;
  // Threads and forum posts
  owner_id?: string; thread_metadata?: { archived: boolean; locked: boolean; archive_timestamp: string; auto_archive_duration: number; invitable?: boolean }; member?: object; message_count?: number; member_count?: number; applied_tags?: string[];
  // Forums
  available_tags?: Tag[]; default_sort_order?: number | null; default_auto_archive_duration?: number; default_thread_rate_limit_per_user?: number;
}
export interface Voice { user_id: string; channel_id: string; self_mute: boolean; self_deaf: boolean; mute: boolean; deaf: boolean; self_video: boolean; self_stream: boolean; suppress: boolean; request_to_speak: string | null }
export interface Sound { sound_id: string; name: string; volume: number; emoji_id: string | null; emoji_name: string | null; guild_id?: string }
export interface Guild {
  id: string; name: string; icon: string | null; owner_id: string; permissions: string; description: string | null; system_channel_id: string | null; system_channel_flags: number;
  verification_level: number; afk_channel_id: string | null; roles: Role[]; channels: Channel[]; threads: Channel[]; members: Member[]; voice_states: Voice[]; emojis: Emoji[]; stickers: Sticker[]; features: string[]; stage_instances: { channel_id: string; topic: string }[]; soundboard_sounds: Sound[];
  rules_channel_id: string | null; public_updates_channel_id: string | null; explicit_content_filter: number; vanity_url_code: string | null;
}
export interface View { me: User; presence: { status: string; activities: any[] }; guilds: Guild[]; dms: Channel[] }
export interface Message {
  id: string; channel_id: string; author: User; content: string; timestamp: string; edited_timestamp: string | null; type: number; pinned: boolean; flags: number; tts: boolean;
  mention_everyone: boolean; mentions: User[]; mention_roles: string[]; attachments: any[]; embeds: any[]; components: any[];
  reactions: { emoji: { id: string | null; name: string; animated?: boolean }; count: number; me: boolean }[]; referenced_message?: Message | null; message_reference?: { type?: number; message_id?: string; channel_id: string; guild_id?: string };
  [more: string]: any;
}
export interface Server {
  users: User[]; bots: { id: string; online: boolean; privileged_intents: number; commands: { id: string; guild_id: string | null; name: string; type: number; description: string }[]; public_key: string; interactions_endpoint_url: string | null; redirect_uris: string[]; role_connections_verification_url: string | null; role_metadata: { type: number; key: string; name: string; description: string }[] }[]; rate_limits: boolean;
  guilds: (Omit<Guild, "stage_instances" | "soundboard_sounds" | "voice_states" | "permissions" | "threads">)[];
}

export interface Command { id: string; application_id: string; name: string; type: number; description: string; options?: any[]; bot: User; default_member_permissions: string | null; guild_id?: string }
export interface State {
  server: Server | null; view: View | null; me: string | null; guildId: string; channelId: string | null; messages: Message[]; hasMore: boolean;
  commands: Command[]; typing: Record<string, number>; unread: Record<string, number>; reply: Message | null; editing: string | null; power: boolean; connected: boolean; showMembers: boolean;
  /** The people that make sound now. */ speaking: Record<string, true>; /** What we send to the voice channel. */ talking: "microphone" | "tone" | null;
  /** Muted channels and categories, as "person:channel". Only this page knows them: a bot does not see it on real Discord either. */ muted: Record<string, true>; hideMuted: boolean;
  /** The voice channel that is open in the middle. */ room: string | null;
  menu: { x: number; y: number; items: MenuItem[] } | null; /** `question` is a small window above `modal`. */ modal: React.ReactNode; question: React.ReactNode;
}
export type MenuItem = "-" | { label: string; danger?: boolean; checked?: boolean; color?: number; onClick?: () => unknown; children?: MenuItem[]; hint?: string; icon?: ReactNode; /** Some emoji in one line, above the rest. */ quick?: { label: string; onClick: () => unknown }[] };

const saved = (key: string) => { try { return localStorage.getItem(`fakecord.${key}`); } catch { return null; } };
const keep = (key: string, value: string) => { try { localStorage.setItem(`fakecord.${key}`, value); } catch { /* private window */ } };
let state: State = {
  server: null, view: null, me: saved("me"), guildId: saved("guild") ?? "", channelId: saved("channel"), messages: [], hasMore: false, commands: [], typing: {}, unread: {}, reply: null, editing: null,
  power: false, connected: false, showMembers: !(globalThis.innerWidth <= 1000), speaking: {}, talking: null, muted: Object.fromEntries((saved("muted") ?? "").split(" ").filter(Boolean).map((k) => [k, true as const])), hideMuted: saved("hideMuted") === "true", room: null, menu: null, modal: null, question: null,
};
const listeners = new Set<() => void>();
export const get = () => state;
export function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const [key, field] of [["me", "me"], ["guild", "guildId"], ["channel", "channelId"]] as const)
    if (field in patch) keep(key, String(state[field] ?? ""));
  if ("muted" in patch) keep("muted", Object.keys(state.muted).join(" "));
  if ("hideMuted" in patch) keep("hideMuted", String(state.hideMuted));
  for (const fn of listeners) fn();
}
export const useStore = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, get);

/** A short note at the bottom of the page. */
export function toast(text: string, bad = false): void { if (bad) note.error(text, { duration: 6000 }); else note.success(text, { duration: 3000 }); }

// ---- Useful lookups ----
export const guildOf = (s: State): Guild | undefined => s.view?.guilds.find((g) => g.id === s.guildId);
export const channelOf = (s: State): Channel | undefined => {
  const g = guildOf(s), find = (list?: Channel[]) => list?.find((c) => c.id === s.channelId);
  return s.guildId === "home" ? find(s.view?.dms) : find(g?.channels) ?? find(g?.threads);
};
export const nameOf = (u: User, g?: Guild) => g?.members.find((m) => m.user.id === u.id)?.nick || u.global_name || u.username;
export const topRole = (m: Member | undefined, g: Guild, test: (r: Role) => boolean): Role | undefined =>
  g.roles.filter((r) => m?.roles.includes(r.id) && test(r)).sort((a, b) => b.position - a.position)[0];
export const colorOf = (userId: string, g?: Guild): string | undefined => {
  const color = g && topRole(g.members.find((m) => m.user.id === userId), g, (r) => r.color !== 0)?.color;
  return color ? hex(color) : undefined;
};
export const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
export const can = (permissions: string | undefined, bit: bigint) => state.power || (BigInt(permissions ?? 0) & bit) === bit;
/** Muted by itself or with its category. */
export const isMuted = (s: State, c: Pick<Channel, "id" | "parent_id">): boolean => `${s.me}:${c.id}` in s.muted || !!c.parent_id && `${s.me}:${c.parent_id}` in s.muted;
export function mute(id: string, on: boolean): void {
  const { [`${state.me}:${id}`]: _, ...rest } = state.muted, { [id]: __, ...unread } = state.unread;
  set({ muted: on ? { ...rest, [`${state.me}:${id}`]: true } : rest, ...(on ? { unread } : {}) });
}
export const isThread = (c: Channel) => c.type >= 10 && c.type <= 12;
export const isForum = (c: Channel) => c.type === 15 || c.type === 16;
export const isText = (c: Channel) => c.type === 0 || c.type === 5 || c.type === 1 || isThread(c);
