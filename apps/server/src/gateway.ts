import zlib from "node:zlib";
import type { ServerWebSocket } from "bun";
import { guildSound, soundsOf } from "./features/sounds.ts";
import { botIdFromToken, parseJson, toJson } from "./ids.ts";
import type { Log } from "./log.ts";
import { P } from "./permissions.ts";
import type { Limits } from "./rest.ts";
import { ApiError, type App, type ID, type WorldEvent } from "./types.ts";
import * as wire from "./wire.ts";
import type { World } from "./world.ts";

const I = {
  GUILDS: 1 << 0,
  GUILD_MEMBERS: 1 << 1,
  GUILD_MODERATION: 1 << 2,
  GUILD_EXPRESSIONS: 1 << 3,
  GUILD_INTEGRATIONS: 1 << 4,
  GUILD_WEBHOOKS: 1 << 5,
  GUILD_INVITES: 1 << 6,
  GUILD_VOICE_STATES: 1 << 7,
  GUILD_PRESENCES: 1 << 8,
  GUILD_MESSAGES: 1 << 9,
  GUILD_MESSAGE_REACTIONS: 1 << 10,
  GUILD_MESSAGE_TYPING: 1 << 11,
  DIRECT_MESSAGES: 1 << 12,
  DIRECT_MESSAGE_REACTIONS: 1 << 13,
  DIRECT_MESSAGE_TYPING: 1 << 14,
  MESSAGE_CONTENT: 1 << 15,
  GUILD_SCHEDULED_EVENTS: 1 << 16,
  AUTO_MODERATION_CONFIGURATION: 1 << 20,
  AUTO_MODERATION_EXECUTION: 1 << 21,
  GUILD_MESSAGE_POLLS: 1 << 24,
  DIRECT_MESSAGE_POLLS: 1 << 25,
};
const PRIVILEGED = I.GUILD_MEMBERS | I.GUILD_PRESENCES | I.MESSAGE_CONTENT;
const intentName = (bit: number) => Object.entries(I).find(([, v]) => v === bit)![0];

/** The intent that a bot needs for an event. 0 means none. */
function intentFor(t: string, isDm: boolean): number {
  if (t === "USER_UPDATE" || /^(ENTITLEMENT|SUBSCRIPTION)_/.test(t)) {
    return 0;
  }
  if (t.startsWith("MESSAGE_POLL_")) {
    return isDm ? I.DIRECT_MESSAGE_POLLS : I.GUILD_MESSAGE_POLLS;
  }
  if (isDm) {
    return t.startsWith("MESSAGE_REACTION")
      ? I.DIRECT_MESSAGE_REACTIONS
      : t === "TYPING_START"
        ? I.DIRECT_MESSAGE_TYPING
        : I.DIRECT_MESSAGES;
  }
  if (t === "PRESENCE_UPDATE") {
    return I.GUILD_PRESENCES;
  }
  if (t === "VOICE_STATE_UPDATE" || t === "VOICE_CHANNEL_EFFECT_SEND") {
    return I.GUILD_VOICE_STATES;
  }
  if (t === "GUILD_AUDIT_LOG_ENTRY_CREATE") {
    return I.GUILD_MODERATION;
  }
  if (t.startsWith("MESSAGE_REACTION")) {
    return I.GUILD_MESSAGE_REACTIONS;
  }
  if (t.startsWith("MESSAGE_")) {
    return I.GUILD_MESSAGES;
  }
  if (t.startsWith("GUILD_MEMBER_")) {
    return I.GUILD_MEMBERS;
  }
  if (t.startsWith("GUILD_BAN_")) {
    return I.GUILD_MODERATION;
  }
  if (t === "TYPING_START") {
    return I.GUILD_MESSAGE_TYPING;
  }
  if (/^GUILD_(EMOJIS|STICKERS|SOUNDBOARD)/.test(t)) {
    return I.GUILD_EXPRESSIONS;
  }
  if (t === "GUILD_INTEGRATIONS_UPDATE" || t.startsWith("INTEGRATION_")) {
    return I.GUILD_INTEGRATIONS;
  }
  if (t === "WEBHOOKS_UPDATE") {
    return I.GUILD_WEBHOOKS;
  }
  if (t.startsWith("INVITE_")) {
    return I.GUILD_INVITES;
  }
  if (t.startsWith("GUILD_SCHEDULED_EVENT_")) {
    return I.GUILD_SCHEDULED_EVENTS;
  }
  if (t.startsWith("AUTO_MODERATION_RULE_")) {
    return I.AUTO_MODERATION_CONFIGURATION;
  }
  if (t === "AUTO_MODERATION_ACTION_EXECUTION") {
    return I.AUTO_MODERATION_EXECUTION;
  }
  return I.GUILDS;
}

