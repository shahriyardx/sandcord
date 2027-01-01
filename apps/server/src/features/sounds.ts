// The soundboard: short sounds that people play in a voice channel.
import { newId } from "../ids.ts";
import { P } from "../permissions.ts";
import { type C, json, type Kit, none, object, type Router } from "../rest.ts";
import { ApiError, type ID, type SoundboardSound } from "../types.ts";
import * as wire from "../wire.ts";
import {
  type Actor,
  diff,
  invalidForm,
  missingPermissions,
  str,
  unknown,
  type World,
} from "../world.ts";
import { mayCreate, mayManage } from "./expressions.ts";

type Fields = Record<string, any>;
/** Our own beeps: a name, an emoji and the notes. Everybody can use them. */
const STANDARD: [string, string, number[]][] = [
  ["beep", "🔔", [880]],
  ["up", "📈", [440, 554, 659, 880]],
  ["down", "📉", [880, 659, 554, 440]],
  ["win", "🎉", [523, 659, 784, 1047, 784, 1047]],
  ["buzz", "🐝", [110, 116, 110]],
];
export const standardSounds = STANDARD.map(([name, emoji_name], i) => ({
  name,
  sound_id: String(i + 1),
  volume: 1,
  emoji_id: null,
  emoji_name,
  available: true,
}));

/** Makes the sound file of a beep. ponytail: WAV, not MP3 as on Discord, because that needs no encoder. */
export function standardSound(id: string): Response | null {
  const notes = STANDARD[Number(id) - 1]?.[2];
  if (!notes) {
    return null;
  }
  const rate = 24000;
  const each = rate * 0.12;
  const wav = Buffer.alloc(44 + notes.length * each * 2);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < notes.length * each; i++) {
    wav.writeInt16LE(
      Math.sin((2 * Math.PI * notes[Math.floor(i / each)]! * i) / rate) *
        9000 *
        (1 - (i % each) / each),
      44 + i * 2,
    );
  }
  return new Response(wav, {
    headers: { "content-type": "audio/wav", "cache-control": "max-age=86400" },
  });
}

export const guildSound = (w: World, x: SoundboardSound, withUser = false) => ({
  name: x.name,
  sound_id: x.id,
  volume: x.volume,
  emoji_id: x.emoji_id,
  emoji_name: x.emoji_name,
  guild_id: x.guild_id,
  available: true,
  ...(withUser && w.users.has(x.user_id) ? { user: wire.user(w.users.get(x.user_id)!) } : {}),
});
export const soundsOf = (w: World, guild: ID) =>
  [...w.sounds.values()].filter((x) => x.guild_id === guild);

/** Plays a sound or shows an emoji in the voice channel that the person is in. */
export function voiceEffect(
  w: World,
  actor: ID,
  channelId: ID,
  what: { sound?: ID; from?: ID; emoji?: string },
): void {
  const c = w.guildChannel(actor, channelId, P.CONNECT);
  const v = w.voice.get(`${c.guild_id}:${actor}`);
  const perms = w.permissions(actor, c.guild_id, c);
  if (v?.channel_id !== c.id) {
    throw new ApiError(400, 50167, "You must be in this voice channel.");
  }
  let more: Fields;
  if (what.sound !== undefined) {
    if (v.mute || v.deaf || v.self_mute || v.self_deaf || v.suppress) {
      throw new ApiError(
        400,
        50167,
        "You cannot play a sound while you are muted, deafened or suppressed.",
      );
    }
    if ((perms & (P.SPEAK | P.USE_SOUNDBOARD)) !== (P.SPEAK | P.USE_SOUNDBOARD)) {
      throw missingPermissions();
    }
    const own = w.sounds.get(what.sound);
    const s = own ? guildSound(w, own) : standardSounds.find((x) => x.sound_id === what.sound);
    if (
      !s ||
      (own &&
        own.guild_id !== c.guild_id &&
        (own.guild_id !== what.from || !w.member(own.guild_id, actor)))
    ) {
      throw unknown("sound", 10097);
    }
    if (own && own.guild_id !== c.guild_id && !(perms & P.USE_EXTERNAL_SOUNDS)) {
      throw missingPermissions();
    }
    more = {
      sound_id: s.sound_id,
      sound_volume: s.volume,
      emoji: s.emoji_id
        ? wire.emoji(w, `x:${s.emoji_id}`)
        : s.emoji_name
          ? wire.emoji(w, s.emoji_name)
          : null,
    };
  } else {
    more = {
      emoji: wire.emoji(w, str(what.emoji, "emoji", 1, 64)),
      animation_type: 1,
      animation_id: Math.floor(Math.random() * 20),
    };
  }
  w.emit({
    t: "VOICE_CHANNEL_EFFECT_SEND",
    guild_id: c.guild_id,
    channel_id: c.id,
    d: { channel_id: c.id, guild_id: c.guild_id, user_id: actor, ...more },
  });
}

