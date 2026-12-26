// Events that a server plans: a party, a talk, a game night.
import { newId, readTime } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, idOf, json, type Kit, limitOf, none, object, type Router, yes } from "../rest.ts";
import { ApiError, type ID, type ScheduledEvent, type Stage } from "../types.ts";
import * as wire from "../wire.ts";
import { type Actor, diff, int, invalidForm, missingPermissions, str, unknown, type World } from "../world.ts";
import { endStage } from "./stage.ts";

type Fields = Record<string, any>;
const AUDITED = ["name", "description", "channel_id", "status", "entity_type", "location", "start", "end"], EPOCH = 1420070400000;

const time = (v: unknown, field: string): string => {
  const t = readTime(v);
  if (Number.isNaN(t)) throw invalidForm(field, "DATE_TIME_TYPE_PARSE", `Could not parse ${JSON.stringify(v)}. Should be ISO8601.`);
  return new Date(t).toISOString();
};
const exception = (e: ScheduledEvent, x: ScheduledEvent["exceptions"][number]) => ({ event_id: e.id, event_exception_id: x.id, scheduled_start_time: x.start, scheduled_end_time: x.end, is_canceled: x.is_canceled });

export const scheduledEvent = (w: World, e: ScheduledEvent, count = false) => ({
  id: e.id, guild_id: e.guild_id, name: e.name, description: e.description, channel_id: e.channel_id, creator_id: e.creator_id, ...(w.users.has(e.creator_id) ? { creator: wire.user(w.users.get(e.creator_id)!) } : {}),
  image: e.image, scheduled_start_time: e.start, scheduled_end_time: e.end, status: e.status, entity_type: e.entity_type, entity_id: e.status === 2 && e.channel_id ? w.stages.get(e.channel_id)?.id ?? null : null, recurrence_rule: e.recurrence_rule, privacy_level: 2,
  entity_metadata: e.location ? { location: e.location } : null, guild_scheduled_event_exceptions: e.exceptions.map((x) => exception(e, x)), ...(count ? { user_count: e.users.length } : {}),
});
export const eventsOf = (w: World, guild: ID) => [...w.events.values()].filter((e) => e.guild_id === guild && e.status < 3);
const emit = (w: World, t: string, e: ScheduledEvent) => w.emit({ t: `GUILD_SCHEDULED_EVENT_${t}`, guild_id: e.guild_id, ...(e.channel_id ? { channel_id: e.channel_id } : {}), d: scheduledEvent(w, e, t === "UPDATE") });

