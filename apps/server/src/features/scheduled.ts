// Events that a server plans: a party, a talk, a game night.
import { newId, readTime } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, idOf, json, type Kit, limitOf, none, object, type Router, yes } from "../rest.ts";
import { ApiError, type ID, type Repeat, type ScheduledEvent, type Stage } from "../types.ts";
import * as wire from "../wire.ts";
import {
  type Actor,
  diff,
  int,
  invalidForm,
  missingPermissions,
  str,
  unknown,
  type World,
} from "../world.ts";
import { endStage } from "./stage.ts";

type Fields = Record<string, any>;
const AUDITED = [
  "name",
  "description",
  "channel_id",
  "status",
  "entity_type",
  "location",
  "image",
  "scheduled_start_time",
  "scheduled_end_time",
];
const EPOCH = 1420070400000;

const time = (v: unknown, field: string): string => {
  const t = readTime(v);
  if (Number.isNaN(t)) {
    throw invalidForm(
      field,
      "DATE_TIME_TYPE_PARSE",
      `Could not parse ${JSON.stringify(v)}. Should be ISO8601.`,
    );
  }
  return new Date(t).toISOString();
};
const exception = (e: ScheduledEvent, x: ScheduledEvent["exceptions"][number]) => ({
  event_id: e.id,
  event_exception_id: x.id,
  scheduled_start_time: x.start,
  scheduled_end_time: x.end,
  is_canceled: x.is_canceled,
});

export const scheduledEvent = (w: World, e: ScheduledEvent, count = false) => ({
  id: e.id,
  guild_id: e.guild_id,
  name: e.name,
  description: e.description,
  channel_id: e.channel_id,
  creator_id: e.creator_id,
  ...(w.users.has(e.creator_id) ? { creator: wire.user(w.users.get(e.creator_id)!) } : {}),
  image: e.image,
  scheduled_start_time: e.start,
  scheduled_end_time: e.end,
  status: e.status,
  entity_type: e.entity_type,
  entity_id: e.status === 2 && e.channel_id ? (w.stages.get(e.channel_id)?.id ?? null) : null,
  recurrence_rule: e.recurrence_rule,
  privacy_level: 2,
  entity_metadata: e.location ? { location: e.location } : null,
  guild_scheduled_event_exceptions: e.exceptions.map((x) => exception(e, x)),
  ...(count ? { user_count: e.users.length } : {}),
});
export const eventsOf = (w: World, guild: ID) =>
  [...w.events.values()].filter((e) => e.guild_id === guild && e.status < 3);
const emit = (w: World, t: string, e: ScheduledEvent) =>
  w.emit({
    t: `GUILD_SCHEDULED_EVENT_${t}`,
    guild_id: e.guild_id,
    ...(e.channel_id ? { channel_id: e.channel_id } : {}),
    d: scheduledEvent(w, e, t === "UPDATE"),
  });

