// Voice in the page: hear bots, talk, play sounds, and run stages.

import { P } from "@sandcord/server/src/permissions.ts";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { as, control, onLive, sendLive, useLoad } from "./api.ts";
import { EmojiImg } from "./extras.tsx";
import {
  AudioLines,
  Ear,
  Hand,
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  Music,
  PhoneOff,
  RadioTower,
  Volume2,
} from "./icons.tsx";
import { memberMenu, showProfile } from "./members.tsx";
import {
  type Channel,
  can,
  type Guild,
  get,
  type MenuItem,
  nameOf,
  type Sound,
  set,
  toast,
  useStore,
  type Voice,
} from "./store.ts";
import { Avatar, ask, Dialog, openMenu, openModal } from "./ui.tsx";

export const isVoice = (c: Channel) => c.type === 2 || c.type === 13;
/** The voice channel that the person we play is in. */
export function myVoice(): { g: Guild; v: Voice; c?: Channel } | null {
  const s = get();
  for (const g of s.view?.guilds ?? []) {
    const v = g.voice_states.find((x) => x.user_id === s.me);
    if (v) {
      return { g, v, c: g.channels.find((x) => x.id === v.channel_id) };
    }
  }
  return null;
}

// ---- The green ring ----
const quiet = new Map<string, ReturnType<typeof setTimeout>>();
function speaks(user: string): void {
  clearTimeout(quiet.get(user));
  quiet.set(
    user,
    setTimeout(() => {
      const { [user]: _, ...speaking } = get().speaking;
      set({ speaking });
    }, 300),
  );
  if (!get().speaking[user]) {
    set({ speaking: { ...get().speaking, [user]: true } });
  }
}

// ---- Hear ----
let ctx: AudioContext | null = null;
const audio = () => {
  ctx ??= new AudioContext({ sampleRate: 48000 });
  if (ctx.state === "suspended") {
    void ctx.resume();
  }
  return ctx;
};
const speakers = new Map<string, { decoder: AudioDecoder; next: number; time: number }>();
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (x) => x.charCodeAt(0));

function hear(user: string, data: string): void {
  if (!("AudioDecoder" in window)) {
    return;
  }
  let one = speakers.get(user);
  if (!one || one.decoder.state === "closed") {
    const made = {
      next: 0,
      time: 0,
      decoder: new AudioDecoder({
        error: () => {},
        output: (sound) => {
          const c = audio();
          const buffer = c.createBuffer(
            sound.numberOfChannels,
            sound.numberOfFrames,
            sound.sampleRate,
          );
          for (let i = 0; i < sound.numberOfChannels; i++) {
            sound.copyTo(buffer.getChannelData(i), { planeIndex: i, format: "f32-planar" });
          }
          sound.close();
          if (c.state !== "running") {
            return;
          }
          const node = c.createBufferSource();
          node.buffer = buffer;
          node.connect(c.destination);
          // A small delay hides packets that come late.
          if (made.next < c.currentTime) {
            made.next = c.currentTime + 0.08;
          }
          node.start(made.next);
          made.next += buffer.duration;
        },
      }),
    };
    made.decoder.configure({ codec: "opus", sampleRate: 48000, numberOfChannels: 2 });
    speakers.set(user, (one = made));
  }
  one.decoder.decode(
    new EncodedAudioChunk({ type: "key", timestamp: (one.time += 20_000), data: fromBase64(data) }),
  );
}

onLive((e) => {
  if (e.type === "sound") {
    speaks(e.user_id);
    const mine = myVoice();
    if (
      mine?.v.channel_id === e.channel_id &&
      !mine!.v.self_deaf &&
      !mine!.v.deaf &&
      !document.hidden
    ) {
      hear(e.user_id, e.data);
    }
  } else if (e.type === "event" && e.t === "VOICE_CHANNEL_EFFECT_SEND") {
    const mine = myVoice();
    const user = get().server?.users.find((u) => u.id === e.d.user_id);
    if (mine?.v.channel_id !== e.d.channel_id) {
      return;
    }
    const emoji = e.d.emoji ? (e.d.emoji.id ? `:${e.d.emoji.name}:` : e.d.emoji.name) : "🔊";
    toast(
      `${emoji} ${user ? nameOf(user, mine!.g) : "Somebody"}${e.d.sound_id ? " played a sound" : ""}`,
    );
    if (e.d.sound_id && !mine!.v.self_deaf && !mine!.v.deaf) {
      const a = new Audio(`/cdn/soundboard-sounds/${e.d.sound_id}`);
      a.volume = e.d.sound_volume ?? 1;
      a.play().catch(() => {});
    }
  }
});

