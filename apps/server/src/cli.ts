#!/usr/bin/env bun
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { version } from "../package.json";
import { codeOf, command, FLAGS, HELP } from "./client.ts";
import { line, problem, screen, update } from "./screen.ts";
import { startServer } from "./server.ts";
import { howToUpdate, newer } from "./update.ts";

/** Color only for a person who looks at it. NO_COLOR turns it off: https://no-color.org */
const colors = (out: { isTTY?: boolean }) =>
  !!out.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";

const help = `sandcord ${version} - a Discord sandbox on your computer

  sandcord start [flags]             Start it. Then use the other commands in a second terminal

  -p, --port <number>     The port. Default 4500
      --host <address>    Who can open it. Default 127.0.0.1: this computer only
      --password <text>   Needed if --host lets other computers in
  -d, --data <folder>     Where the data is. Default ~/.sandcord
  -t, --temp              Start empty, on a free port, and keep nothing. Good for tests
  -o, --open              Open the page in your browser

  sandcord help, sandcord --version

${HELP}

The environment works too: SANDCORD_PORT, SANDCORD_HOST, SANDCORD_PASSWORD, SANDCORD_DATA, SANDCORD_URL.
SANDCORD_NO_UPDATE_CHECK=1 stops the look for a newer version at the start.`;

const stop = (why: string, title?: string): never => {
  console.error(problem(why, colors(process.stderr), title));
  process.exit(1);
};
const START = {
  host: { type: "string" },
  data: { type: "string", short: "d" },
  temp: { type: "boolean", short: "t" },
  open: { type: "boolean", short: "o" },
} as const;
function read() {
  try {
    const {
      values,
      positionals: [name, ...words],
    } = parseArgs({
      allowPositionals: true,
      options: {
        ...START,
        ...FLAGS,
        port: { type: "string", short: "p" },
        password: { type: "string" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (name === "start" && words.length) {
      throw new Error(`"start" takes no other word: ${words.join(" ")}`);
    }
    const odd = Object.keys(values).find((k) => k in (name === "start" ? FLAGS : START));
    if (name && odd) {
      throw new Error(`"${name}" has no flag --${odd}.`);
    }
    return { flags: values, name, words };
  } catch (e) {
    return stop(`${(e as Error).message}\nSee sandcord --help.`, "sandcord did not understand");
  }
}
const { flags, name, words } = read();
const env = process.env;
if (flags.version) {
  console.log(version);
  process.exit(0);
}
if (flags.help || !name || name === "help") {
  console.log(help);
  process.exit(0);
}
if (!Bun.semver.satisfies(Bun.version, ">=1.4.0")) {
  stop(`sandcord needs Bun 1.4 or newer, and this is Bun ${Bun.version}. Run: bun upgrade`);
}
if (name !== "start") {
  try {
    process.exit(await command(name, words, flags, (text) => console.log(text)));
  } catch (e) {
    // A program that asked for JSON also gets its errors as JSON.
    if (flags.json) {
      console.log(JSON.stringify({ ok: false, error: (e as Error).message }));
    } else {
      console.error(
        problem((e as Error).message, colors(process.stderr), `sandcord ${name} did not work`),
      );
    }
    process.exit(codeOf(e));
  }
}

const temp = flags.temp ? mkdtempSync(join(tmpdir(), "sandcord-")) : undefined;
if (temp) {
  process.on("exit", () => rmSync(temp, { recursive: true, force: true }));
}
const data = temp ?? flags.data ?? env.SANDCORD_DATA ?? join(homedir(), ".sandcord");
const given = flags.port ?? (temp ? undefined : env.SANDCORD_PORT) ?? (temp ? "0" : "4500");
const port = Number(given);
let goodbye: (() => Promise<void>) | undefined;
// 1 = no password. Only for a container that shares its port with 127.0.0.1.
const container = env.SANDCORD_CONTAINER === "1";
if (!/^\d+$/.test(given) || port > 65535) {
  stop(`--port must be a number from 0 to 65535, not "${given}".`);
}
try {
  mkdirSync(data, { recursive: true });
  const { url, log, world, gateway } = startServer({
    port,
    host: flags.host ?? env.SANDCORD_HOST,
    dbPath: join(data, "sandcord.db"),
    password: flags.password ?? env.SANDCORD_PASSWORD,
    container,
  });
  goodbye = () => gateway.goodbye();
  const bot = url.replace("0.0.0.0", "127.0.0.1");
  const page = bot.replace("127.0.0.1", "localhost");
  const color = colors(process.stdout);
  const home = homedir();
  console.log(
    screen(
      {
        version,
        page,
        bot,
        data: temp ? "temporary" : data.startsWith(home) ? data.replace(home, "~") : data,
      },
      {
        art: !!process.stdout.isTTY && process.env.TERM !== "dumb",
        color,
        width: process.stdout.columns || 80,
      },
    ),
  );
  // Only for a person who looks at it. Tests and scripts get no extra line, and make no request.
  const from =
    process.stdout.isTTY && !env.CI && !env.SANDCORD_NO_UPDATE_CHECK
      ? howToUpdate(import.meta.dir)
      : undefined;
  if (from) {
    void newer(version, from).then((latest) => {
      if (latest) {
        console.log(update(latest, version, from.command, color));
      }
    });
  }
  log.onEntry((e) => {
    if (e.kind === "gateway") {
      console.log(line(e.at, world.users.get(e.app_id ?? "")?.username ?? "A bot", e.text, color));
    }
  });
  if (flags.open) {
    const cmd =
      process.platform === "darwin"
        ? ["open"]
        : process.platform === "win32"
          ? ["cmd", "/c", "start", ""]
          : ["xdg-open"];
    try {
      Bun.spawn([...cmd, page], { stdout: "ignore", stderr: "ignore" }).unref();
    } catch {
      console.error("No browser found. Open the address yourself.");
    }
  }
} catch (e) {
  const { code, message } = e as Error & { code?: string };
  stop(
    code === "EADDRINUSE"
      ? `port ${port} is in use. Is sandcord running already? Or choose another one: sandcord start --port ${port + 1}`
      : message,
  );
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // A bot that does not read must not keep the program open.
    setTimeout(() => process.exit(0), 500);
    void (goodbye?.() ?? Promise.resolve()).finally(() => process.exit(0));
  });
}