/** The groups of days that Discord takes for an event that comes each day. */
const DAY_SETS = ["0,1,2,3,4", "1,2,3,4,5", "0,1,2,3,6", "4,5", "5,6", "0,6"];
function rule(b: any): Repeat | null {
  if (b == null) {
    return null;
  }
  const wrong = (field: string, text: string) =>
    invalidForm(`recurrence_rule.${field}`, "GUILD_SCHEDULED_EVENT_INVALID_RECURRENCE_RULE", text);
  const f = b.frequency;
  if (![0, 1, 2, 3].includes(f)) {
    throw invalidForm(
      "recurrence_rule.frequency",
      "BASE_TYPE_CHOICES",
      "Value must be one of (0, 1, 2, 3).",
    );
  }
  for (const k of ["count", "end", "by_year_day"]) {
    if (b[k] != null) {
      throw wrong(k, "This field cannot be set.");
    }
  }
  const interval = b.interval ?? 1;
  const one = (k: string, low: number, high: number): number[] | null => {
    if (b[k] == null) {
      return null;
    }
    if (
      !Array.isArray(b[k]) ||
      !b[k].length ||
      !b[k].every(
        (n: unknown) => Number.isInteger(n) && (n as number) >= low && (n as number) <= high,
      )
    ) {
      throw wrong(k, `Must be a list of numbers from ${low} to ${high}.`);
    }
    return b[k];
  };
  if (interval !== 1 && !(f === 2 && interval === 2)) {
    throw wrong("interval", "Must be 1, or 2 for a weekly event.");
  }
  const days = one("by_weekday", 0, 6);
  const month = one("by_month", 1, 12);
  const date = one("by_month_day", 1, 31);
  const nth = b.by_n_weekday ?? null;
  if (
    days &&
    (f < 2 ||
      (f === 2 && days.length !== 1) ||
      (f === 3 && !DAY_SETS.includes([...days].sort().join())))
  ) {
    throw wrong("by_weekday", "This set of days cannot be used here.");
  }
  if (
    nth &&
    (f !== 1 ||
      !Array.isArray(nth) ||
      nth.length !== 1 ||
      !Number.isInteger(nth[0]?.n) ||
      nth[0].n < 1 ||
      nth[0].n > 5 ||
      !Number.isInteger(nth[0].day) ||
      nth[0].day < 0 ||
      nth[0].day > 6)
  ) {
    throw wrong("by_n_weekday", "Needs one day, and works for a monthly event only.");
  }
  if ((month || date) && (f !== 0 || month?.length !== 1 || date?.length !== 1)) {
    throw wrong("by_month", "Needs one month and one day, and works for a yearly event only.");
  }
  return {
    start: time(b.start, "recurrence_rule.start"),
    end: null,
    frequency: f,
    interval,
    by_weekday: days,
    by_n_weekday: nth && [{ n: nth[0].n, day: nth[0].day }],
    by_month: month,
    by_month_day: date,
    by_year_day: null,
    count: null,
  };
}
const DAY = 86400_000;
const iso = (t: number) => new Date(t).toISOString();
const dayOf = (n: number) => (n + 3) % 7;
const weekOf = (n: number) => Math.floor((n + 3) / 7); // Day 0 is Thursday, 1 January 1970.
/** The first time after `after` that the rule allows. */
function following(r: Repeat, after: number): number | null {
  const start = Date.parse(r.start);
  const first = Math.floor(start / DAY);
  const began = new Date(start);
  const fits = (n: number): boolean => {
    const d = new Date(n * DAY);
    const date = d.getUTCDate();
    if (r.frequency === 3) {
      return !r.by_weekday || r.by_weekday.includes(dayOf(n));
    }
    if (r.frequency === 2) {
      return (
        dayOf(n) === (r.by_weekday?.[0] ?? dayOf(first)) &&
        (weekOf(n) - weekOf(first)) % r.interval === 0
      );
    }
    if (r.frequency === 1) {
      return r.by_n_weekday?.[0]
        ? dayOf(n) === r.by_n_weekday[0].day && Math.ceil(date / 7) === r.by_n_weekday[0].n
        : date === began.getUTCDate();
    }
    return (
      d.getUTCMonth() + 1 === (r.by_month?.[0] ?? began.getUTCMonth() + 1) &&
      date === (r.by_month_day?.[0] ?? began.getUTCDate())
    );
  };
  // Nine years, because 29 February can be eight years away.
  for (let n = Math.max(first, Math.floor(after / DAY)), left = 9 * 366; left > 0; n++, left--) {
    const t = n * DAY + (start % DAY);
    if (t > after && t >= start && fits(n)) {
      return t;
    }
  }
  return null;
}
/** The id of one round is its time. */
const roundId = (t: number): ID => String(BigInt(t - EPOCH) << 22n);
/** Puts the event on a round, with the changes that a person made for that day. */
function place(e: ScheduledEvent, round: { start: string; end: string | null }): ScheduledEvent {
  const x = e.exceptions.find((y) => y.id === roundId(Date.parse(round.start)));
  return { ...e, round, start: x?.start ?? round.start, end: x?.end ?? round.end };
}
/** An event that ended. One that repeats waits for its next round, with the same id. Discord does not say in its documentation what a bot sees here: we send one update with the new time. */
function finished(e: ScheduledEvent, now = Date.now()): ScheduledEvent {
  const r = e.recurrence_rule;
  const { start, end } = e.round ?? e;
  const length = end ? Date.parse(end) - Date.parse(start) : null;
  let t: number | null = r && Math.max(Date.parse(start), now);
  do {
    t = r && t !== null ? following(r, t) : null;
  } while (t !== null && e.exceptions.find((x) => x.id === roundId(t!))?.is_canceled);
  return t === null
    ? { ...e, status: 3 }
    : place({ ...e, status: 1 }, { start: iso(t), end: length === null ? null : iso(t + length) });
}
/** Fills an event from a request, and checks that the result makes sense. */
function fill(w: World, actor: Actor, old: ScheduledEvent, b: Fields): ScheduledEvent {
  const e = { ...old };
  if (b.name !== undefined) {
    e.name = str(b.name, "name", 1, 100);
  }
  if (b.description !== undefined) {
    e.description = b.description ? str(b.description, "description", 1, 1000) : null;
  }
  if (b.entity_type != null) {
    e.entity_type = int(b.entity_type, "entity_type", 1, 3);
  }
  if (b.privacy_level !== undefined && b.privacy_level !== 2) {
    throw invalidForm(
      "privacy_level",
      "GUILD_SCHEDULED_EVENT_INVALID_PRIVACY_LEVEL",
      "Invalid privacy level for event.",
    );
  }
  if (b.scheduled_start_time !== undefined) {
    e.start = time(b.scheduled_start_time, "scheduled_start_time");
    if (Date.parse(e.start) < Date.now()) {
      throw invalidForm(
        "scheduled_start_time",
        "GUILD_SCHEDULED_EVENT_SCHEDULE_PAST",
        "Cannot schedule event in the past.",
      );
    }
  }
  if (b.scheduled_end_time !== undefined) {
    e.end = b.scheduled_end_time === null ? null : time(b.scheduled_end_time, "scheduled_end_time");
  }
  if (b.channel_id !== undefined) {
    e.channel_id = b.channel_id === null ? null : String(b.channel_id);
  }
  if (b.entity_metadata !== undefined) {
    e.location = b.entity_metadata?.location
      ? str(b.entity_metadata.location, "entity_metadata.location", 1, 100)
      : null;
  }
  if (b.scheduled_start_time !== undefined || b.scheduled_end_time !== undefined) {
    delete e.round;
  }
  if (b.recurrence_rule !== undefined) {
    e.recurrence_rule = rule(b.recurrence_rule);
    if (JSON.stringify(e.recurrence_rule) !== JSON.stringify(old.recurrence_rule)) {
      e.exceptions = []; // They name days of the old rule.
    }
  }
  if (b.image !== undefined) {
    e.image = w.files.putImage("guild-events", e.id, b.image);
  }
  if (b.status != null && b.status !== e.status) {
    if (
      !(
        (e.status === 1 && (b.status === 2 || b.status === 4)) ||
        (e.status === 2 && b.status === 3)
      )
    ) {
      throw b.status === 3
        ? invalidForm(
            "status",
            "GUILD_SCHEDULED_EVENT_INVALID_COMPLETE",
            "Cannot complete a non-active event.",
          )
        : invalidForm(
            "status",
            "GUILD_SCHEDULED_EVENT_INVALID_STATUS_TRANSITION",
            "Invalid Guild Scheduled Event Status Transition",
          );
    }
    e.status = b.status;
  }
  const must = (field: string) =>
    invalidForm(field, "BASE_TYPE_REQUIRED", "This field is required");
  if (e.entity_type === 3) {
    if (e.channel_id) {
      throw invalidForm(
        "channel_id",
        "GUILD_SCHEDULED_EVENT_CHANNEL_NOT_ALLOWED",
        "Channel must be null for external events.",
      );
    }
    if (!e.location) {
      throw must(b.entity_metadata ? "entity_metadata.location" : "entity_metadata");
    }
    if (!e.end) {
      throw invalidForm(
        "scheduled_end_time",
        "GUILD_SCHEDULED_EVENT_END_REQUIRED",
        "An end time is required for external events.",
      );
    }
  } else {
    e.location = null;
    const wrong = invalidForm(
      "channel_id",
      "GUILD_SCHEDULED_EVENT_INVALID_CHANNEL_TYPE",
      "Invalid channel type for event.",
    );
    if (!e.channel_id) {
      throw wrong;
    }
    if (
      w.guildChannel(actor, e.channel_id, P.VIEW_CHANNEL).type !== (e.entity_type === 1 ? 13 : 2) ||
      w.channels.get(e.channel_id)!.guild_id !== e.guild_id
    ) {
      throw wrong;
    }
  }
  if (e.end && Date.parse(e.end) <= Date.parse(e.start)) {
    throw invalidForm(
      "scheduled_end_time",
      "GUILD_SCHEDULED_EVENT_SCHEDULE_END_BEFORE_START",
      "Cannot schedule event to end before starting.",
    );
  }
  return e;
}