export function sounds(r: Router, { world: w, me, guildOf }: Kit): void {
  const base = "/guilds/:guild/soundboard-sounds";
  const who = (c: C, guild: ID): ID => me(c) ?? w.guilds.get(guild)!.owner_id;
  const mine = (actor: Actor, g: ID) =>
    !!(w.permissions(actor, g) & (P.CREATE_GUILD_EXPRESSIONS | P.MANAGE_GUILD_EXPRESSIONS));
  const find = (c: C) => {
    const g = guildOf(c);
    const x = w.sounds.get(c.req.param("sound")!);
    if (x?.guild_id !== g.id) {
      throw unknown("sound", 10097);
    }
    return x;
  };
  const fields = (b: Fields): Partial<SoundboardSound> => {
    if (b.volume != null && !(typeof b.volume === "number" && b.volume >= 0 && b.volume <= 1)) {
      throw invalidForm("volume", "NUMBER_TYPE_MAX", "Value should be between 0 and 1.");
    }
    if (b.emoji_id != null && !w.emojis.has(String(b.emoji_id))) {
      throw new ApiError(400, 10014, "Unknown Emoji");
    }
    return {
      ...(b.name !== undefined ? { name: str(b.name, "name", 2, 32) } : {}),
      ...(b.volume !== undefined ? { volume: b.volume ?? 1 } : {}),
      ...(b.emoji_id !== undefined || b.emoji_name !== undefined
        ? {
            emoji_id: b.emoji_id ? String(b.emoji_id) : null,
            emoji_name: b.emoji_name && !b.emoji_id ? str(b.emoji_name, "emoji_name", 1, 32) : null,
          }
        : {}),
    };
  };
  r.get("/soundboard-default-sounds", () => json(standardSounds));
  r.get(base, (c) => {
    const g = guildOf(c);
    return json({ items: soundsOf(w, g.id).map((x) => guildSound(w, x, mine(me(c), g.id))) });
  });
  r.get(`${base}/:sound`, (c) => {
    const x = find(c);
    return json(guildSound(w, x, mine(me(c), x.guild_id)));
  });
  r.post(base, (c) => {
    const g = guildOf(c);
    const b = object(c.get("body"));
    mayCreate(w, me(c), g.id);
    if (soundsOf(w, g.id).length >= 8) {
      throw new ApiError(400, 30045, "Maximum number of soundboard sounds reached (8)");
    }
    const data = /^data:audio\/[\w.+-]+(?:;[^,;]+)*;base64,(.+)$/s.exec(String(b.sound ?? ""));
    const bytes = data ? Buffer.from(data[1]!, "base64") : Buffer.alloc(0);
    const ogg = bytes.subarray(0, 4).toString() === "OggS";
    if (
      !ogg &&
      bytes.subarray(0, 3).toString() !== "ID3" &&
      !(bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0)
    ) {
      throw invalidForm("sound", "SOUND_INVALID", "Invalid audio data. Use an MP3 or Ogg file.");
    }
    if (bytes.length > 512 * 1024) {
      throw invalidForm("sound", "BINARY_TYPE_MAX_SIZE", "File cannot be larger than 512.0 kb.");
    }
    const x = {
      id: newId(),
      guild_id: g.id,
      user_id: who(c, g.id),
      volume: 1,
      emoji_id: null,
      emoji_name: null,
      ...fields({ ...b, name: b.name ?? "" }),
    } as SoundboardSound;
    w.files.put(`soundboard-sounds/${x.id}`, ogg ? "audio/ogg" : "audio/mpeg", bytes);
    w.sounds.set(x.id, x);
    w.emit({ t: "GUILD_SOUNDBOARD_SOUND_CREATE", guild_id: g.id, d: guildSound(w, x, true) });
    w.writeAudit(g.id, me(c), 130, x.id, { changes: [{ key: "name", new_value: x.name }] });
    return json(guildSound(w, x, true), 201);
  });
  r.patch(`${base}/:sound`, (c) => {
    const old = find(c);
    const x = { ...old, ...fields(object(c.get("body"))) };
    mayManage(w, me(c), old.guild_id, old.user_id);
    w.sounds.set(x.id, x);
    w.emit({ t: "GUILD_SOUNDBOARD_SOUND_UPDATE", guild_id: x.guild_id, d: guildSound(w, x, true) });
    w.writeAudit(x.guild_id, me(c), 131, x.id, {
      changes: diff(old, x, ["name", "volume", "emoji_id", "emoji_name"]),
    });
    return json(guildSound(w, x, true));
  });
  r.delete(`${base}/:sound`, (c) => {
    const x = find(c);
    mayManage(w, me(c), x.guild_id, x.user_id);
    w.sounds.delete(x.id);
    w.files.delete(`soundboard-sounds/${x.id}`);
    w.emit({
      t: "GUILD_SOUNDBOARD_SOUND_DELETE",
      guild_id: x.guild_id,
      d: { sound_id: x.id, guild_id: x.guild_id },
    });
    w.writeAudit(x.guild_id, me(c), 132, x.id, { changes: [{ key: "name", old_value: x.name }] });
    return none();
  });
  r.post("/channels/:channel/send-soundboard-sound", (c) => {
    const b = object(c.get("body"));
    const ch = w.guildChannel(me(c), c.req.param("channel"));
    voiceEffect(w, who(c, ch.guild_id), ch.id, {
      sound: String(b.sound_id),
      from: b.source_guild_id ? String(b.source_guild_id) : undefined,
    });
    return none();
  });
}