export interface GatewayData {
  kind: "gateway";
  compress: string | null;
  url: string;
  conn?: Connection;
}
type Socket = ServerWebSocket<GatewayData>;

/** One WebSocket. It sends payloads in order and compresses them if the bot asks. */
class Connection {
  session: Session | null = null;
  payloadCompression = false;
  /** How many payloads came in this minute. */
  got = { count: 0, end: 0 };
  #stream: zlib.Deflate | zlib.ZstdCompress | null = null;
  #chunks: Buffer[] = [];
  #queue: Promise<void> = Promise.resolve();
  constructor(
    public ws: Socket,
    private compress: string | null,
  ) {
    if (compress === "zlib-stream") {
      this.#stream = zlib.createDeflate();
    }
    if (compress === "zstd-stream") {
      this.#stream = zlib.createZstdCompress();
    }
    this.#stream?.on("data", (c: Buffer) => this.#chunks.push(c));
  }
  send(payload: unknown): void {
    const json = toJson(payload);
    this.#queue = this.#queue.then(() => this.#write(json));
  }
  #write(json: string): Promise<void> | void {
    const stream = this.#stream;
    if (!stream) {
      this.ws.send(this.payloadCompression && json.length > 1024 ? zlib.deflateSync(json) : json);
      return;
    }
    return new Promise((done) => {
      stream.write(json);
      stream.flush(
        this.compress === "zstd-stream" ? zlib.constants.ZSTD_e_flush : zlib.constants.Z_SYNC_FLUSH,
        () => {
          this.ws.send(Buffer.concat(this.#chunks));
          this.#chunks = [];
          done();
        },
      );
    });
  }
  /** Closes after all queued payloads are out. */
  close(code: number, reason: string): void {
    this.#queue = this.#queue.then(() => this.ws.close(code, reason));
  }
  /** Ready when all queued payloads are out. */
  sent(): Promise<void> {
    return this.#queue;
  }
  free(): void {
    this.#queue = this.#queue.then(() => {
      this.#stream?.destroy();
    });
  }
}

/** One logged-in bot shard. It lives on for two minutes after a lost connection, so the bot can resume. */
class Session {
  id = crypto.randomUUID().replaceAll("-", "");
  seq = 0;
  conn: Connection | null = null;
  expires: ReturnType<typeof setTimeout> | null = null;
  presence: { status?: unknown; activities?: unknown } = {};
  /** In a server with more members than this, the first list has only people who are online. */
  threshold = 50;
  /** The channels of each server that this bot can see. */
  seen = new Map<ID, Set<ID>>();
  #sent: { s: number; payload: unknown }[] = [];
  constructor(
    public app: App,
    public intents: number,
    public shard: [number, number],
  ) {}
  dispatch(t: string, d: unknown): void {
    const payload = { op: 0, t, s: ++this.seq, d };
    this.#sent.push({ s: this.seq, payload });
    if (this.#sent.length > 1000) {
      this.#sent.shift();
    }
    this.conn?.send(payload);
  }
  /** Sends what the bot missed. Returns false if that is no longer stored. */
  replay(after: number): boolean {
    if (after > this.seq || (this.#sent[0] && after < this.#sent[0].s - 1)) {
      return false;
    }
    for (const x of this.#sent) {
      if (x.s > after) {
        this.conn!.send(x.payload);
      }
    }
    return true;
  }
}

export class Gateway {
  #sessions = new Map<string, Session>();
  /** A bot joined a voice channel. The voice server sets it. */
  onVoice: (appId: ID, guildId: ID) => void = () => {};
  constructor(
    private world: World,
    private log: Log,
    private limits: Limits,
  ) {
    world.onEvent((e) => {
      for (const s of this.#sessions.values()) {
        this.#route(s, e);
        this.#reveal(s, e);
      }
    });
  }