const save = (w: World, e: ScheduledEvent) => {
  w.events.set(e.id, e);
  emit(w, "UPDATE", e);
  return e;
};
/** An event in a channel ends when nobody was there for this long. */
const QUIET = 5 * 60_000;
/** All events start by the clock. Discord's documentation says this only for places outside, but its app says it for voice events too. */
export function runEvents(w: World, now: number): void {
  for (let e of [...w.events.values()]) {
    if (e.status < 3) {
      if (e.status === 1 && Date.parse(e.start) <= now) {
        e = save(w, { ...e, status: 2 });
      }
      if (e.status !== 2) {
        continue;
      }
      if (e.entity_type === 3) {
        if (e.end && Date.parse(e.end) <= now) {
          save(w, finished(e, now));
        }
        continue;
      }
      if ([...w.stages.values()].some((s) => s.guild_scheduled_event_id === e.id)) {
        continue; // The stage ends it.
      }
      const since = w.quietEvents.get(e.id);
      if ([...w.voice.values()].some((v) => v.channel_id === e.channel_id)) {
        w.quietEvents.delete(e.id);
      } else if (since === undefined) {
        w.quietEvents.set(e.id, Math.min(now, Date.now()));
      } else if (now - since >= QUIET) {
        w.quietEvents.delete(e.id);
        save(w, finished(e, now));
      }
    }
  }
}
/** A stage starts for this event. */
export function startEvent(w: World, s: Stage): void {
  const e = w.events.get(s.guild_scheduled_event_id!);
  if (e && e.entity_type !== 1) {
    throw new ApiError(
      400,
      50091,
      "The entity type of the event is different from the entity you are trying to start the event for",
    );
  }
  if (!e || e.channel_id !== s.channel_id || e.status > 2) {
    throw unknown("Guild Scheduled Event", 10070);
  }
  if (e.status === 1) {
    save(w, { ...e, status: 2 });
  }
}
export function endEvent(w: World, id: ID): void {
  const e = w.events.get(id);
  if (e?.status === 2) {
    save(w, finished(e));
  }
}
/** The channel of these events goes away: a plan is canceled, and an open event ends. */
export function endEventsOf(w: World, channel: ID): void {
  for (const e of [...w.events.values()]) {
    if (e.channel_id === channel && e.status < 3) {
      save(w, { ...e, status: e.status === 1 ? 4 : 3 });
    }
  }
}
/** A person presses "Interested". */
export function setInterest(w: World, user: ID, id: ID, on: boolean, exceptionId?: ID): void {
  const e = w.events.get(id);
  if (!e) {
    throw unknown("Guild Scheduled Event", 10070);
  }
  w.requireMember(e.guild_id, user);
  const old = exceptionId ? (e.exception_users[exceptionId] ?? []) : e.users;
  if (exceptionId && !e.exceptions.some((x) => x.id === exceptionId)) {
    throw unknown("Guild Scheduled Event Exception", 10106);
  }
  if (old.includes(user) === on) {
    return;
  }
  const next = on ? [...old, user] : old.filter((u) => u !== user);
  w.events.set(
    id,
    exceptionId
      ? { ...e, exception_users: { ...e.exception_users, [exceptionId]: next } }
      : { ...e, users: next },
  );
  w.emit({
    t: `GUILD_SCHEDULED_EVENT_USER_${on ? "ADD" : "REMOVE"}`,
    guild_id: e.guild_id,
    d: {
      guild_scheduled_event_id: id,
      user_id: user,
      guild_id: e.guild_id,
      ...(exceptionId ? { guild_scheduled_event_exception_id: exceptionId } : {}),
    },
  });
}

