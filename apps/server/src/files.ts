import type { Database } from "bun:sqlite";
import zlib from "node:zlib";
import { ApiError } from "./types.ts";

export const MAX_FILE = 20 * 1024 * 1024;

/** File contents, in the same database file as all other data. */
export class Files {
  constructor(private db: Database) {
    db.run(
      "CREATE TABLE IF NOT EXISTS file (key TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL)",
    );
  }
  put(key: string, type: string, bytes: Uint8Array): void {
    if (bytes.length > MAX_FILE) {
      throw new ApiError(413, 40005, "Request entity too large");
    }
    this.db.query("INSERT OR REPLACE INTO file VALUES (?, ?, ?)").run(key, type, bytes);
  }
  get(key: string) {
    return this.db
      .query<{ type: string; bytes: Uint8Array }, [string]>(
        "SELECT type, bytes FROM file WHERE key = ?",
      )
      .get(key);
  }
  delete(key: string): void {
    this.db.query("DELETE FROM file WHERE key = ?").run(key);
  }
  clear(): void {
    this.db.run("DELETE FROM file");
  }

  /** Reads a picture from a data URI. */
  image(dataUri: unknown, field: string, max = MAX_FILE): { type: string; bytes: Uint8Array } {
    const m = /^data:(image\/(?:png|jpeg|jpg|gif|webp|avif));base64,([A-Za-z0-9+/=\s]+)$/.exec(
      String(dataUri),
    );
    const bytes = m && new Uint8Array(Buffer.from(m[2]!, "base64"));
    if (!m || !imageSize(bytes!)) {
      throw new ApiError(400, 50035, "Invalid Form Body", {
        [field]: { _errors: [{ code: "BASE_TYPE_REQUIRED", message: "This field is required" }] },
      });
    }
    if (bytes!.length > max) {
      throw new ApiError(400, 50035, "Invalid Form Body", {
        [field]: {
          _errors: [
            {
              code: "BINARY_TYPE_MAX_SIZE",
              message: `File cannot be larger than ${max / 1024} kb.`,
            },
          ],
        },
      });
    }
    return { type: m[1]!, bytes: bytes! };
  }

  /** Stores a picture that came as a data URI. Gives its hash, or null for "remove the picture". */
  putImage(kind: string, ownerId: string, dataUri: unknown): string | null {
    if (dataUri === null || dataUri === "") {
      return null;
    }
    const { type, bytes } = this.image(dataUri, kind);
    const hash = new Bun.CryptoHasher("md5").update(bytes).digest("hex");
    this.put(`${kind}/${ownerId}/${hash}`, type, bytes);
    return hash;
  }

  response(key: string, filename?: string): Response {
    const f = this.get(key);
    if (!f) {
      return new Response("Not found", { status: 404 });
    }
    const inline = /^(image|video|audio)\//.test(f.type) || f.type === "text/plain";
    return new Response(f.bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "content-type": f.type,
        // Uploaded files must never run as a page on our own address.
        "content-security-policy":
          "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'",
        "x-content-type-options": "nosniff",
        "cache-control": "private, max-age=31536000, immutable",
        ...(filename
          ? { "content-disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"` }
          : {}),
      },
    });
  }
}

/** Reads the size from the start of a PNG, GIF, JPEG or WebP file. */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const text = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  try {
    if (text(1, 3) === "PNG") {
      return { width: v.getUint32(16), height: v.getUint32(20) };
    }
    if (text(0, 3) === "GIF") {
      return { width: v.getUint16(6, true), height: v.getUint16(8, true) };
    }
    if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") {
      const kind = text(12, 4);
      if (kind === "VP8X") {
        return {
          width: (v.getUint32(24, true) & 0xffffff) + 1,
          height: ((v.getUint32(26, true) >> 8) & 0xffffff) + 1,
        };
      }
      if (kind === "VP8L") {
        const n = v.getUint32(21, true);
        return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 };
      }
      return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
    }
    if (v.getUint16(0) === 0xffd8) {
      for (let at = 2; ; ) {
        const marker = v.getUint16(at);
        if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
          return { width: v.getUint16(at + 7), height: v.getUint16(at + 5) };
        }
        at += 2 + v.getUint16(at + 2);
      }
    }
  } catch (e) {
    if (!(e instanceof RangeError)) {
      throw e;
    }
  }
  return null;
}

const COLORS = [0x5865f2, 0x747f8d, 0x3ba55c, 0xfaa61a, 0xed4245, 0xeb459e];
/** The picture of a user who has none: our own drawing, as a PNG, because bots put it into welcome cards. */
export function defaultAvatar(n: number): Response {
  const size = 128;
  const color = COLORS[n % COLORS.length]!;
  const rows = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0, at = 0; y < size; y++) {
    rows[at++] = 0;
    for (let x = 0; x < size; x++) {
      const head = (x - 64) ** 2 + (y - 50) ** 2 < 22 ** 2;
      const body = ((x - 64) / 42) ** 2 + ((y - 112) / 34) ** 2 < 1 && y < 112;
      at = rows.writeUIntBE(head || body ? 0xffffff : color, at, 3);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8);
    out.writeUInt32BE(data.length, 0);
    out.writeUInt32BE(zlib.crc32(body), 4);
    return Buffer.concat([out.subarray(0, 4), body, out.subarray(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const png = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", head),
    chunk("IDAT", zlib.deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return new Response(png, {
    headers: { "content-type": "image/png", "cache-control": "max-age=86400" },
  });
}
