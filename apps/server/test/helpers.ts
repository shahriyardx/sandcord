import zlib from "node:zlib";
import { startServer } from "../src/server.ts";
import { check } from "./spec.ts";

export const BOT = "111111111111111111";
export const TOKEN = `${Buffer.from(BOT).toString("base64url")}.abcdef.not-a-real-token`;

export function setup() {
  const s = startServer({ port: 0 });
  const guild = s.world.guilds.values().next().value!;
  const api = async (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const r = await fetch(`${s.url}/api/v10${path}`, {
      method,
      headers: {
        authorization: `Bot ${TOKEN}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await r.text();
    const json = text ? JSON.parse(text) : null;
    if (r.ok) {
      const problems = check(method, path, r.status, json);
      if (problems.length) {
        throw new Error(problems.slice(0, 12).join("\n"));
      }
    }
    return { status: r.status, headers: r.headers, body: json };
  };
  const userId = (name: string) => [...s.world.users.values()].find((u) => u.username === name)!.id;
  return { ...s, guildId: guild.id, channelId: guild.system_channel_id!, api, userId };
}

/** A small gateway client. It keeps all payloads and lets a test wait for one. */
export class Client {
  got: any[] = [];
  ws: WebSocket;
  closed: Promise<number>;
  #waiting: (() => void)[] = [];
  constructor(url: string, compress?: "zlib-stream" | "zstd-stream") {
    this.ws = new WebSocket(
      `${url.replace("http", "ws")}/gateway?v=10&encoding=json${compress ? `&compress=${compress}` : ""}`,
    );
    this.ws.binaryType = "arraybuffer";
    const stream =
      compress === "zlib-stream"
        ? zlib.createInflate()
        : compress
          ? zlib.createZstdDecompress()
          : null;
    const add = (text: string) => {
      this.got.push(JSON.parse(text));
      this.#waiting.forEach((f) => f());
    };
    stream?.on("data", (c: Buffer) => add(c.toString()));
    this.ws.onmessage = (e) => {
      if (stream) {
        stream.write(Buffer.from(e.data as ArrayBuffer));
      } else {
        add(
          typeof e.data === "string"
            ? e.data
            : zlib.inflateSync(Buffer.from(e.data as ArrayBuffer)).toString(),
        );
      }
    };
    this.closed = new Promise((done) => {
      this.ws.onclose = (e) => done(e.code);
    });
  }
  send(op: number, d: unknown) {
    this.ws.send(JSON.stringify({ op, d }));
  }
  async wait(match: (p: any) => boolean): Promise<any> {
    for (let left = 40; left > 0; left--) {
      const hit = this.got.find(match);
      if (hit) {
        return hit;
      }
      await Promise.race([new Promise<void>((f) => this.#waiting.push(f)), Bun.sleep(50)]);
    }
    throw new Error(`No match. Got: ${this.got.map((p) => p.t ?? `op ${p.op}`).join(", ")}`);
  }
  event(t: string) {
    return this.wait((p) => p.t === t);
  }
  async login(intents: number, extra: object = {}, token = TOKEN) {
    await this.wait((p) => p.op === 10);
    this.send(2, { token, intents, properties: {}, ...extra });
    return this;
  }
}
