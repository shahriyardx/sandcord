import { invalidForm } from "./embeds.ts";
import { ALL, P } from "./permissions.ts";
import type { App, Channel, Command, ID } from "./types.ts";
import type { World } from "./world.ts";

type Any = Record<string, any>;
const NAME = /^[-_'\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;
const goodName = (v: unknown) => typeof v === "string" && NAME.test(v) && v === v.toLowerCase();

const describe = (v: unknown, at: string) => {
  if (typeof v !== "string" || !v || v.length > 100) throw invalidForm(at, "BASE_TYPE_BAD_LENGTH", "Must be between 1 and 100 in length.");
  return v;
};
function checkOptions(input: unknown, at: string, depth: number): Any[] | undefined {
  if (input == null) return undefined;
  if (!Array.isArray(input) || input.length > 25) throw invalidForm(at, "BASE_TYPE_MAX_LENGTH", "Must be 25 or fewer in length.");
  const names = new Set<string>();
  let optional = false;
  const list = input.map((o, i) => {
    const here = `${at}.${i}`, type = o?.type;
    if (!Number.isInteger(type) || type < 1 || type > 11) throw invalidForm(`${here}.type`, "BASE_TYPE_CHOICES", "Value must be one of (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11).");
    if (type === 2 && depth > 0 || type === 1 && depth > 1) throw invalidForm(`${here}.type`, "APPLICATION_COMMAND_OPTIONS_TYPE_INVALID", "Sub-command and sub-command group option types cannot be used here");
    if (!goodName(o.name)) throw invalidForm(`${here}.name`, "APPLICATION_COMMAND_INVALID_NAME", "Command name is invalid");
    if (names.has(o.name)) throw invalidForm(`${here}.name`, "APPLICATION_COMMAND_OPTIONS_NAME_INVALID", "Option names must be unique");
    names.add(o.name);
    if (o.required && optional) throw invalidForm(here, "APPLICATION_COMMAND_OPTIONS_REQUIRED_INVALID", "Required options must be placed before non-required options");
    if (!o.required) optional = true;
    const { type: _t, name, description, options, choices, ...rest } = o;
    if (o.autocomplete && choices?.length) throw invalidForm(`${here}.choices`, "APPLICATION_COMMAND_OPTIONS_CHOICES_AUTOCOMPLETE", "Choices cannot be used with autocomplete");
    if ((choices?.length || o.autocomplete) && ![3, 4, 10].includes(type)) throw invalidForm(`${here}.choices`, "APPLICATION_COMMAND_OPTIONS_CHOICES_INVALID", "Only string, integer and number options can have choices");
    if (choices != null && (!Array.isArray(choices) || choices.length > 25)) throw invalidForm(`${here}.choices`, "BASE_TYPE_MAX_LENGTH", "Must be 25 or fewer in length.");
    choices?.forEach((c: any, n: number) => {
      if (typeof c?.name !== "string" || !c.name || c.name.length > 100) throw invalidForm(`${here}.choices.${n}.name`, "BASE_TYPE_BAD_LENGTH", "Must be between 1 and 100 in length.");
      if (type === 3 ? typeof c.value !== "string" || c.value.length > 100 : typeof c.value !== "number" || type === 4 && !Number.isInteger(c.value)) throw invalidForm(`${here}.choices.${n}.value`, "BASE_TYPE_CONVERT", "The value has the wrong type");
    });
    const inside = type <= 2 ? checkOptions(options, `${here}.options`, type === 2 ? 1 : 2) ?? [] : undefined;
    if (type === 2 && inside!.some((x) => x.type !== 1)) throw invalidForm(`${here}.options`, "APPLICATION_COMMAND_OPTIONS_TYPE_INVALID", "A group can hold only sub-commands");
    return { ...rest, type, name, description: describe(description, `${here}.description`), ...(inside ? { options: inside } : {}), ...(choices ? { choices } : {}) };
  });
  if (list.some((o) => o.type <= 2) && list.some((o) => o.type > 2)) throw invalidForm(at, "APPLICATION_COMMAND_OPTIONS_TYPE_INVALID", "Sub-command and sub-command group option types are mutually exclusive to all other types");
  return list;
}

/** Checks the definition of a command and gives back the fields that we keep. */
export function checkCommand(b: Any): Any {
  const type = b.type ?? 1;
  if (![1, 2, 3, 4].includes(type)) throw invalidForm("type", "BASE_TYPE_CHOICES", "Value must be one of (1, 2, 3, 4).");
  if (type === 1 ? !goodName(b.name) : typeof b.name !== "string" || !/^.{1,32}$/su.test(b.name)) throw invalidForm("name", "APPLICATION_COMMAND_INVALID_NAME", "Command name is invalid");
  const perms = b.default_member_permissions;
  if (perms != null && !/^\d{1,20}$/.test(String(perms))) throw invalidForm("default_member_permissions", "NUMBER_TYPE_COERCE", `Value "${perms}" is not int.`);
  for (const [k, most] of [["contexts", 2], ["integration_types", 1]] as const) if (b[k] != null && (!Array.isArray(b[k]) || b[k].some((x: unknown) => !Number.isInteger(x) || (x as number) < 0 || (x as number) > most))) throw invalidForm(k, "BASE_TYPE_CHOICES", `Must be a list of numbers from 0 to ${most}.`);
  const out: Any = { name: b.name, type, description: type === 1 ? describe(b.description, "description") : "" };
  if (type === 1) out.options = checkOptions(b.options, "options", 0) ?? [];
  out.default_member_permissions = perms == null ? null : String(perms);
  for (const k of ["name_localizations", "description_localizations", "dm_permission", "nsfw", "integration_types", "contexts", "handler"]) if (b[k] !== undefined && b[k] !== null) out[k] = b[k];
  return out;
}

/** An admin can give a command to some roles, members or channels only. `id` is the command, or the bot for all its commands. */
export const permissionsOf = (app: App, guildId: ID, id: ID) => app.command_permissions?.[`${guildId}:${id}`];

export function mayUse(w: World, app: App, command: Command, userId: ID, c: Channel): boolean {
  const b = command.body as Any;
  if (!c.guild_id) return command.guild_id === null && (b.contexts ? b.contexts.includes(1) : b.dm_permission !== false);
  if (command.guild_id !== null ? command.guild_id !== c.guild_id : b.contexts && !b.contexts.includes(0)) return false;
  // A thread follows the rules of its channel.
  if (c.thread) c = w.channels.get(c.parent_id!) ?? c;
  if (b.nsfw && !c.nsfw) return false;
  const guild = c.guild_id!, member = w.member(guild, userId), perms = w.permissions(userId, guild, c);
  if (!member || !(perms & P.USE_APPLICATION_COMMANDS)) return false;
  if (perms & P.ADMINISTRATOR || perms === ALL) return true;

  const own = permissionsOf(app, guild, command.id), all = permissionsOf(app, guild, app.id);
  const rule = (id: ID, type: number) => (own?.some((x) => x.type === type) ? own : all)?.find((x) => x.type === type && x.id === id)?.permission;
  if ((rule(c.id, 3) ?? rule(String(BigInt(guild) - 1n), 3)) === false) return false;
  const person = rule(userId, 2);
  if (person !== undefined) return person;
  const roles = member.roles.map((r) => rule(r, 1)).filter((x) => x !== undefined);
  if (roles.length) return roles.includes(true);
  const everyone = rule(guild, 1);
  if (everyone === false) return false;
  // A rule of this one command replaces the permission that the bot asked for.
  if (everyone === true && own?.some((x) => x.type === 1 && x.id === guild)) return true;
  const need = b.default_member_permissions;
  return need == null || (need !== "0" && (perms & BigInt(need)) === BigInt(need));
}

/** Can a person who installed the app use this command here? The rules of the server for the app do not count then. */
function mayUseOwn(w: World, app: App, command: Command, userId: ID, c: Channel): boolean {
  const b = command.body as Any, where = c.guild_id ? 0 : c.type === 1 && c.recipient_ids!.includes(app.id) ? 1 : 2;
  if (command.guild_id !== null || !app.user_installs?.includes(userId) || !b.integration_types?.includes(1)) return false;
  if (b.contexts ? !b.contexts.includes(where) : where && b.dm_permission === false) return false;
  if (!c.guild_id) return true;
  const place = c.thread ? w.channels.get(c.parent_id!) ?? c : c;
  return !(b.nsfw && !place.nsfw) && !!(w.permissions(userId, c.guild_id, c) & P.USE_APPLICATION_COMMANDS);
}
/** Who gives a person this command here: the server ("0"), the person ("1"), or both. Null: nobody. */
export function ownersOf(w: World, app: App, command: Command, userId: ID, c: Channel): Record<string, ID> | null {
  const types = (command.body as Any).integration_types ?? [0], here = c.guild_id ? !!w.member(c.guild_id, app.id) : c.type === 1 && c.recipient_ids!.includes(app.id);
  const out = { ...(here && types.includes(0) && mayUse(w, app, command, userId, c) ? { 0: c.guild_id ?? "0" } : {}), ...(mayUseOwn(w, app, command, userId, c) ? { 1: userId } : {}) };
  return Object.keys(out).length ? out : null;
}