function rule(b: any): unknown {
  if (b == null) return null;
  if (![0, 1, 2, 3].includes(b.frequency)) throw invalidForm("recurrence_rule.frequency", "BASE_TYPE_CHOICES", "Value must be one of (0, 1, 2, 3).");
  return {
    start: time(b.start, "recurrence_rule.start"), end: b.end ? time(b.end, "recurrence_rule.end") : null, frequency: b.frequency, interval: b.interval ?? 1, by_weekday: b.by_weekday ?? null, by_n_weekday: b.by_n_weekday ?? null,
    by_month: b.by_month ?? null, by_month_day: b.by_month_day ?? null, by_year_day: b.by_year_day ?? null, count: b.count ?? null,
  };
}
/** Fills an event from a request, and checks that the result makes sense. */
function fill(w: World, actor: Actor, old: ScheduledEvent, b: Fields): ScheduledEvent {
  const e = { ...old };
  if (b.name !== undefined) e.name = str(b.name, "name", 1, 100);
  if (b.description !== undefined) e.description = b.description ? str(b.description, "description", 1, 1000) : null;
  if (b.entity_type != null) e.entity_type = int(b.entity_type, "entity_type", 1, 3);
  if (b.privacy_level !== undefined && b.privacy_level !== 2) throw invalidForm("privacy_level", "BASE_TYPE_CHOICES", "Value must be one of (2,).");
  if (b.scheduled_start_time !== undefined) {
    e.start = time(b.scheduled_start_time, "scheduled_start_time");
    if (Date.parse(e.start) < Date.now()) throw invalidForm("scheduled_start_time", "GUILD_SCHEDULED_EVENT_SCHEDULE_PAST", "Cannot schedule event in the past.");
  }
  if (b.scheduled_end_time !== undefined) e.end = b.scheduled_end_time === null ? null : time(b.scheduled_end_time, "scheduled_end_time");
  if (b.channel_id !== undefined) e.channel_id = b.channel_id === null ? null : String(b.channel_id);
  if (b.entity_metadata !== undefined) e.location = b.entity_metadata?.location ? str(b.entity_metadata.location, "entity_metadata.location", 1, 100) : null;
  if (b.recurrence_rule !== undefined) e.recurrence_rule = rule(b.recurrence_rule);
  if (b.image !== undefined) e.image = w.files.putImage("guild-events", e.id, b.image);
  if (b.status != null && b.status !== e.status) {
    if (!(e.status === 1 && (b.status === 2 || b.status === 4) || e.status === 2 && b.status === 3)) throw invalidForm("status", "GUILD_SCHEDULED_EVENT_INVALID_STATUS_TRANSITION", "Invalid Guild Scheduled Event Status Transition");
    e.status = b.status;
  }
  const must = (field: string) => invalidForm(field, "BASE_TYPE_REQUIRED", "This field is required");
  if (e.entity_type === 3) {
    if (e.channel_id) throw invalidForm("channel_id", "GUILD_SCHEDULED_EVENT_CHANNEL_NOT_ALLOWED", "Channel must be null for external events.");
    if (!e.location) throw must("entity_metadata.location");
    if (!e.end) throw must("scheduled_end_time");
  } else {
    e.location = null;
    if (!e.channel_id) throw must("channel_id");
    if (w.guildChannel(actor, e.channel_id, P.VIEW_CHANNEL).type !== (e.entity_type === 1 ? 13 : 2) || w.channels.get(e.channel_id)!.guild_id !== e.guild_id) throw invalidForm("channel_id", "CHANNEL_INVALID", "This channel does not fit the type of the event.");
  }
  if (e.end && Date.parse(e.end) <= Date.parse(e.start)) throw invalidForm("scheduled_end_time", "GUILD_SCHEDULED_EVENT_END_BEFORE_START", "Cannot schedule event to end before the start.");
  return e;
}

/** All events start by the clock. Discord's documentation says this only for places outside, but its app says it for voice events too. Voice events end when a person ends them. */
export function runEvents(w: World, now: number): void {
  for (const e of [...w.events.values()]) if (e.status < 3) {
    const status = e.entity_type === 3 && e.end && Date.parse(e.end) <= now ? 3 : Date.parse(e.start) <= now ? 2 : e.status;
    if (status !== e.status) { const done = { ...e, status }; w.events.set(e.id, done); emit(w, "UPDATE", done); }
  }
}
/** A stage starts for this event. */
export function startEvent(w: World, s: Stage): void {
  const e = w.events.get(s.guild_scheduled_event_id!);
  if (!e || e.channel_id !== s.channel_id || e.status > 2) throw unknown("Guild Scheduled Event", 10070);
  if (e.status === 1) { const next = { ...e, status: 2 }; w.events.set(e.id, next); emit(w, "UPDATE", next); }
}
export function endEvent(w: World, id: ID): void {
  const e = w.events.get(id);
  if (e?.status === 2) { const next = { ...e, status: 3 }; w.events.set(id, next); emit(w, "UPDATE", next); }
}
/** The channel of these events goes away: a plan is canceled, and an open event ends. */
export function endEventsOf(w: World, channel: ID): void {
  for (const e of [...w.events.values()]) if (e.channel_id === channel && e.status < 3) { const next = { ...e, status: e.status === 1 ? 4 : 3 }; w.events.set(e.id, next); emit(w, "UPDATE", next); }
}
/** A person presses "Interested". */
export function setInterest(w: World, user: ID, id: ID, on: boolean, exceptionId?: ID): void {
  const e = w.events.get(id);
  if (!e) throw unknown("Guild Scheduled Event", 10070);
  w.requireMember(e.guild_id, user);
  const old = exceptionId ? e.exception_users[exceptionId] ?? [] : e.users;
  if (exceptionId && !e.exceptions.some((x) => x.id === exceptionId)) throw unknown("Guild Scheduled Event Exception", 10106);
  if (old.includes(user) === on) return;
  const next = on ? [...old, user] : old.filter((u) => u !== user);
  w.events.set(id, exceptionId ? { ...e, exception_users: { ...e.exception_users, [exceptionId]: next } } : { ...e, users: next });
  w.emit({ t: `GUILD_SCHEDULED_EVENT_USER_${on ? "ADD" : "REMOVE"}`, guild_id: e.guild_id, d: { guild_scheduled_event_id: id, user_id: user, guild_id: e.guild_id, ...(exceptionId ? { guild_scheduled_event_exception_id: exceptionId } : {}) } });
}

