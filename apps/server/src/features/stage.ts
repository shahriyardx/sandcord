// Stage channels: a few people speak and all others listen.
import { newId, readTime } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, json, type Kit, none, object, type Router } from "../rest.ts";
import { ApiError, type ID, type Stage, type VoiceState } from "../types.ts";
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
import { endEvent, startEvent } from "./scheduled.ts";

/** A stage closes when it has had no speaker for this long. */
const QUIET = 5 * 60_000;
const MODERATOR = P.MANAGE_CHANNELS | P.MUTE_MEMBERS | P.MOVE_MEMBERS;
export const stage = ({ quiet_since: _, ...s }: Stage) => ({ ...s, discoverable_disabled: true });

export const speaks = (v: VoiceState) => !v.suppress && !v.request_to_speak;
const speakers = (w: World, channel: ID) =>
  [...w.voice.values()].some((v) => v.channel_id === channel && speaks(v));
const note = (w: World, s: Stage, who: ID, type: number, content = "") => {
  w.post(w.channels.get(s.channel_id)!, who, { type, content });
};

export function endStage(w: World, s: Stage, actor: Actor, gone = false): void {
  w.stages.delete(s.channel_id);
  w.emit({
    t: "STAGE_INSTANCE_DELETE",
    guild_id: s.guild_id,
    channel_id: s.channel_id,
    d: stage(s),
  });
  if (!gone) {
    note(w, s, actor ?? w.guilds.get(s.guild_id)!.owner_id, 28, s.topic);
  }
  if (s.guild_scheduled_event_id) {
    endEvent(w, s.guild_scheduled_event_id);
  }
}
export function endStages(w: World, now: number): void {
  for (const s of [...w.stages.values()]) {
    if (speakers(w, s.channel_id)) {
      s.quiet_since = null;
    } else if (s.quiet_since === null) {
      s.quiet_since = Math.min(now, Date.now());
    } else if (now - s.quiet_since >= QUIET) {
      endStage(w, s, null);
    }
  }
}

/** Gives or takes the right to speak, or asks for it. */
export function stageRights(
  w: World,
  actor: Actor,
  guild: ID,
  user: ID,
  b: Record<string, any>,
): void {
  w.guild(actor, guild);
  const v = w.voice.get(`${guild}:${user}`);
  const self = actor === user;
  if (!v) {
    throw unknown("Voice State", 10065);
  }
  const c = w.channels.get(v.channel_id)!;
  const perms = w.permissions(actor, guild, c);
  const next: VoiceState = { ...v };
  if (c.type !== 13 || (b.channel_id != null && String(b.channel_id) !== c.id)) {
    throw new ApiError(400, 50024, "Cannot execute action on this channel type");
  }
  if (!self && !(perms & P.MUTE_MEMBERS)) {
    throw missingPermissions();
  }
  if (b.suppress != null) {
    if (!b.suppress && !(perms & P.MUTE_MEMBERS)) {
      throw missingPermissions();
    }
    next.suppress = b.suppress === true;
    // Not suppressed and with a time = invited to speak. The person says yes by clearing the time. A bot speaks at once.
    next.request_to_speak =
      !next.suppress && !self && !w.users.get(user)!.bot ? new Date().toISOString() : null;
  }
  if (self && b.request_to_speak_timestamp !== undefined) {
    if (b.request_to_speak_timestamp !== null) {
      if (!(perms & P.REQUEST_TO_SPEAK)) {
        throw missingPermissions();
      }
      const t = readTime(b.request_to_speak_timestamp);
      if (Number.isNaN(t)) {
        throw invalidForm(
          "request_to_speak_timestamp",
          "DATE_TIME_TYPE_PARSE",
          "Could not parse the time. Should be ISO8601.",
        );
      }
      next.request_to_speak = new Date(t).toISOString();
    } else {
      next.request_to_speak = null;
    }
  }
  w.saveVoice(next);
  const s = w.stages.get(c.id);
  if (s && !speaks(v) && speaks(next)) {
    s.quiet_since = null;
    note(w, s, user, 29);
  }
}

