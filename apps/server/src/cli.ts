#!/usr/bin/env bun
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { version } from "../package.json";
import { line, problem, screen } from "./screen.ts";
import { startServer } from "./server.ts";

/** Color only for a person who looks at it. NO_COLOR turns it off: https://no-color.org */
const colors = (out: { isTTY?: boolean }) => !!out.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";

const help = `sandcord ${version} - a fake Discord on your computer

  sandcord start [flags]   Start it
  sandcord help            Show this text

Flags of start:

  -p, --port <number>     The port. Default 4500
      --host <address>    Who can open it. Default 127.0.0.1: this computer only
      --password <text>   Needed if --host lets other computers in
  -d, --data <folder>     Where the data is. Default ~/.sandcord
  -o, --open              Open the page in your browser
  -v, --version
  -h, --help

The environment works too: SANDCORD_PORT, SANDCORD_HOST, SANDCORD_PASSWORD, SANDCORD_DATA.`;

const stop = (why: string): never => { console.error(problem(why, colors(process.stderr))); process.exit(1); };
function read() {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: {
      port: { type: "string", short: "p" }, host: { type: "string" }, password: { type: "string" }, data: { type: "string", short: "d" },
      open: { type: "boolean", short: "o" }, version: { type: "boolean", short: "v" }, help: { type: "boolean", short: "h" },
    } });
    const [command = "help", ...rest] = positionals;
    if (command === "help" && !values.version) values.help = true;
    else if (rest.length || !["start", "help"].includes(command)) throw new Error(`Unknown command "${positionals.join(" ")}".`);
    return values;
  } catch (e) { return stop(`${(e as Error).message}\nSee sandcord --help.`); }
}
const flags = read(), env = process.env;
if (flags.help) { console.log(help); process.exit(0); }
if (flags.version) { console.log(version); process.exit(0); }

const data = flags.data ?? env.SANDCORD_DATA ?? join(homedir(), ".sandcord"), given = flags.port ?? env.SANDCORD_PORT ?? "4500", port = Number(given);
// 1 = no password. Only for a container that shares its port with 127.0.0.1.
const container = env.SANDCORD_CONTAINER === "1";
if (!/^\d+$/.test(given) || port > 65535) stop(`--port must be a number from 0 to 65535, not "${given}".`);
try {
  mkdirSync(data, { recursive: true });
  const { url, log, world } = startServer({ port, host: flags.host ?? env.SANDCORD_HOST, dbPath: join(data, "sandcord.db"), password: flags.password ?? env.SANDCORD_PASSWORD, container });
  const bot = url.replace("0.0.0.0", "127.0.0.1"), page = bot.replace("127.0.0.1", "localhost");
  const color = colors(process.stdout), home = homedir();
  console.log(screen({ version, page, bot, data: data.startsWith(home) ? data.replace(home, "~") : data }, { art: !!process.stdout.isTTY && process.env.TERM !== "dumb", color, width: process.stdout.columns || 80 }));
  log.onEntry((e) => { if (e.kind === "gateway") console.log(line(e.at, world.users.get(e.app_id ?? "")?.username ?? "A bot", e.text, color)); });
  if (flags.open) {
    const cmd = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["cmd", "/c", "start", ""] : ["xdg-open"];
    try { Bun.spawn([...cmd, page], { stdout: "ignore", stderr: "ignore" }).unref(); } catch { console.error("No browser found. Open the address yourself."); }
  }
} catch (e) {
  const { code, message } = e as Error & { code?: string };
  stop(code === "EADDRINUSE" ? `port ${port} is in use. Is sandcord running already? Or choose another one: sandcord start --port ${port + 1}` : message);
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));
