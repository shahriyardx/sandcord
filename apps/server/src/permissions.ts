import type { Channel, Guild, Member, Role } from "./types.ts";

export const P = {
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  CHANGE_NICKNAME: 1n << 26n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  USE_APPLICATION_COMMANDS: 1n << 31n,
  MODERATE_MEMBERS: 1n << 40n,
} as const;

export const ALL = (1n << 53n) - 1n;
export const DEFAULT_EVERYONE =
  P.VIEW_CHANNEL | P.SEND_MESSAGES | P.ADD_REACTIONS | P.EMBED_LINKS | P.ATTACH_FILES |
  P.READ_MESSAGE_HISTORY | P.CHANGE_NICKNAME | P.USE_APPLICATION_COMMANDS;

/** Discord's documented algorithm. `roles` holds all roles of the server. */
export function computePermissions(guild: Guild, roles: Role[], member: Member, channel?: Channel): bigint {
  if (guild.owner_id === member.user_id) return ALL;
  let perms = 0n;
  for (const r of roles) if (r.id === guild.id || member.roles.includes(r.id)) perms |= BigInt(r.permissions);
  if (perms & P.ADMINISTRATOR) return ALL;

  if (channel) {
    const find = (id: string) => channel.overwrites.find((o) => o.id === id);
    const apply = (allow: bigint, deny: bigint) => { perms = (perms & ~deny) | allow; };
    const everyone = find(guild.id);
    if (everyone) apply(BigInt(everyone.allow), BigInt(everyone.deny));
    let allow = 0n, deny = 0n;
    for (const id of member.roles) {
      const o = find(id);
      if (o) { allow |= BigInt(o.allow); deny |= BigInt(o.deny); }
    }
    apply(allow, deny);
    const own = find(member.user_id);
    if (own) apply(BigInt(own.allow), BigInt(own.deny));
    if (!(perms & P.VIEW_CHANNEL)) return 0n;
  }
  if (member.timeout_until && Date.parse(member.timeout_until) > Date.now()) {
    perms &= P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY;
  }
  return perms;
}

/** True if role `a` is above role `b`. On equal positions the older role wins. */
export const isAbove = (a: Role, b: Role) =>
  a.position !== b.position ? a.position > b.position : BigInt(a.id) < BigInt(b.id);