export function stages(r: Router, { world: w, me }: Kit): void {
  const place = (c: C, id: unknown, perm = MODERATOR) => {
    const ch = w.guildChannel(me(c), String(id), perm);
    if (ch.type !== 13) {
      throw new ApiError(400, 50024, "Cannot execute action on this channel type");
    }
    return ch;
  };
  const find = (c: C, perm = MODERATOR) => {
    const s = w.stages.get(place(c, c.req.param("channel"), perm).id);
    if (!s) {
      throw unknown("Stage Instance", 10067);
    }
    return s;
  };
  const who = (c: C, s: Stage) => me(c) ?? w.guilds.get(s.guild_id)!.owner_id;
  r.post("/stage-instances", (c) => {
    const b = object(c.get("body"));
    const ch = place(c, b.channel_id);
    const topic = str(b.topic, "topic", 1, 120);
    const privacy_level = b.privacy_level == null ? 2 : int(b.privacy_level, "privacy_level", 1, 2);
    if (w.stages.has(ch.id)) {
      throw new ApiError(400, 150006, "The Stage is already open");
    }
    if (b.send_start_notification) {
      w.guildChannel(me(c), ch.id, P.MENTION_EVERYONE);
    }
    const s: Stage = {
      id: newId(),
      guild_id: ch.guild_id,
      channel_id: ch.id,
      topic,
      privacy_level,
      guild_scheduled_event_id: b.guild_scheduled_event_id
        ? String(b.guild_scheduled_event_id)
        : null,
      quiet_since: Date.now(),
    };
    if (s.guild_scheduled_event_id) {
      startEvent(w, s);
    }
    w.stages.set(ch.id, s);
    w.emit({ t: "STAGE_INSTANCE_CREATE", guild_id: s.guild_id, channel_id: ch.id, d: stage(s) });
    note(w, s, who(c, s), 27, topic);
    if (b.send_start_notification) {
      w.post(w.channels.get(ch.id)!, who(c, s), {
        content: `@everyone ${topic}`,
        mention_everyone: true,
      });
    }
    w.writeAudit(s.guild_id, me(c), 83, s.id, {
      changes: [
        { key: "topic", new_value: topic },
        { key: "privacy_level", new_value: privacy_level },
      ],
      options: { channel_id: ch.id },
    });
    return json(stage(s));
  });
  r.get("/stage-instances/:channel", (c) => json(stage(find(c, 0n))));
  r.patch("/stage-instances/:channel", (c) => {
    const old = find(c);
    const b = object(c.get("body"));
    const s: Stage = {
      ...old,
      ...(b.topic !== undefined ? { topic: str(b.topic, "topic", 1, 120) } : {}),
      ...(b.privacy_level != null
        ? { privacy_level: int(b.privacy_level, "privacy_level", 1, 2) }
        : {}),
    };
    w.stages.set(s.channel_id, s);
    w.emit({
      t: "STAGE_INSTANCE_UPDATE",
      guild_id: s.guild_id,
      channel_id: s.channel_id,
      d: stage(s),
    });
    if (s.topic !== old.topic) {
      note(w, s, who(c, s), 31, s.topic);
    }
    w.writeAudit(s.guild_id, me(c), 84, s.id, {
      changes: diff(old, s, ["topic", "privacy_level"]),
      options: { channel_id: s.channel_id },
    });
    return json(stage(s));
  });
  r.delete("/stage-instances/:channel", (c) => {
    const s = find(c);
    endStage(w, s, me(c));
    w.writeAudit(s.guild_id, me(c), 85, s.id, {
      changes: [{ key: "topic", old_value: s.topic }],
      options: { channel_id: s.channel_id },
    });
    return none();
  });
  r.patch("/guilds/:guild/voice-states/:user", (c) => {
    const g = c.req.param("guild");
    const user = c.req.param("user");
    stageRights(w, me(c), g, user === "@me" ? (me(c) ?? "") : user, object(c.get("body")));
    return none();
  });
}