export function scheduled(r: Router, { world: w, me, guildOf }: Kit): void {
  const base = "/guilds/:guild/scheduled-events", one = `${base}/:event`;
  const find = (c: C) => {
    const g = guildOf(c), e = w.events.get(c.req.param("event")!);
    if (e?.guild_id !== g.id || e.channel_id && !(w.permissions(me(c), g.id, w.channels.get(e.channel_id)) & P.VIEW_CHANNEL)) throw unknown("Guild Scheduled Event", 10070);
    return e;
  };
  const mine = (c: C) => {
    const e = find(c), perms = w.permissions(me(c), e.guild_id);
    if (!(perms & P.MANAGE_EVENTS) && !(e.creator_id === me(c) && perms & P.CREATE_EVENTS)) throw missingPermissions();
    return e;
  };
  const flat = (e: ScheduledEvent) => ({ ...e }) as Fields;
  r.get(base, (c) => { const g = guildOf(c); return json(eventsOf(w, g.id).filter((e) => !e.channel_id || w.permissions(me(c), g.id, w.channels.get(e.channel_id)) & P.VIEW_CHANNEL).map((e) => scheduledEvent(w, e, yes(c, "with_user_count")))); });
  r.get(one, (c) => json(scheduledEvent(w, find(c), yes(c, "with_user_count"))));
  r.post(base, (c) => {
    const g = guildOf(c), b = object(c.get("body"));
    if (!(w.permissions(me(c), g.id) & (P.CREATE_EVENTS | P.MANAGE_EVENTS))) throw missingPermissions();
    for (const k of ["name", "privacy_level", "entity_type", "scheduled_start_time"]) if (b[k] == null) throw invalidForm(k, "BASE_TYPE_REQUIRED", "This field is required");
    if (eventsOf(w, g.id).length >= 100) throw new ApiError(400, 30038, "Maximum number of guild scheduled events reached (100)");
    const e = fill(w, me(c), { id: newId(), guild_id: g.id, name: "", description: null, channel_id: null, creator_id: me(c) ?? g.owner_id, image: null, start: "", end: null, status: 1, entity_type: 3, location: null, recurrence_rule: null, exceptions: [], users: [], exception_users: {} }, { ...b, status: undefined });
    w.events.set(e.id, e);
    emit(w, "CREATE", e);
    w.writeAudit(g.id, me(c), 100, e.id, { changes: diff({}, flat(e), AUDITED) });
    return json(scheduledEvent(w, e));
  });
  r.patch(one, (c) => {
    const old = mine(c), b = object(c.get("body"));
    if (old.status > 2) throw new ApiError(400, 180000, "Cannot update a finished event");
    const e = fill(w, me(c), old, b);
    w.events.set(e.id, e);
    emit(w, "UPDATE", e);
    w.writeAudit(e.guild_id, me(c), 101, e.id, { changes: diff(flat(old), flat(e), AUDITED) });
    const open = [...w.stages.values()].find((s) => s.guild_scheduled_event_id === e.id);
    if (open && e.status > 2) endStage(w, open, me(c));
    return json(scheduledEvent(w, e));
  });
  r.delete(one, (c) => {
    const e = mine(c);
    w.events.delete(e.id);
    emit(w, "DELETE", e);
    w.writeAudit(e.guild_id, me(c), 102, e.id, { changes: [{ key: "name", old_value: e.name }] });
    return none();
  });

  // ---- Changes to one day of an event that repeats ----
  const saveException = (c: C, e: ScheduledEvent, x: ScheduledEvent["exceptions"][number] | null, id: ID, action: number) => {
    const next = { ...e, exceptions: [...e.exceptions.filter((y) => y.id !== id), ...(x ? [x] : [])] };
    w.events.set(e.id, next);
    emit(w, "UPDATE", next);
    w.writeAudit(e.guild_id, me(c), action, e.id, { options: { event_exception_id: id } });
    return x ? json(exception(e, x)) : none();
  };
  const times = (b: Fields, old: { start: string | null; end: string | null; is_canceled: boolean }) => ({
    start: b.scheduled_start_time === undefined ? old.start : b.scheduled_start_time && time(b.scheduled_start_time, "scheduled_start_time"), end: b.scheduled_end_time === undefined ? old.end : b.scheduled_end_time && time(b.scheduled_end_time, "scheduled_end_time"),
    is_canceled: b.is_canceled == null ? old.is_canceled : b.is_canceled === true,
  });
  r.post(`${one}/exceptions`, (c) => {
    const e = mine(c), b = object(c.get("body"));
    if (!e.recurrence_rule) throw new ApiError(400, 180003, "This event does not repeat");
    // The id of an exception is the time of the day that it changes.
    const id = String(BigInt(Date.parse(time(b.original_scheduled_start_time, "original_scheduled_start_time")) - EPOCH) << 22n);
    if (e.exceptions.some((x) => x.id === id)) throw invalidForm("original_scheduled_start_time", "ALREADY_EXISTS", "This day has an exception already.");
    return saveException(c, e, { id, ...times(b, { start: null, end: null, is_canceled: false }) }, id, 200);
  });
  const day = (c: C, e: ScheduledEvent, id = c.req.param("exception")!) => { const x = e.exceptions.find((x) => x.id === id); if (!x) throw unknown("Guild Scheduled Event Exception", 10106); return x; };
  r.patch(`${one}/exceptions/:exception`, (c) => { const e = mine(c), x = day(c, e); return saveException(c, e, { id: x.id, ...times(object(c.get("body")), x) }, x.id, 201); });
  r.delete(`${one}/exceptions/:exception`, (c) => { const e = mine(c); return saveException(c, e, null, day(c, e).id, 202); });

  // ---- Who is interested ----
  r.get(`${one}/users/counts`, (c) => {
    const e = find(c), ids = (c.req.queries("guild_scheduled_event_exception_ids") ?? []).flatMap((x) => x.split(","));
    return json({ guild_scheduled_event_count: e.users.length, guild_scheduled_event_exception_counts: Object.fromEntries(ids.map((id) => [id, e.exception_users[id]?.length ?? 0])) });
  });
  const people = (c: C, e: ScheduledEvent, ids: ID[], exceptionId: ID | null) => {
    const before = idOf(c, "before"), after = idOf(c, "after"), n = limitOf(c, 100, 100);
    const all = ids.filter((u) => w.users.has(u) && (!before || BigInt(u) < BigInt(before)) && (!after || BigInt(u) > BigInt(after))).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
    return json((before && !after ? all.slice(-n) : all.slice(0, n)).map((u) => {
      const m = yes(c, "with_member") && w.member(e.guild_id, u);
      return { guild_scheduled_event_id: e.id, ...(exceptionId ? { guild_scheduled_event_exception_id: exceptionId } : {}), user_id: u, user: wire.user(w.users.get(u)!), response: 1, ...(m ? { member: wire.member(w, m) } : {}) };
    }));
  };
  r.get(`${one}/users`, (c) => { const e = find(c); return people(c, e, e.users, null); });
  r.get(`${one}/:exception/users`, (c) => { const e = find(c), x = day(c, e); return people(c, e, e.exception_users[x.id] ?? [], x.id); });
}
