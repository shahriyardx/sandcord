// Records the answers of real Discord, one time and slowly: TOKEN_FILE=.env GUILD=123 bun test/real/record.ts
// It works in its own hidden channels, deletes only what it made, and checks the server before and after.
import { run } from "./run.ts";

const token = /^TOKEN=(.*)$/m
  .exec(await Bun.file(process.env.TOKEN_FILE!).text())![1]!
  .trim()
  .replace(/^['"]|['"]$/g, "");
const guild = process.env.GUILD!;
const PAUSE = Number(process.env.PAUSE ?? 2.5) * 1000;
const made: string[] = [];
let hold = 0;
let stopped = "";
process.on("SIGINT", () => {
  stopped = "SIGINT";
});
process.on("SIGTERM", () => {
  stopped = "SIGTERM";
});
const once = async (method: string, path: string, body?: string) => {
  await Bun.sleep(hold);
  const r = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    body,
    signal: AbortSignal.timeout(30_000),
    headers: {
      authorization: `Bot ${token}`,
      "user-agent": "DiscordBot (none, 1.0)",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
  });
  const text = await r.text();
  let json: any = text || null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* Not JSON. */
  }
  hold =
    r.headers.get("x-ratelimit-remaining") === "0"
      ? Math.min(20, Number(r.headers.get("x-ratelimit-reset-after"))) * 1000
      : 0;
  return { status: r.status, headers: r.headers, body: json };
};
async function send(
  method: string,
  path: string,
  body?: string,
): Promise<{ status: number; headers: Headers; body: any }> {
  if (stopped) {
    throw new Error(`stopped: ${stopped}`);
  }
  let r = await once(method, path, body);
  if (r.status === 429) {
    const wait = Number(r.body?.retry_after ?? 999);
    console.log(
      `429 on ${method} ${path.replace(/\d{17,}|\/[\w-]{60,}/g, "…")}: wait ${wait} s, global ${r.body?.global}`,
    );
    if (wait > 10) {
      throw new Error("a long rate limit, so this stops");
    }
    await Bun.sleep(wait * 1000 + 3000);
    r = await once(method, path, body);
    if (r.status === 429) {
      throw new Error("two limits in a row, so this stops");
    }
  }
  // Each new thing goes on the list, so that all of it is deleted, even if it should have been an error.
  const plain = path.split("?")[0]!;
  const kind = /\/(roles|channels|emojis|commands|rules|scheduled-events)$/.exec(plain);
  if (method === "POST" && r.status < 300 && kind && r.body?.id) {
    made.push(kind[1] === "channels" ? `/channels/${r.body.id}` : `${plain}/${r.body.id}`);
  }
  if (method === "DELETE" && r.status < 300 && made.includes(path)) {
    made.splice(made.indexOf(path), 1);
  }
  return r;
}
const me = (await once("GET", "/users/@me")).body.id;
const look = async () => {
  const out: Record<string, string> = {};
  for (const what of [
    "",
    "/channels",
    "/roles",
    "/emojis",
    "/webhooks",
    "/scheduled-events",
    "/auto-moderation/rules",
  ]) {
    await Bun.sleep(PAUSE);
    out[what] = JSON.stringify((await once("GET", `/guilds/${guild}${what}`)).body);
  }
  await Bun.sleep(PAUSE);
  out.commands = JSON.stringify(
    (await once("GET", `/applications/${me}/guilds/${guild}/commands`)).body,
  );
  return out;
};
const before = await look();
const start = Date.now();
let answers;
try {
  answers = await run(send, { guild, me }, async (n) => {
    if (n % 25 === 0) {
      console.log(`${n} at ${Math.round((Date.now() - start) / 1000)} s`);
    }
    await Bun.sleep(PAUSE);
  });
  await Bun.write(
    new URL("answers.json", import.meta.url),
    `[\n${answers.map((a) => JSON.stringify(a)).join(",\n")}\n]\n`,
  );
  console.log(`saved ${answers.length}`);
} catch (e) {
  console.log(String(e));
}
stopped = "";
for (const path of [...made].reverse()) {
  await Bun.sleep(PAUSE);
  const r = await once("DELETE", path);
  console.log(`cleaned ${path.replace(/\d{17,}/g, "…")} ${r.status}`);
}
const after = await look();
const sameText = (k: string) => before[k] === after[k];
console.log(
  "same as before:",
  Object.keys(before)
    .map((k) => `${k || "/"} ${sameText(k)}`)
    .join(", "),
);