export function scheduled(r: Router, { world: w, me, guildOf }: Kit): void {
  const base = "/guilds/:guild/scheduled-events";
  const one = `${base}/:event`;
  const find = (c: C) => {
    const g = guildOf(c);
    const e = w.events.get(c.req.param("event")!);
    if (
      e?.guild_id !== g.id ||
      (e.channel_id && !(w.permissions(me(c), g.id, w.channels.get(e.channel_id)) & P.VIEW_CHANNEL))
    ) {
      throw unknown("Guild Scheduled Event", 10070);
    }
    return e;
  };
  const mine = (c: C) => {
    const e = find(c);
    const perms = w.permissions(me(c), e.guild_id);
    if (!(perms & P.MANAGE_EVENTS) && !(e.creator_id === me(c) && perms & P.CREATE_EVENTS)) {
      throw missingPermissions();
    }
    return e;
  };
  const flat = (e: ScheduledEvent) =>
    ({ ...e, scheduled_start_time: e.start, scheduled_end_time: e.end }) as Fields;
  r.get(base, (c) => {
    const g = guildOf(c);
    return json(
      eventsOf(w, g.id)
        .filter(
          (e) =>
            !e.channel_id ||
            w.permissions(me(c), g.id, w.channels.get(e.channel_id)) & P.VIEW_CHANNEL,
        )
        .map((e) => scheduledEvent(w, e, yes(c, "with_user_count"))),
    );
  });
  r.get(one, (c) => json(scheduledEvent(w, find(c), yes(c, "with_user_count"))));
  r.post(base, (c) => {
    const g = guildOf(c);
    const b = object(c.get("body"));
    if (!(w.permissions(me(c), g.id) & (P.CREATE_EVENTS | P.MANAGE_EVENTS))) {
      throw missingPermissions();
    }
    if (b.entity_type == null) {
      throw new ApiError(400, 50035, "Invalid Form Body", {
        _errors: [
          {
            code: "TAG_FIELD_MISSING",
            message: 'Field "entity_type" is required to determine the model type.',
          },
        ],
      });
    }
    for (const k of ["name", "privacy_level", "entity_type", "scheduled_start_time"]) {
      if (b[k] == null) {
        throw invalidForm(k, "BASE_TYPE_REQUIRED", "This field is required");
      }
    }
    if (eventsOf(w, g.id).length >= 100) {
      throw new ApiError(400, 30038, "Maximum number of guild scheduled events reached (100)");
    }
    const e = fill(
      w,
      me(c),
      {
        id: newId(),
        guild_id: g.id,
        name: "",
        description: null,
        channel_id: null,
        creator_id: me(c) ?? g.owner_id,
        image: null,
        start: "",
        end: null,
        status: 1,
        entity_type: 3,
        location: null,
        recurrence_rule: null,
        exceptions: [],
        users: [],
        exception_users: {},
      },
      { ...b, status: undefined },
    );
    w.events.set(e.id, e);
    emit(w, "CREATE", e);
    w.writeAudit(g.id, me(c), 100, e.id, { changes: diff({}, flat(e), AUDITED) });
    return json(scheduledEvent(w, e));
  });
  r.patch(one, (c) => {
    const old = mine(c);
    const b = object(c.get("body"));
    if (old.status > 2) {
      throw new ApiError(400, 180000, "Cannot update a finished event");
    }
    const filled = fill(w, me(c), old, b);
    const e = save(w, filled.status === 3 ? finished(filled) : filled);
    w.quietEvents.delete(e.id);
    w.writeAudit(e.guild_id, me(c), 101, e.id, { changes: diff(flat(old), flat(e), AUDITED) });
    const open = [...w.stages.values()].find((s) => s.guild_scheduled_event_id === e.id);
    if (open && filled.status > 2) {
      endStage(w, open, me(c));
    }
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
  const saveException = (
    c: C,
    e: ScheduledEvent,
    x: ScheduledEvent["exceptions"][number] | null,
    id: ID,
    action: number,
  ) => {
    const next = {
      ...e,
      exceptions: [...e.exceptions.filter((y) => y.id !== id), ...(x ? [x] : [])],
    };
    const round = e.round ?? { start: e.start, end: e.end };
    // The change can be for the round that comes next.
    save(
      w,
      e.status !== 1 || id !== roundId(Date.parse(round.start))
        ? next
        : x?.is_canceled
          ? finished(next, 0)
          : place(next, round),
    );
    w.writeAudit(e.guild_id, me(c), action, e.id, { options: { event_exception_id: id } });
    return x ? json(exception(e, x)) : none();
  };
  const times = (
    b: Fields,
    old: { start: string | null; end: string | null; is_canceled: boolean },
  ) => ({
    start:
      b.scheduled_start_time === undefined
        ? old.start
        : b.scheduled_start_time && time(b.scheduled_start_time, "scheduled_start_time"),
    end:
      b.scheduled_end_time === undefined
        ? old.end
        : b.scheduled_end_time && time(b.scheduled_end_time, "scheduled_end_time"),
    is_canceled: b.is_canceled == null ? old.is_canceled : b.is_canceled === true,
  });
  r.post(`${one}/exceptions`, (c) => {
    const e = mine(c);
    const b = object(c.get("body"));
    if (!e.recurrence_rule) {
      throw new ApiError(400, 180003, "This event does not repeat");
    }
    // The id of an exception is the time of the day that it changes.
    const id = roundId(
      Date.parse(time(b.original_scheduled_start_time, "original_scheduled_start_time")),
    );
    if (e.exceptions.some((x) => x.id === id)) {
      throw invalidForm(
        "original_scheduled_start_time",
        "ALREADY_EXISTS",
        "This day has an exception already.",
      );
    }
    return saveException(
      c,
      e,
      { id, ...times(b, { start: null, end: null, is_canceled: false }) },
      id,
      200,
    );
  });
  const day = (c: C, e: ScheduledEvent, id = c.req.param("exception")!) => {
    const x = e.exceptions.find((x) => x.id === id);
    if (!x) {
      throw unknown("Guild Scheduled Event Exception", 10106);
    }
    return x;
  };
  r.patch(`${one}/exceptions/:exception`, (c) => {
    const e = mine(c);
    const x = day(c, e);
    return saveException(c, e, { id: x.id, ...times(object(c.get("body")), x) }, x.id, 201);
  });
  r.delete(`${one}/exceptions/:exception`, (c) => {
    const e = mine(c);
    return saveException(c, e, null, day(c, e).id, 202);
  });

  // ---- Who is interested ----
  r.get(`${one}/users/counts`, (c) => {
    const e = find(c);
    const ids = (c.req.queries("guild_scheduled_event_exception_ids") ?? []).flatMap((x) =>
      x.split(","),
    );
    return json({
      guild_scheduled_event_count: e.users.length,
      guild_scheduled_event_exception_counts: Object.fromEntries(
        ids.map((id) => [id, e.exception_users[id]?.length ?? 0]),
      ),
    });
  });
  const people = (c: C, e: ScheduledEvent, ids: ID[], exceptionId: ID | null) => {
    const before = idOf(c, "before");
    const after = idOf(c, "after");
    const n = limitOf(c, 100, 100);
    const all = ids
      .filter(
        (u) =>
          w.users.has(u) &&
          (!before || BigInt(u) < BigInt(before)) &&
          (!after || BigInt(u) > BigInt(after)),
      )
      .sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
    return json(
      (before && !after ? all.slice(-n) : all.slice(0, n)).map((u) => {
        const m = yes(c, "with_member") && w.member(e.guild_id, u);
        return {
          guild_scheduled_event_id: e.id,
          ...(exceptionId ? { guild_scheduled_event_exception_id: exceptionId } : {}),
          user_id: u,
          user: wire.user(w.users.get(u)!),
          response: 1,
          ...(m ? { member: wire.member(w, m) } : {}),
        };
      }),
    );
  };
  r.get(`${one}/users`, (c) => {
    const e = find(c);
    return people(c, e, e.users, null);
  });
  r.get(`${one}/:exception/users`, (c) => {
    const e = find(c);
    const x = day(c, e);
    return people(c, e, e.exception_users[x.id] ?? [], x.id);
  });
}
