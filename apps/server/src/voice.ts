// The voice server: a second WebSocket for control, and UDP for sound. It passes Opus sound on and never decodes it.

import crypto from "node:crypto";
import { gcm } from "@noble/ciphers/aes.js";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import type { ServerWebSocket } from "bun";
import type { Gateway } from "./gateway.ts";
import type { Log } from "./log.ts";
import type { ID, VoiceState } from "./types.ts";
import type { World } from "./world.ts";

// ---- Encryption of the sound packets ----
export const MODES = ["aead_aes256_gcm_rtpsize", "aead_xchacha20_poly1305_rtpsize"] as const;
export type Mode = (typeof MODES)[number];
const TAG = 16;
const NONCE = 4;

/** The packet ends with 4 bytes of nonce. The rest of the nonce is zero. */
const cipher = (mode: Mode, key: Uint8Array, short: Uint8Array, head: Uint8Array) => {
  const nonce = new Uint8Array(mode === MODES[0] ? 12 : 24);
  nonce.set(short);
  return (mode === MODES[0] ? gcm : xchacha20poly1305)(key, nonce, head);
};
export function seal(
  mode: Mode,
  key: Uint8Array,
  head: Uint8Array,
  sound: Uint8Array,
  count: number,
): Buffer {
  const short = Buffer.alloc(NONCE);
  short.writeUInt32BE(count >>> 0);
  return Buffer.concat([head, cipher(mode, key, short, head).encrypt(sound), short]);
}
/** Gives the sound in a packet, or null if the packet is not good. */
export function open(mode: Mode, key: Uint8Array, p: Buffer): Buffer | null {
  if (p.length < 12) {
    return null;
  }
  const extended = !!(p[0]! & 0x10);
  const head = 12 + (p[0]! & 15) * 4 + (extended ? 4 : 0);
  const end = p.length - NONCE;
  if (end < head + TAG) {
    return null;
  }
  try {
    const sound = Buffer.from(
      cipher(mode, key, p.subarray(end), p.subarray(0, head)).decrypt(p.subarray(head, end)),
    );
    return extended ? sound.subarray(p.readUInt16BE(head - 2) * 4) : sound;
  } catch {
    return null;
  }
}

// ---- The server ----
export interface VoiceData {
  kind: "voice";
  host: string;
  version: number;
  link?: Link;
  at?: number;
}
type Socket = ServerWebSocket<VoiceData>;
/** One bot in one voice channel. It stays when the connection drops, so that the bot can resume. */
interface Link {
  user: ID;
  guild: ID;
  channel: ID;
  session: string;
  token: string;
  ssrc: number;
  ws: Socket | null;
  mode?: Mode;
  key?: Buffer;
  to?: { host: string; port: number };
  speaking?: number;
  sent: number;
  seq: number;
  kept: { seq: number; text: string }[];
  warned?: string;
}
interface Voice {
  ssrc: number;
  seq: number;
  time: number;
  last: number;
}
export interface Sound {
  user_id: ID;
  guild_id: ID;
  channel_id: ID;
  data: string;
}

export class VoiceServer {
  #links = new Map<string, Link>();
  #voices = new Map<string, Voice>();
  #udp!: Bun.udp.Socket<"buffer">;
  #open: Promise<void>;
  #nextSsrc = 1000;
  #justMoved = "";
  /** The pages listen here, so that you can hear a bot. */
  onSound: (s: Sound) => void = () => {};