  /** Bots that are online now. */
  online(): ID[] {
    return [...new Set([...this.#sessions.values()].filter((s) => s.conn).map((s) => s.app.id))];
  }

  /** `d` can be a function that gets the address the bot uses.
   *  Sends an event to the one connected shard that has the server. Gives false if the bot is offline. */
  deliver(appId: ID, guildId: ID | null, t: string, d: any, session?: string): boolean {
    const s = [...this.#sessions.values()].find(
      (x) =>
        (!session || x.id === session) && x.app.id === appId && x.conn && this.#onShard(x, guildId),
    );
    if (!s || (guildId && this.down.has(guildId))) {
      return false;
    }
    if (typeof d === "function") {
      d = d(new URL(s.conn!.ws.data.url).host);
    }
    this.log.add({
      kind: "event",
      app_id: appId,
      t,
      d: t === "VOICE_SERVER_UPDATE" ? { ...d, token: "(hidden)" } : d,
    });
    s.dispatch(t, d);
    return true;
  }

  /** Drops the bot's connection. With `resumable`, the bot can continue its session. */
  disconnect(appId: ID, resumable: boolean): number {
    const hit = [...this.#sessions.values()].filter((s) => s.app.id === appId && s.conn);
    for (const s of hit) {
      if (resumable) {
        s.conn!.send({ op: 7, d: null, s: null, t: null });
      } else {
        this.#end(s);
        s.conn!.send({ op: 9, d: false, s: null, t: null });
      }
      s.conn!.close(resumable ? 4000 : 4009, "sandcord: connection dropped from /admin");
    }
    return hit.length;
  }

  /** Before sandcord stops: tells all bots to connect again. Without this, libraries count a fault and wait longer each time. */
  async goodbye(): Promise<void> {
    await Promise.all(
      [...this.#sessions.values()].map((s) => {
        s.conn?.send({ op: 7, d: null, s: null, t: null });
        s.conn?.close(4000, "sandcord stops");
        return s.conn?.sent();
      }),
    );
  }

  /** Servers that are down on purpose, with the time when they come back. */
  down = new Map<ID, { until: number | null; timer?: ReturnType<typeof setTimeout> }>();
  outages() {
    return [...this.down]
      .filter(([id]) => this.world.guilds.has(id))
      .map(([guild_id, x]) => ({ guild_id, until: x.until }));
  }
  endOutages(): void {
    for (const id of [...this.down.keys()]) {
      this.outage(id, false);
    }
  }
  /** Bots hear that the server is not available, and then nothing from it until it is back. */
  outage(guildId: ID, on: boolean, seconds: number | null = null): void {
    const old = this.down.get(guildId);
    clearTimeout(old?.timer);
    if (!on && !old) {
      return;
    }
    const tell = (t: string, d: object) => {
      for (const s of this.#sessions.values()) {
        if (this.world.member(guildId, s.app.id)) {
          const e: WorldEvent = { t, guild_id: guildId, only_app: s.app.id, d };
          this.#route(s, e);
          this.#reveal(s, e);
        }
      }
    };
    if (!on) {
      this.down.delete(guildId);
      return tell("GUILD_CREATE", { id: guildId, first: true });
    }
    const timer =
      seconds === null ? undefined : setTimeout(() => this.outage(guildId, false), seconds * 1000);
    timer?.unref();
    this.down.set(guildId, { until: seconds === null ? null : Date.now() + seconds * 1000, timer });
    if (!old) {
      tell("GUILD_DELETE", { id: guildId, unavailable: true });
    }
  }

  stop(): void {
    for (const x of this.down.values()) {
      clearTimeout(x.timer);
    }
    for (const s of this.#sessions.values()) {
      if (s.expires) {
        clearTimeout(s.expires);
      }
    }
    this.#sessions.clear();
  }

  /** Ends a session for good. The bot also leaves voice. */
  #end(s: Session): void {
    this.#sessions.delete(s.id);
    for (const v of [...this.world.voice.values()]) {
      if (v.session_id === s.id) {
        this.world.setVoice(v.user_id, v.guild_id, { channel_id: null });
      }
    }
  }

  #onShard(s: Session, guildId: ID | null) {
    return guildId === null
      ? s.shard[0] === 0
      : Number((BigInt(guildId) >> 22n) % BigInt(s.shard[1])) === s.shard[0];
  }

  /** Sends the channels that this bot can see since this event, and could not see before. */
  #reveal(s: Session, e: WorldEvent): void {
    const g = e.guild_id;
    const bot = s.app.id;
    if (
      !g ||
      !/^(GUILD_(CREATE|UPDATE)|GUILD_ROLE_(UPDATE|DELETE)|GUILD_MEMBER_UPDATE|CHANNEL_(CREATE|UPDATE|DELETE))$/.test(
        e.t,
      ) ||
      (e.t === "GUILD_MEMBER_UPDATE" && e.d.user.id !== bot) ||
      !this.world.member(g, bot)
    ) {
      return;
    }
    const old = s.seen.get(g);
    const now = new Set(
      this.world
        .channelsOf(g)
        .filter((c) => wire.canSee(this.world, c, bot))
        .map((c) => c.id),
    );
    s.seen.set(g, now);
    if (old && e.t !== "GUILD_CREATE") {
      for (const id of now) {
        if (!old.has(id) && id !== e.channel_id) {
          this.#route(s, {
            t: "CHANNEL_UPDATE",
            guild_id: g,
            channel_id: id,
            only_app: bot,
            d: wire.channel(this.world, this.world.channels.get(id)!),
          });
        }
      }
    }
  }
  #route(s: Session, e: WorldEvent): void {
    const { app, intents } = s;
    if (e.only_user || (e.guild_id === null && /^CHANNEL_(CREATE|UPDATE|DELETE)$/.test(e.t))) {
      return; // Discord tells bots only about the channels of a server.
    }
    const c = e.channel_id ? this.world.channels.get(e.channel_id) : undefined;
    if (
      e.only_app !== undefined
        ? e.only_app !== app.id
        : e.guild_id
          ? !this.world.member(e.guild_id, app.id)
          : !c?.recipient_ids?.includes(app.id)
    ) {
      return;
    }
    if (!this.#onShard(s, e.guild_id)) {
      return;
    }
    const skip = (why: string) =>
      this.log.add({ kind: "event", app_id: app.id, t: e.t, d: e.d, skipped: why });

    if (e.guild_id && this.down.has(e.guild_id) && e.t !== "GUILD_DELETE") {
      return skip("the server is down");
    }
    const aboutSelf = e.d.user?.id === app.id;
    if (aboutSelf && (e.t === "GUILD_MEMBER_ADD" || e.t === "GUILD_MEMBER_REMOVE")) {
      return; // GUILD_CREATE and GUILD_DELETE cover it.
    }
    const need = intentFor(e.t, e.guild_id === null);
    if (need && !(intents & need) && !(aboutSelf && e.t === "GUILD_MEMBER_UPDATE")) {
      return skip(`missing intent ${intentName(need)}`);
    }
    const news = !!c?.guild_id && !c.thread && /^CHANNEL_(CREATE|UPDATE|DELETE)$/.test(e.t);
    if (c && !news && !(this.world.permissions(app.id, e.guild_id, c) & P.VIEW_CHANNEL)) {
      return skip("bot cannot see this channel");
    }
    if (
      e.t === "GUILD_AUDIT_LOG_ENTRY_CREATE" &&
      !(this.world.permissions(app.id, e.guild_id) & P.VIEW_AUDIT_LOG)
    ) {
      return skip("bot cannot see the audit log");
    }
    if (
      e.t.startsWith("AUTO_MODERATION_") &&
      !(this.world.permissions(app.id, e.guild_id) & P.MANAGE_GUILD)
    ) {
      return skip("bot does not have the permission MANAGE_GUILD");
    }
    if (
      e.t.startsWith("INVITE_") &&
      !(this.world.permissions(app.id, e.guild_id, c) & P.MANAGE_CHANNELS)
    ) {
      return skip("bot does not have the permission MANAGE_CHANNELS");
    }
    if (
      e.t === "VOICE_CHANNEL_EFFECT_SEND" &&
      this.world.voice.get(`${e.guild_id}:${app.id}`)?.channel_id !== e.channel_id
    ) {
      return skip("bot is not in this voice channel");
    }
    let d =
      news && !wire.canSee(this.world, c!, app.id) ? wire.channelFor(this.world, c!, app.id) : e.d;
    if (e.t === "GUILD_CREATE") {
      const g = this.world.guilds.get(e.guild_id!);
      if (!g) {
        return;
      }
      d = wire.guildCreate(
        this.world,
        g,
        app.id,
        !!(intents & I.GUILD_MEMBERS),
        !!(intents & I.GUILD_PRESENCES),
        s.threshold,
        !e.d.first,
      );
    } else if (e.t === "MESSAGE_CREATE" || e.t === "MESSAGE_UPDATE") {
      d = wire.redact(d, app.id, !!(intents & I.MESSAGE_CONTENT), e.guild_id === null);
    } else if (e.t === "AUTO_MODERATION_ACTION_EXECUTION" && !(intents & I.MESSAGE_CONTENT)) {
      d = { ...d, content: "", matched_content: d.matched_content === null ? null : "" };
    } else if (e.t === "THREAD_CREATE" || e.t === "THREAD_UPDATE") {
      d = { ...d, ...(c ? wire.channel(this.world, c, app.id) : {}) };
    } else if (e.t === "THREAD_MEMBERS_UPDATE" && !(intents & I.GUILD_MEMBERS)) {
      // Without the members intent a bot hears only about itself.
      const added = d.added_members?.filter((m: any) => m.user_id === app.id);
      const removed = d.removed_member_ids?.filter((id: ID) => id === app.id);
      if (!added?.length && !removed?.length) {
        return skip("missing intent GUILD_MEMBERS");
      }
      d = { ...d, added_members: added, removed_member_ids: removed };
    }
    this.log.add({
      kind: "event",
      app_id: app.id,
      t: e.t,
      d,
      ...(s.conn ? {} : { waiting: true }),
    });
    s.dispatch(e.t, d);
  }

  // ---- WebSocket handlers ----
  open(ws: Socket): void {
    const conn = new Connection(ws, ws.data.compress);
    ws.data.conn = conn;
    conn.send({ op: 10, d: { heartbeat_interval: 41250, _trace: [] }, s: null, t: null });
  }

  close(ws: Socket, code: number): void {
    const conn = ws.data.conn!;
    const s = conn.session;
    conn.free();
    if (!s || s.conn !== conn) {
      return;
    }
    s.conn = null;
    this.log.add({ kind: "gateway", app_id: s.app.id, text: "disconnected" });
    if (!this.online().includes(s.app.id)) {
      this.world.setPresence(s.app.id, { status: "offline", activities: [] });
    }
    // With these two codes the bot says goodbye, and Discord ends the session at once.
    if (code === 1000 || code === 1001) {
      return this.#end(s);
    }
    s.expires = setTimeout(() => this.#end(s), 120_000);
    s.expires.unref();
  }

  message(ws: Socket, raw: string | Buffer): void {
    const conn = ws.data.conn!;
    try {
      this.#message(conn, raw);
    } catch (e) {
      console.error(e);
      conn.close(4002, "Decode error.");
    }
  }
  #message(conn: Connection, raw: string | Buffer): void {
    if (Date.now() > conn.got.end) {
      conn.got = { count: 0, end: Date.now() + 60_000 };
    }
    if (++conn.got.count > 120 && this.limits.on) {
      return conn.close(4008, "Rate limited.");
    }
    let p: any;
    try {
      p = parseJson(raw.toString());
    } catch {
      return conn.close(4002, "Decode error.");
    }
    if (typeof p !== "object" || p === null) {
      return conn.close(4002, "Decode error.");
    }
    if (p.op === 1) {
      return conn.send({ op: 11, d: null, s: null, t: null });
    }
    if (p.op === 2) {
      return conn.session
        ? conn.close(4005, "Already authenticated.")
        : this.#identify(conn, p.d ?? {});
    }
    if (p.op === 6) {
      return this.#resume(conn, p.d ?? {});
    }
    if (!conn.session) {
      return conn.close(4003, "Not authenticated.");
    }
    if (p.op === 8) {
      return this.#requestMembers(conn.session, p.d ?? {});
    }
    if (p.op === 3) {
      return this.#setPresence(conn.session, p.d ?? {});
    }
    if (p.op === 4) {
      // discord.py misses the answer if it comes at once. Real Discord is never that fast.
      const s = conn.session;
      return void setTimeout(() => {
        if (this.#sessions.has(s.id)) {
          this.#setVoice(s, p.d ?? {});
        }
      }, 50);
    }
    if (p.op === 31) {
      return this.#requestSounds(conn.session, p.d ?? {});
    }
    if (p.op === 43) {
      return this.#requestChannelInfo(conn.session, p.d ?? {});
    }
    conn.close(4001, "Unknown opcode.");
  }

  #identify(conn: Connection, d: any): void {
    const id = botIdFromToken(String(d.token ?? "").replace(/^Bot /, ""));
    if (!id) {
      return conn.close(4004, "Authentication failed.");
    }
    if (typeof d.intents !== "number") {
      return conn.close(4013, "Invalid intent(s).");
    }
    const [n, total] = Array.isArray(d.shard) ? d.shard : [0, 1];
    if (!Number.isInteger(n) || !Number.isInteger(total) || n < 0 || n >= total) {
      return conn.close(4010, "Invalid shard.");
    }

    let app: App;
    try {
      app = this.world.ensureApp(id);
    } catch {
      return conn.close(4004, "Authentication failed.");
    }
    const refused = d.intents & PRIVILEGED & ~app.privileged_intents;
    if (refused) {
      this.log.add({
        kind: "gateway",
        app_id: id,
        text: "refused: a privileged intent is off in /developers",
      });
      return conn.close(4014, "Disallowed intent(s).");
    }
    conn.payloadCompression = d.compress === true;
    const s = new Session(app, d.intents, [n, total]);
    s.conn = conn;
    conn.session = s;
    s.threshold = Math.min(250, Math.max(50, Number(d.large_threshold) || 50));
    // The bot goes online before its session starts, so that it does not get its own news.
    this.#setPresence(s, {
      status: "online",
      activities: [],
      ...(typeof d.presence === "object" ? d.presence : {}),
    });
    this.#sessions.set(s.id, s);
    const guilds = this.world.guildsOf(id).filter((g) => this.#onShard(s, g.id));
    s.dispatch("READY", {
      v: 10,
      user: wire.selfUser(this.world.users.get(id)!),
      guilds: guilds.map((g) => ({ id: g.id, unavailable: true })),
      session_id: s.id,
      resume_gateway_url: conn.ws.data.url,
      shard: [n, total],
      application: { id, flags: 0 },
      private_channels: [],
      relationships: [],
      presences: [],
      _trace: [],
    });
    this.log.add({ kind: "gateway", app_id: id, text: "connected" });
    for (const g of guilds) {
      const e: WorldEvent = {
        t: "GUILD_CREATE",
        guild_id: g.id,
        only_app: id,
        d: { id: g.id, first: true },
      };
      this.#route(s, e);
      this.#reveal(s, e);
    }
  }

  #resume(conn: Connection, d: any): void {
    const s = this.#sessions.get(String(d.session_id));
    const id = botIdFromToken(String(d.token ?? "").replace(/^Bot /, ""));
    if ((d.seq != null && !Number.isInteger(d.seq)) || d.seq == null) {
      return conn.close(4007, "Invalid seq.");
    }
    if (!s || s.app.id !== id) {
      return conn.send({ op: 9, d: false, s: null, t: null });
    }
    s.conn?.close(4000, "Resumed on another connection.");
    if (s.expires) {
      clearTimeout(s.expires);
    }
    s.expires = null;
    s.conn = conn;
    conn.session = s;
    if (!s.replay(Number(d.seq))) {
      this.#end(s);
      s.conn = conn.session = null;
      return conn.send({ op: 9, d: false, s: null, t: null });
    }
    this.log.add({ kind: "gateway", app_id: id, text: "resumed" });
    s.dispatch("RESUMED", { _trace: [] });
    this.world.setPresence(s.app.id, s.presence);
  }

  #setPresence(s: Session, d: any): void {
    try {
      this.world.setPresence(s.app.id, d);
      s.presence = d;
    } catch (e) {
      this.#refused(s, "presence", e);
    }
  }

  #setVoice(s: Session, d: any): void {
    const guild_id = String(d.guild_id);
    try {
      if (
        this.world.setVoice(s.app.id, guild_id, {
          ...d,
          channel_id: d.channel_id ?? null,
          session_id: s.id,
        })
      ) {
        this.onVoice(s.app.id, guild_id);
      }
    } catch (e) {
      this.#refused(s, "voice", e);
    }
  }
  #requestSounds(s: Session, d: any): void {
    for (const guild_id of [...new Set([d.guild_ids ?? []].flat().map(String))]) {
      if (this.world.member(guild_id, s.app.id) && this.#onShard(s, guild_id)) {
        this.#answer(s, "SOUNDBOARD_SOUNDS", {
          guild_id,
          soundboard_sounds: soundsOf(this.world, guild_id).map((x) => guildSound(this.world, x)),
        });
      }
    }
  }
  /** Gives the channels that have something to tell. */
  #requestChannelInfo(s: Session, d: any): void {
    const guild_id = String(d.guild_id);
    const want = (k: string) => [d.fields ?? []].flat().includes(k);
    const w = this.world;
    if (!w.member(guild_id, s.app.id)) {
      return;
    }
    const channels = w
      .channelsOf(guild_id)
      .filter(
        (c) =>
          (c.type === 2 || c.type === 13) &&
          w.permissions(s.app.id, guild_id, c) & P.VIEW_CHANNEL &&
          ((want("status") && c.status) || (want("voice_start_time") && w.voiceStart.has(c.id))),
      );
    this.#answer(s, "CHANNEL_INFO", {
      guild_id,
      channels: channels.map((c) => ({
        id: c.id,
        ...(want("status") ? { status: c.status ?? null } : {}),
        ...(want("voice_start_time") ? { voice_start_time: w.voiceStart.get(c.id) ?? null } : {}),
      })),
    });
  }
  #answer(s: Session, t: string, d: unknown): void {
    this.log.add({ kind: "event", app_id: s.app.id, t, d });
    s.dispatch(t, d);
  }
  /** Discord ignores a wrong presence or voice request. We also write it in the log. */
  #refused(s: Session, what: string, e: unknown): void {
    if (!(e instanceof ApiError)) {
      throw e;
    }
    this.log.add({
      kind: "gateway",
      app_id: s.app.id,
      text: `${what} request ignored: ${e.message}`,
    });
  }

  #requestMembers(s: Session, d: any): void {
    const guildId = String(Array.isArray(d.guild_id) ? d.guild_id[0] : d.guild_id);
    if (!this.world.member(guildId, s.app.id)) {
      return;
    }
    const limit = this.limits.take(`${s.app.id} members ${guildId}`, 1, 30);
    if (!limit.ok) {
      return s.dispatch("RATE_LIMITED", {
        opcode: 8,
        retry_after: limit.wait,
        meta: { guild_id: guildId, ...(d.nonce ? { nonce: d.nonce } : {}) },
      });
    }
    if (d.query === "" && !d.limit && !(s.intents & I.GUILD_MEMBERS)) {
      return s.conn?.close(4014, "Disallowed intent(s).");
    }
    const ids: string[] | null = d.user_ids ? [d.user_ids].flat().map(String) : null;
    let found = this.world.membersOf(guildId);
    if (ids) {
      found = found.filter((m) => ids.includes(m.user_id));
    } else if (d.query) {
      const q = String(d.query).toLowerCase();
      found = found.filter(
        (m) =>
          (m.nick ?? "").toLowerCase().startsWith(q) ||
          this.world.users.get(m.user_id)!.username.toLowerCase().startsWith(q),
      );
    }
    if (d.limit > 0) {
      found = found.slice(0, Number(d.limit));
    }
    const count = Math.max(1, Math.ceil(found.length / 1000));
    for (let i = 0; i < count; i++) {
      s.dispatch("GUILD_MEMBERS_CHUNK", {
        guild_id: guildId,
        members: found.slice(i * 1000, i * 1000 + 1000).map((m) => wire.member(this.world, m)),
        chunk_index: i,
        chunk_count: count,
        ...(d.presences
          ? {
              presences: found
                .slice(i * 1000, i * 1000 + 1000)
                .filter((m) => this.world.presence(m.user_id).status !== "offline")
                .map((m) => wire.presence(this.world, guildId, m.user_id)),
            }
          : {}),
        ...(d.nonce ? { nonce: d.nonce } : {}),
        ...(ids ? { not_found: ids.filter((x) => !this.world.member(guildId, x)) } : {}),
      });
    }
  }
}
