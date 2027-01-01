"use strict";
const { spawnSync } = require("node:child_process");
const dns = require("node:dns");
const net = require("node:net");
const tls = require("node:tls");
const { createRequire } = require("node:module");
const path = require("node:path");
const { promisify } = require("node:util");

const DEFAULT_URL = "http://127.0.0.1:4500";
const BLOCKED =
  /(^|\.)(discord\.com|discord\.gg|discordapp\.com|discordapp\.net|discord\.media)\.?$/i;
let connected = false;

function connect(url) {
  if (connected || (process.env.SANDCORD || "").toLowerCase() === "off") {
    return;
  }
  url = (url || process.env.SANDCORD_URL || DEFAULT_URL).replace(/\/+$/, "");
  if (!isRunning(url)) {
    throw new Error(
      `sandcord is not running at ${url}. Start it: run 'sandcord start' in a terminal.`,
    );
  }
  blockDiscord(url);
  const found = patchDiscordJs(url);
  connected = true;
  console.error(`[sandcord] This bot uses the Discord sandbox at ${url}`);
  if (!found) {
    console.error(
      "[sandcord] discord.js was not found. Only fetch() goes to sandcord. All other calls to real Discord are blocked.",
    );
  }
}

/** A second process does the check, because connect() must finish before the bot's next line. BUN_BE_BUN: a bot made with "bun build --compile" must not start itself here. */
function isRunning(url) {
  const code = `fetch(process.argv[1] + "/sandcord/health", { signal: AbortSignal.timeout(3000) })
    .then((r) => r.json()).then((j) => process.exit(j.sandcord === true ? 0 : 1), () => process.exit(1))`;
  return (
    spawnSync(process.execPath, ["-e", code, url], {
      env: { ...process.env, NODE_OPTIONS: "", BUN_BE_BUN: "1" },
    }).status === 0
  );
}

const blockedError = (host) => new Error(`sandcord blocked a connection to real Discord (${host})`);

const hostOf = (target) => {
  try {
    return new URL(target?.url ?? target).hostname;
  } catch {
    return "";
  }
};
const check = (target) => {
  if (BLOCKED.test(hostOf(target))) {
    throw blockedError(hostOf(target));
  }
};

/** Gives the sandcord address for a real Discord address, or the same address for all others. */
function redirect(target, url) {
  // Voice libraries always use wss://, and sandcord has no encryption.
  if (
    `${target?.url ?? target}`.startsWith(`wss://${new URL(url).host}/voice`) &&
    url.startsWith("http:")
  ) {
    return `${target}`.replace("wss:", "ws:");
  }
  if (!BLOCKED.test(hostOf(target))) {
    return target;
  }
  const u = new URL(target.url ?? target);
  if (/^(cdn\.|media\.)/.test(u.hostname)) {
    return `${url}/cdn${u.pathname}${u.search}`;
  }
  if (u.hostname.startsWith("gateway")) {
    return `${url.replace(/^http/, "ws")}/gateway${u.search}`;
  }
  if (/^\/(api|oauth2|\.well-known)(\/|$)/.test(u.pathname)) {
    return `${url}${u.pathname}${u.search}`;
  }
  throw blockedError(u.hostname);
}

