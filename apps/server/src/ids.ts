const EPOCH = 1420070400000n;
let last = 0n;

/** A new Discord id. Ids always go up, so they also sort by age. */
export function newId(): string {
  const id = (BigInt(Date.now()) - EPOCH) << 22n;
  last = id > last ? id : last + 1n;
  return last.toString();
}

/** Like JSON.parse, but keeps large whole numbers as text. discord.py sends ids as numbers, and JavaScript rounds those. */
export function parseJson(text: string): any {
  // A body with its own "toString" could break every String(...) that reads it, so those keys are dropped.
  return JSON.parse(text, ((key: string, value: unknown, context: { source?: string }) =>
    key === "toString" || key === "valueOf" || key === "__proto__"
      ? undefined
      : typeof value === "number" &&
          !Number.isSafeInteger(value) &&
          /^\d+$/.test(context?.source ?? "")
        ? context.source
        : value) as any);
}

export const isId = (v: unknown): v is string => typeof v === "string" && /^\d{17,20}$/.test(v);

/** Reads the bot id from a token. Returns null if the token does not have Discord's format. */
export function botIdFromToken(token: string): string | null {
  const m = /^([\w-]{22,30})\.[\w-]+\.[\w-]+$/.exec(token);
  if (!m) {
    return null;
  }
  const id = Buffer.from(m[1]!, "base64url").toString("latin1");
  return isId(id) ? id : null;
}

export function makeToken(botId: string): string {
  const rand = (n: number) =>
    Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString("base64url");
  return `${Buffer.from(botId).toString("base64url")}.${rand(4)}.${rand(28)}`;
}

/** Reads a time from a request. One with no time zone is UTC, as in Discord. JavaScript takes the zone of this computer. */
/** JSON for bots. Discord writes a time as 2026-01-01T10:00:00.123000+00:00, and Python 3.10 cannot read the short form with a Z. */
const TIME =
  /"(timestamp|expiry|premium_since|start|end|\w+_(?:at|timestamp|time|until|start|end))":"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3})Z"/g;
export const toJson = (data: unknown): string =>
  JSON.stringify(data)?.replace(TIME, '"$1":"$2000+00:00"');
export const readTime = (v: unknown): number => {
  const s = String(v);
  return Date.parse(/T[\d:.]+$/.test(s) ? `${s}Z` : s);
};