// ---- Talk ----
let talk: { kind: Talk; stop: () => void } | null = null;
export type Talk = "microphone" | "tone";
export function stopTalk(): void {
  talk?.stop();
  talk = null;
  if (get().talking) {
    set({ talking: null });
  }
}
/** Sends the microphone or a test tone as the person we play, until you stop it. */
export async function startTalk(kind: Talk): Promise<void> {
  const again = talk?.kind === kind;
  stopTalk();
  if (again) {
    return;
  }
  if (!("AudioEncoder" in window)) {
    return toast(
      "This browser cannot send sound. Use a new Chrome, Edge or Firefox, at http://localhost.",
      true,
    );
  }
  const c = audio();
  let source: AudioNode;
  let end = () => {};
  if (kind === "tone") {
    const o = c.createOscillator();
    const low = c.createGain();
    o.frequency.value = 440;
    low.gain.value = 0.2;
    o.connect(low);
    o.start();
    source = low;
    end = () => o.stop();
  } else {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).catch((e) => {
      toast(`No microphone: ${e.message}`, true);
      return null;
    });
    if (!mic) {
      return;
    }
    source = c.createMediaStreamSource(mic);
    end = () => mic.getTracks().forEach((t) => t.stop());
  }
  const encoder = new AudioEncoder({
    error: (e) => {
      toast(e.message, true);
      stopTalk();
    },
    output: (chunk) => {
      const mine = myVoice();
      const bytes = new Uint8Array(chunk.byteLength);
      if (!mine) {
        return stopTalk();
      }
      if (mine.v.self_mute || mine.v.mute || mine.v.suppress || mine.v.request_to_speak) {
        return;
      }
      chunk.copyTo(bytes);
      sendLive({
        type: "say",
        user_id: get().me,
        guild_id: mine.g.id,
        data: btoa(String.fromCharCode(...bytes)),
      });
    },
  });
  encoder.configure({ codec: "opus", sampleRate: 48000, numberOfChannels: 1, bitrate: 48000 });
  // ponytail: an old browser part, but it works in all browsers with no extra file. AudioWorklet if browsers remove it.
  const tap = c.createScriptProcessor(1024, 1, 1);
  let time = 0;
  tap.onaudioprocess = (e) => {
    const pcm = e.inputBuffer.getChannelData(0);
    const frames = pcm.length;
    if (encoder.state !== "configured") {
      return;
    }
    const sound = new AudioData({
      format: "f32-planar",
      sampleRate: 48000,
      numberOfChannels: 1,
      numberOfFrames: frames,
      timestamp: time,
      data: new Float32Array(pcm),
    });
    time += (frames / 48000) * 1e6;
    encoder.encode(sound);
    sound.close();
    if (pcm.some((x) => Math.abs(x) > 0.02)) {
      speaks(get().me!);
    }
  };
  source.connect(tap);
  tap.connect(c.destination); // It makes no sound. Without this, the browser does not run it.
  talk = {
    kind,
    stop: () => {
      end();
      source.disconnect();
      tap.disconnect();
      tap.onaudioprocess = null;
      if (encoder.state !== "closed") {
        encoder.close();
      }
    },
  };
  set({ talking: kind });
}

// ---- Soundboard ----
const playSound = (c: Channel, x: Sound) =>
  as(
    "POST",
    `/channels/${c.id}/send-soundboard-sound`,
    {
      sound_id: x.sound_id,
      ...(x.guild_id && x.guild_id !== c.guild_id ? { source_guild_id: x.guild_id } : {}),
    },
    { self: true },
  ).catch(() => {});