/** Safety: this process must not reach real Discord. */
function blockDiscord(url) {
  const real = dns.lookup;
  const realAsync = dns.promises.lookup;
  dns.lookup = function lookup(host, options, callback) {
    if (!BLOCKED.test(host)) {
      return real.call(dns, host, options, callback);
    }
    const done = typeof options === "function" ? options : callback;
    process.nextTick(done, blockedError(host));
  };
  const lookupAsync = async (host, options) => {
    if (BLOCKED.test(host)) {
      throw blockedError(host);
    }
    return realAsync.call(dns.promises, host, options);
  };
  // The "ws" package in Node opens the line of wss:// here. For sandcord it must be a plain line.
  const { hostname, port } = new URL(url);
  const realTls = tls.connect;
  if (url.startsWith("http:")) {
    tls.connect = function connect(...args) {
      const o = args[0];
      return o && typeof o === "object" && o.host === hostname && String(o.port) === (port || "80")
        ? net.connect(o)
        : realTls.apply(tls, args);
    };
  }

  dns.lookup[promisify.custom] = lookupAsync;
  dns.promises.lookup = lookupAsync;

  // Bun does not use dns.lookup, so fetch and WebSocket have their own check.
  // ponytail: Bun locks Bun.fetch, so a bot that calls Bun.fetch("https://discord.com/...") by that name is not caught.
  const realFetch = globalThis.fetch;
  if (realFetch) {
    globalThis.fetch = Object.assign(async (target, init) => {
      const to = redirect(target, url);
      return realFetch(
        to !== target && target instanceof Request ? new Request(to, target) : to,
        init,
      );
    }, realFetch);
  }
  if (globalThis.WebSocket) {
    globalThis.WebSocket = class extends globalThis.WebSocket {
      constructor(target, ...rest) {
        super(redirect(target, url), ...rest);
      }
    };
  }
}

/** Changes each copy of discord.js's packages that the bot can load. Returns how many copies of @discordjs/rest it found. */
function patchDiscordJs(url) {
  if (process.versions.bun) {
    patchAll("@discordjs/voice", (voice) => patchVoice(voice, url));
  }
  return patchAll("@discordjs/rest", (rest) => patchRest(rest, url));
}
function patchAll(name, patch) {
  const main = path.resolve(process.argv[1] || "index.js");
  const files = new Set();
  // The bot can start as "node bot.js", as "node .", or from another program such as pm2.
  for (const from of [main, path.join(main, "index.js"), path.resolve("index.js")]) {
    const here = createRequire(from);
    const find = (load) => {
      try {
        files.add(load().resolve(name));
      } catch (e) {
        if (e.code !== "MODULE_NOT_FOUND") {
          throw e;
        }
      }
    };
    find(() => here);
    // The bot can have its own copy next to the copy inside discord.js.
    find(() => createRequire(here.resolve("discord.js")));
  }
  for (const file of files) {
    patch(require(file));
    // "import" and "require" load two different files of the same package.
    const other = file.endsWith(".mjs")
      ? file.replace(/\.mjs$/, ".js")
      : file.replace(/\.js$/, ".mjs");
    try {
      patch(require(other));
    } catch (e) {
      // Old Node versions cannot load it here. The bot then stops with a clear "blocked" error.
      if (!["MODULE_NOT_FOUND", "ERR_REQUIRE_ESM"].includes(e.code)) {
        throw e;
      }
    }
  }
  return files.size;
}

/** In Bun, no code can see how "ws" opens wss://. So this puts a plain connection in its place. */
function patchVoice({ Networking }, url) {
  const make = Networking?.prototype.createWebSocket;
  if (make) {
    Networking.prototype.createWebSocket = function (...args) {
      const line = make.apply(this, args);
      const old = line.ws;
      const to = old && redirect(old.url, url);
      if (!old || to === old.url) {
        return line;
      }
      line.ws = new old.constructor(to);
      for (const event of ["onmessage", "onopen", "onerror", "onclose"]) {
        line.ws[event] = old[event];
        old[event] = () => {};
      }
      old.close();
      return line;
    };
  }
}

function patchRest({ DefaultRestOptions, REST }, url) {
  const point = (options) => {
    options.api = `${url}/api`;
    options.cdn = options.mediaProxy = `${url}/cdn`;
    const send = options.makeRequest;
    options.makeRequest = async (target, init) => {
      check(target);
      return send(target, init);
    };
  };
  point(DefaultRestOptions);
  // A client that exists already has the old address. Its first request changes it.
  const request = REST.prototype.request;
  REST.prototype.request = function (options) {
    if (BLOCKED.test(hostOf(this.options.api))) {
      point(this.options);
    }
    return request.call(this, options);
  };
}

exports.connect = connect;