  constructor(
    private world: World,
    private gateway: Gateway,
    private log: Log,
    hostname: string,
    port: number,
  ) {
    const socket = {
      data: (_: unknown, b: Buffer, from: number, host: string) => this.#packet(b, host, from),
      error: () => {},
    }; // An error only says that a bot has closed its line.
    // The same number as the web port is easy to open in a container. If another program has it, any port is good.
    this.#open = (async () => {
      // Bun throws at once here, so a ".catch" would not see it.
      try {
        this.#udp = await Bun.udpSocket({ hostname, port, socket });
      } catch {
        this.#udp = await Bun.udpSocket({ hostname, socket });
      }
    })();
    world.onEvent((e) => {
      if (e.t === "VOICE_STATE_UPDATE") {
        this.#moved(e.d.user_id, e.guild_id!);
      }
    });
    gateway.onVoice = (user, guild) => this.invite(user, guild);
  }
  stop(): void {
    void this.#open.then(() => this.#udp.close());
  }

  #state(l: { user: ID; guild: ID }): VoiceState | undefined {
    return this.world.voice.get(`${l.guild}:${l.user}`);
  }
  #in(channel: ID): Link[] {
    return [...this.#links.values()].filter((l) => l.channel === channel);
  }

  /** The bot asked to join. It gets an address, but not when only its mute switch changed. */
  invite(user: ID, guild: ID): void {
    if (this.#justMoved === `${guild}:${user}`) {
      return; // The move gave it an address already.
    }
    const l = this.#links.get(`${guild}:${user}`);
    if (!l?.ws) {
      this.#give(user, guild);
    }
  }
  #give(user: ID, guild: ID): void {
    const v = this.#state({ user, guild });
    if (!v) {
      return;
    }
    this.#drop(`${guild}:${user}`);
    const token = crypto.randomBytes(12).toString("base64url");
    this.#links.set(`${guild}:${user}`, {
      user,
      guild,
      channel: v.channel_id,
      session: v.session_id,
      token,
      ssrc: this.#nextSsrc++,
      ws: null,
      sent: 0,
      seq: 0,
      kept: [],
    });
    this.gateway.deliver(
      user,
      guild,
      "VOICE_SERVER_UPDATE",
      (host: string) => ({ token, guild_id: guild, endpoint: `${host}/voice` }),
      v.session_id,
    );
  }
  #moved(user: ID, guild: ID): void {
    const key = `${guild}:${user}`;
    const l = this.#links.get(key);
    const v = this.#state({ user, guild });
    if (!v) {
      this.#voices.delete(key);
    }
    if (!l) {
      return;
    }
    if (!v) {
      this.#drop(key);
    } else if (v.channel_id !== l.channel) {
      this.#give(user, guild);
      this.#justMoved = key;
      queueMicrotask(() => {
        this.#justMoved = "";
      });
    }
  }
  #drop(key: string): void {
    const l = this.#links.get(key);
    if (!l) {
      return;
    }
    this.#links.delete(key);
    this.#voices.delete(key);
    l.ws?.close(4014, "Disconnected.");
    for (const o of this.#in(l.channel)) {
      this.#send(o, 13, { user_id: l.user });
    }
  }

  // ---- WebSocket ----
  #send(l: Link, op: number, d: unknown): void {
    const text = JSON.stringify({ op, d, seq: ++l.seq });
    l.kept.push({ seq: l.seq, text });
    if (l.kept.length > 100) {
      l.kept.shift();
    }
    l.ws?.send(text);
  }
  open(ws: Socket): void {
    ws.send(JSON.stringify({ op: 8, d: { v: ws.data.version, heartbeat_interval: 41250 } }));
  }
  close(ws: Socket): void {
    if (ws.data.link?.ws === ws) {
      ws.data.link.ws = null;
    }
  }
  message(ws: Socket, raw: string | Buffer): void {
    if (typeof raw !== "string") {
      return; // Only DAVE sends bytes, and we do not use DAVE.
    }
    let p: any;
    try {
      p = JSON.parse(raw);
    } catch {
      return ws.close(4002, "Failed to decode payload.");
    }
    const l = ws.data.link;
    const d = p?.d;
    if (p?.op === 3) {
      return void ws.send(
        JSON.stringify({ op: 6, d: d && typeof d === "object" ? { t: d.t } : d }),
      );
    }
    if (p?.op === 0) {
      return l ? ws.close(4005, "Already authenticated.") : this.#identify(ws, d ?? {});
    }
    if (p?.op === 7) {
      return l ? ws.close(4005, "Already authenticated.") : this.#resume(ws, d ?? {});
    }
    if (!l) {
      return ws.close(4003, "Not authenticated.");
    }
    if (p.op === 1) {
      return this.#select(ws, l, d ?? {});
    }
    if (p.op === 5) {
      l.speaking = Number(d?.speaking) || 0;
      for (const o of this.#in(l.channel)) {
        if (o !== l) {
          this.#send(o, 5, { user_id: l.user, ssrc: l.ssrc, speaking: l.speaking });
        }
      }
    }
  }
  #identify(ws: Socket, d: any): void {
    const l = this.#links.get(`${d.server_id}:${d.user_id}`);
    if (!l || l.token !== d.token) {
      return ws.close(4004, "Authentication failed.");
    }
    if (l.session !== d.session_id) {
      return ws.close(4006, "Session is no longer valid.");
    }
    if (!d.max_dave_protocol_version) {
      this.log.add({
        kind: "gateway",
        app_id: l.user,
        text: "voice refused: the voice library has no DAVE. Real Discord refuses it too since March 2026. Update the library, or add its DAVE package.",
      });
      return ws.close(4017, "E2EE/DAVE protocol required.");
    }
    l.ws?.close(4006, "Session is no longer valid.");
    Object.assign(l, {
      ws,
      kept: [],
      seq: 0,
      mode: undefined,
      key: undefined,
      to: undefined,
      speaking: undefined,
    });
    ws.data.link = l;
    void this.#open.then(() =>
      this.#send(l, 2, {
        ssrc: l.ssrc,
        ip: ws.data.host,
        port: this.#udp.port,
        modes: MODES,
        experiments: [],
        streams: [],
      }),
    );
  }
  #resume(ws: Socket, d: any): void {
    const l = [...this.#links.values()].find(
      (x) => x.guild === d.server_id && x.token === d.token && x.session === d.session_id && x.key,
    );
    if (!l) {
      return ws.close(4006, "Session is no longer valid.");
    }
    if (l.ws !== ws) {
      l.ws?.close(4006, "Session is no longer valid.");
    }
    l.ws = ws;
    ws.data.link = l;
    for (const m of l.kept) {
      if (m.seq > Number(d.seq_ack ?? Infinity)) {
        ws.send(m.text);
      }
    }
    ws.send(JSON.stringify({ op: 9, d: null }));
  }
  #select(ws: Socket, l: Link, d: any): void {
    if (l.key) {
      return ws.close(4006, "Session is no longer valid.");
    }
    if (d.protocol !== "udp") {
      return ws.close(4012, "Unknown protocol.");
    }
    if (!MODES.includes(d.data?.mode)) {
      return ws.close(4016, "Unknown encryption mode.");
    }
    l.mode = d.data.mode;
    l.key = crypto.randomBytes(32);
    // ponytail: version 0 = no end-to-end encryption. The protocol allows it. A real DAVE group needs an MLS server.
    this.#send(l, 4, {
      mode: l.mode,
      secret_key: [...l.key],
      audio_codec: "opus",
      video_codec: "H264",
      media_session_id: crypto.randomUUID().replaceAll("-", ""),
      dave_protocol_version: 0,
    });
    const others = [...this.world.voice.values()]
      .filter((v) => v.channel_id === l.channel && v.user_id !== l.user)
      .map((v) => v.user_id);
    if (others.length) {
      this.#send(l, 11, { user_ids: others });
    }
    for (const o of this.#in(l.channel)) {
      if (o !== l) {
        this.#send(o, 11, { user_ids: [l.user] });
      }
    }
    this.log.add({ kind: "gateway", app_id: l.user, text: "voice connected" });
  }

  // ---- Sound ----
  #packet(b: Buffer, host: string, port: number): void {
    if (b.length === 74 && b.readUInt16BE(0) === 1) {
      const l = [...this.#links.values()].find((x) => x.ssrc === b.readUInt32BE(4));
      if (!l || l.key) {
        return; // The number is easy to guess. Once the bot has its key, its address does not change.
      }
      const answer = Buffer.alloc(74);
      answer.writeUInt16BE(2, 0);
      answer.writeUInt16BE(70, 2);
      answer.writeUInt32BE(l.ssrc, 4);
      answer.write(host, 8);
      answer.writeUInt16BE(port, 72);
      l.to = { host, port };
      this.#udp.send(answer, port, host);
      return;
    }
    if (b.length === 8) {
      // Some libraries send this to keep the line open.
      if ([...this.#links.values()].some((x) => x.to?.port === port && x.to.host === host)) {
        this.#udp.send(b, port, host);
      }
      return;
    }
    if (b.length < 12 || b[0]! >> 6 !== 2 || (b[1]! & 0x7f) !== 0x78) {
      return;
    }
    const ssrc = b.readUInt32BE(8);
    const l = [...this.#links.values()].find((x) => x.ssrc === ssrc);
    const sound = l?.key && open(l.mode!, l.key, b);
    if (!l || !sound) {
      return;
    }
    l.to ??= { host, port };
    const why = this.#silent(l);
    if (why !== l.warned) {
      l.warned = why;
      if (why) {
        this.log.add({
          kind: "gateway",
          app_id: l.user,
          text: `voice: nobody hears the bot. ${why}`,
        });
      }
    }
    if (!why) {
      this.#pass(l.user, l.guild, l.channel, sound, l.ssrc);
    }
  }
  #silent(l: Link): string | undefined {
    const v = this.#state(l);
    return l.speaking === undefined
      ? "It did not send Speaking (op 5) first."
      : !v || v.mute
        ? "A moderator muted it."
        : v.suppress
          ? "It has no right to speak here."
          : v.self_mute
            ? "It muted itself."
            : undefined;
  }

  /** A person talks on the page. The sound is one Opus frame of 20 ms. */
  say(user: ID, guild: ID, sound: Buffer): void {
    const v = this.#state({ user, guild });
    if (
      v &&
      !v.mute &&
      !v.self_mute &&
      !v.suppress &&
      sound.length &&
      sound.length < 4000 &&
      !this.#links.has(`${guild}:${user}`)
    ) {
      this.#pass(user, guild, v.channel_id, sound);
    }
  }
  #pass(user: ID, guild: ID, channel: ID, sound: Buffer, ssrc?: number): void {
    const key = `${guild}:${user}`;
    const voice = this.#voices.get(key) ?? {
      ssrc: ssrc ?? this.#nextSsrc++,
      seq: 0,
      time: 0,
      last: 0,
    };
    const now = Date.now();
    this.#voices.set(key, voice);
    voice.seq = (voice.seq + 1) & 0xffff;
    voice.time =
      (voice.time +
        (voice.last && now - voice.last > 300 ? Math.round((now - voice.last) * 48) : 960)) >>>
      0;
    const head = Buffer.alloc(12);
    head[0] = 0x80;
    head[1] = 0x78;
    head.writeUInt16BE(voice.seq, 2);
    head.writeUInt32BE(voice.time, 4);
    head.writeUInt32BE(voice.ssrc, 8);
    for (const o of this.#in(channel)) {
      const state = this.#state(o);
      if (o.user === user || !o.key || !o.to || !state || state.deaf || state.self_deaf) {
        continue;
      }
      // A bot sends its own op 5. For a person, we send it each time the person starts to talk.
      if (ssrc === undefined && now - voice.last > 300) {
        this.#send(o, 5, { user_id: user, ssrc: voice.ssrc, speaking: 1 });
      }
      this.#udp.send(seal(o.mode!, o.key, head, sound, o.sent++), o.to.port, o.to.host);
    }
    voice.last = now;
    this.onSound({
      user_id: user,
      guild_id: guild,
      channel_id: channel,
      data: sound.toString("base64"),
    });
  }
}