const EFFECTS = ["👍", "🎉", "😂", "❤️", "👏", "😮"];
function Soundboard() {
  const [standard] = useLoad<Sound[]>("/soundboard-default-sounds");
  const here = myVoice();
  if (!here?.c) {
    return (
      <Dialog label="Soundboard">
        <div className="fields">
          <p>Join a voice channel first.</p>
        </div>
      </Dialog>
    );
  }
  const { c, g } = here;
  const groups: [string, Sound[]][] = [
    ["sandcord sounds", standard ?? []],
    ...get()
      .view!.guilds.filter((x) => x.soundboard_sounds.length)
      .sort((a, b) => Number(b.id === g.id) - Number(a.id === g.id))
      .map((x): [string, Sound[]] => [x.name, x.soundboard_sounds]),
  ];
  return (
    <Dialog label="Soundboard">
      <header>
        <h2>Soundboard</h2>
      </header>
      <div className="fields">
        <h3 className="label">Emoji effect</h3>
        <div className="row">
          {EFFECTS.map((e) => (
            <Button
              key={e}
              variant="secondary"
              aria-label={`Send ${e}`}
              onClick={() =>
                control("voice/effect", { user_id: get().me, guild_id: g.id, emoji: e }).catch(
                  () => {},
                )
              }
            >
              {e}
            </Button>
          ))}
        </div>
        {groups.map(([name, list]) => (
          <section key={name}>
            <h3 className="label">{name}</h3>
            <div className="row">
              {list.map((x) => (
                <Button
                  key={x.sound_id}
                  variant="secondary"
                  className="sound"
                  onClick={() => void playSound(c, x)}
                >
                  {x.emoji_id || x.emoji_name ? (
                    <EmojiImg e={{ id: x.emoji_id, name: x.emoji_name ?? "" }} size={18} />
                  ) : (
                    <Volume2 size={16} />
                  )}{" "}
                  {x.name}
                </Button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
export const showSoundboard = () => openModal(<Soundboard />);

// ---- Stages ----
const topic = (value = "") => [{ name: "topic", label: "Topic", required: true, max: 120, value }];
const MODERATOR = P.MANAGE_CHANNELS | P.MUTE_MEMBERS | P.MOVE_MEMBERS;
export function stageMenu(g: Guild, c: Channel): MenuItem[] {
  if (c.type !== 13 || !can(c.permissions, MODERATOR)) {
    return [];
  }
  const s = g.stage_instances.find((x) => x.channel_id === c.id);
  const path = `/stage-instances/${c.id}`;
  return s
    ? [
        {
          label: "Change Stage Topic",
          onClick: () => ask("Stage topic", topic(s.topic), "Save", (v) => as("PATCH", path, v)),
        },
        { label: "End Stage", danger: true, onClick: () => as("DELETE", path) },
      ]
    : [
        {
          label: "Start Stage…",
          onClick: () =>
            ask(
              "Start a stage",
              [
                ...topic(),
                { name: "send_start_notification", label: "Tell @everyone", type: "checkbox" },
              ],
              "Start",
              (v) => as("POST", "/stage-instances", { ...v, channel_id: c.id }),
            ),
        },
      ];
}
/** What a moderator can do with a person on a stage. */
export function speakerMenu(g: Guild, v: Voice | undefined): MenuItem[] {
  const c = g.channels.find((x) => x.id === v?.channel_id);
  if (!v || c?.type !== 13 || !can(c.permissions, P.MUTE_MEMBERS)) {
    return [];
  }
  const edit = (suppress: boolean) =>
    as("PATCH", `/guilds/${g.id}/voice-states/${v.user_id}`, { channel_id: c.id, suppress });
  return [
    v.suppress
      ? { label: "Invite to Speak", onClick: () => edit(false) }
      : { label: "Move to Audience", onClick: () => edit(true) },
  ];
}
function StageButton({ g, v, c }: { g: Guild; v: Voice; c: Channel }) {
  const me = (body: object) =>
    as(
      "PATCH",
      `/guilds/${g.id}/voice-states/@me`,
      { channel_id: c.id, ...body },
      { self: true },
    ).catch(() => {});
  const boss = can(c.permissions, P.MUTE_MEMBERS);
  const asked = !!v.request_to_speak;
  if (!v.suppress && asked) {
    return (
      <div className="row">
        <Button onClick={() => me({ request_to_speak_timestamp: null })}>Accept: speak</Button>
        <Button variant="secondary" onClick={() => me({ suppress: true })}>
          Not now
        </Button>
      </div>
    );
  }
  if (!v.suppress) {
    return (
      <Button variant="secondary" onClick={() => me({ suppress: true })}>
        Move to audience
      </Button>
    );
  }
  if (boss) {
    return <Button onClick={() => me({ suppress: false })}>Speak on stage</Button>;
  }
  return (
    <Button
      variant="secondary"
      aria-pressed={asked}
      onClick={() => me({ request_to_speak_timestamp: asked ? null : new Date().toISOString() })}
    >
      <Hand size={16} /> {asked ? "Take my hand down" : "Ask to speak"}
    </Button>
  );
}

/** The part above your name while you are in a voice channel. */
export function VoicePanel({ g, v, talking }: { g: Guild; v: Voice; talking: Talk | null }) {
  const c = g.channels.find((x) => x.id === v.channel_id);
  const [time, setTime] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setTime(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, [v.channel_id, v.user_id]);
  const pick = (e: React.MouseEvent) =>
    openMenu(e, [
      {
        label: "Microphone",
        checked: talking === "microphone",
        onClick: () => startTalk("microphone"),
      },
      {
        label: "Test Tone (no Microphone Needed)",
        checked: talking === "tone",
        onClick: () => startTalk("tone"),
      },
    ]);
  return (
    <div className="voice">
      <p>
        <b>Voice connected</b>
        <small>
          {c?.name ?? "Voice"} / {g.name} • {Math.floor(time / 60)}:
          {String(time % 60).padStart(2, "0")}
        </small>
      </p>
      <span>
        <button
          className={talking ? "icon power" : "icon"}
          aria-label="Talk"
          aria-pressed={!!talking}
          title={talking ? "You send sound. Click to stop." : "Send sound to bots"}
          onClick={(e) => (talking ? stopTalk() : pick(e))}
        >
          {talking === "tone" ? <AudioLines size={20} /> : <Mic size={20} />}
        </button>
        <button
          className="icon"
          aria-label="Soundboard"
          title="Soundboard"
          onClick={showSoundboard}
        >
          <Music size={20} />
        </button>
        <button
          className="icon"
          aria-label="Leave voice"
          title="Leave voice"
          onClick={() => {
            stopTalk();
            void control("voice", { user_id: v.user_id, guild_id: g.id, channel_id: null }).catch(
              () => {},
            );
          }}
        >
          <PhoneOff size={20} />
        </button>
      </span>
      {c?.type === 13 && <StageButton g={g} v={v} c={c} />}
    </div>
  );
}
export const HandUp = () => <Hand size={14} color="#f0b232" aria-label="Asks to speak" />;
export const Audience = () => <Ear size={14} aria-label="Audience" />;

/** The page of a voice channel: who is in it, and what they do. */
export function VoiceRoom({ g, id }: { g: Guild; id: string }) {
  const s = useStore();
  const c = g.channels.find((x) => x.id === id)!;
  const inside = g.voice_states.filter((v) => v.channel_id === id);
  const mine = inside.find((v) => v.user_id === s.me);
  const go = (channel_id: string | null) =>
    control("voice", { user_id: s.me, guild_id: g.id, channel_id }).catch(() => {});
  const edit = (body: object) =>
    control("voice", { user_id: s.me, guild_id: g.id, ...body }).catch(() => {});
  return (
    <main className="chat room">
      <header className="bar">
        {c.type === 13 ? <RadioTower size={22} /> : <Volume2 size={22} />}
        <h1>{c.name}</h1>
      </header>
      <div className="roombody">
        {inside.length ? (
          <div className="tiles">
            {inside.map((v) => {
              const u = g.members.find((m) => m.user.id === v.user_id)?.user;
              return (
                u && (
                  <button
                    key={u.id}
                    className={s.speaking[u.id] ? "tile on" : "tile"}
                    onClick={(e) => showProfile(u, e)}
                    onContextMenu={(e) => openMenu(e, memberMenu(u, g))}
                  >
                    <Avatar user={u} size={80} />
                    <span>
                      {(v.mute || v.self_mute) && <MicOff size={14} />}
                      {(v.deaf || v.self_deaf) && <HeadphoneOff size={14} />}
                      {nameOf(u, g)}
                    </span>
                  </button>
                )
              );
            })}
          </div>
        ) : (
          <div className="nobody">
            <h2>{c.name}</h2>
            <p>No one is currently in voice</p>
          </div>
        )}
        {mine ? (
          <div className="roombar">
            <button
              className={mine.self_mute ? "red" : ""}
              aria-pressed={mine.self_mute}
              title={mine.self_mute ? "Unmute" : "Mute"}
              aria-label="Mute"
              onClick={() => edit({ self_mute: !mine.self_mute })}
            >
              {mine.self_mute ? <MicOff size={24} /> : <Mic size={24} />}
            </button>
            <button
              className={mine.self_deaf ? "red" : ""}
              aria-pressed={mine.self_deaf}
              title={mine.self_deaf ? "Undeafen" : "Deafen"}
              aria-label="Deafen"
              onClick={() => edit({ self_deaf: !mine.self_deaf })}
            >
              {mine.self_deaf ? <HeadphoneOff size={24} /> : <Headphones size={24} />}
            </button>
            <button title="Soundboard" aria-label="Soundboard" onClick={showSoundboard}>
              <Music size={24} />
            </button>
            <button
              className="end"
              title="Disconnect"
              aria-label="Disconnect"
              onClick={() => {
                stopTalk();
                void go(null);
              }}
            >
              <PhoneOff size={24} />
            </button>
          </div>
        ) : (
          <Button className="bg-white text-black hover:bg-white/85" onClick={() => go(id)}>
            Join Voice
          </Button>
        )}
      </div>
    </main>
  );
}
