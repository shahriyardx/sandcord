import type { Channel, Guild, Member, Role } from "./types.ts";

export const P = {
  CREATE_INSTANT_INVITE: 1n << 0n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_AUDIT_LOG: 1n << 7n,
  PRIORITY_SPEAKER: 1n << 8n,
  STREAM: 1n << 9n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  SEND_TTS_MESSAGES: 1n << 12n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  USE_EXTERNAL_EMOJIS: 1n << 18n,
  VIEW_GUILD_INSIGHTS: 1n << 19n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  USE_VAD: 1n << 25n,
  CHANGE_NICKNAME: 1n << 26n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
  MANAGE_GUILD_EXPRESSIONS: 1n << 30n,
  USE_APPLICATION_COMMANDS: 1n << 31n,
  REQUEST_TO_SPEAK: 1n << 32n,
  MANAGE_EVENTS: 1n << 33n,
  MANAGE_THREADS: 1n << 34n,
  CREATE_PUBLIC_THREADS: 1n << 35n,
  CREATE_PRIVATE_THREADS: 1n << 36n,
  USE_EXTERNAL_STICKERS: 1n << 37n,
  SEND_MESSAGES_IN_THREADS: 1n << 38n,
  USE_EMBEDDED_ACTIVITIES: 1n << 39n,
  MODERATE_MEMBERS: 1n << 40n,
  VIEW_CREATOR_MONETIZATION_ANALYTICS: 1n << 41n,
  USE_SOUNDBOARD: 1n << 42n,
  CREATE_GUILD_EXPRESSIONS: 1n << 43n,
  CREATE_EVENTS: 1n << 44n,
  USE_EXTERNAL_SOUNDS: 1n << 45n,
  SEND_VOICE_MESSAGES: 1n << 46n,
  SET_VOICE_CHANNEL_STATUS: 1n << 48n,
  SEND_POLLS: 1n << 49n,
  USE_EXTERNAL_APPS: 1n << 50n,
  PIN_MESSAGES: 1n << 51n,
  BYPASS_SLOWMODE: 1n << 52n,
} as const;

/** Every permission that Discord has. */
export const ALL = Object.values(P).reduce<bigint>((a, b) => a | b, 0n);
export const DEFAULT_EVERYONE =
  P.CREATE_INSTANT_INVITE |
  P.VIEW_CHANNEL |
  P.SEND_MESSAGES |
  P.ADD_REACTIONS |
  P.EMBED_LINKS |
  P.ATTACH_FILES |
  P.READ_MESSAGE_HISTORY |
  P.USE_EXTERNAL_EMOJIS |
  P.USE_EXTERNAL_STICKERS |
  P.CONNECT |
  P.SPEAK |
  P.STREAM |
  P.USE_VAD |
  P.CHANGE_NICKNAME |
  P.USE_APPLICATION_COMMANDS |
  P.REQUEST_TO_SPEAK |
  P.CREATE_PUBLIC_THREADS |
  P.CREATE_PRIVATE_THREADS |
  P.SEND_MESSAGES_IN_THREADS |
  P.USE_EMBEDDED_ACTIVITIES |
  P.USE_SOUNDBOARD |
  P.USE_EXTERNAL_SOUNDS |
  P.SEND_VOICE_MESSAGES |
  P.SET_VOICE_CHANNEL_STATUS |
  P.SEND_POLLS |
  P.USE_EXTERNAL_APPS;
/** What two people can do in a direct message. */
export const DM_PERMISSIONS =
  P.VIEW_CHANNEL |
  P.SEND_MESSAGES |
  P.ADD_REACTIONS |
  P.EMBED_LINKS |
  P.ATTACH_FILES |
  P.READ_MESSAGE_HISTORY |
  P.USE_EXTERNAL_EMOJIS |
  P.USE_EXTERNAL_STICKERS |
  P.PIN_MESSAGES |
  P.USE_APPLICATION_COMMANDS |
  P.SEND_VOICE_MESSAGES |
  P.SEND_POLLS;

/** Discord's documented algorithm. `roles` holds all roles of the server. */
export function computePermissions(
  guild: Guild,
  roles: Role[],
  member: Member,
  channel?: Channel,
  implicit = true,
): bigint {
  if (guild.owner_id === member.user_id) {
    return ALL;
  }
  let perms = 0n;
  for (const r of roles) {
    if (r.id === guild.id || member.roles.includes(r.id)) {
      perms |= BigInt(r.permissions);
    }
  }
  if (perms & P.ADMINISTRATOR) {
    return ALL;
  }

  if (channel) {
    const find = (id: string) => channel.overwrites.find((o) => o.id === id);
    const apply = (allow: bigint, deny: bigint) => {
      perms = (perms & ~deny) | allow;
    };
    const everyone = find(guild.id);
    if (everyone) {
      apply(BigInt(everyone.allow), BigInt(everyone.deny));
    }
    let allow = 0n;
    let deny = 0n;
    for (const id of member.roles) {
      const o = find(id);
      if (o) {
        allow |= BigInt(o.allow);
        deny |= BigInt(o.deny);
      }
    }
    apply(allow, deny);
    const own = find(member.user_id);
    if (own) {
      apply(BigInt(own.allow), BigInt(own.deny));
    }
    if (implicit && !(perms & P.VIEW_CHANNEL)) {
      return 0n;
    }
  }
  if (
    member.quarantined ||
    member.pending ||
    (member.timeout_until && Date.parse(member.timeout_until) > Date.now())
  ) {
    perms &= P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY;
  }
  return perms;
}

/** True if role `a` is above role `b`. On equal positions the older role wins. */
export const isAbove = (a: Role, b: Role) =>
  a.position !== b.position ? a.position > b.position : BigInt(a.id) < BigInt(b.id);
