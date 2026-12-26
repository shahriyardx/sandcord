"use strict";
const { spawnSync } = require("node:child_process");
const dns = require("node:dns");
const { createRequire } = require("node:module");
const path = require("node:path");
const { promisify } = require("node:util");

const DEFAULT_URL = "http://127.0.0.1:4500";
const BLOCKED = /(^|\.)(discord\.com|discord\.gg|discordapp\.com|discordapp\.net)\.?$/i;
let connected = false;

function connect(url) {
  if (connected || (process.env.FAKECORD || "").toLowerCase() === "off") return;
  url = (url || process.env.FAKECORD_URL || DEFAULT_URL).replace(/\/+$/, "");
  if (!isRunning(url)) throw new Error(`fakecord is not running at ${url}. Start it with: fakecord start`);
  blockDiscord(url);
  const found = patchDiscordJs(url);
  connected = true;
  console.error(`[fakecord] This bot uses the FAKE Discord at ${url}`);
  if (!found) console.error("[fakecord] discord.js was not found. Only fetch() goes to fakecord. All other calls to real Discord are blocked.");
}

/** A second process does the check, because connect() must finish before the bot's next line. */
function isRunning(url) {
  const code = `fetch(process.argv[1] + "/fakecord/health", { signal: AbortSignal.timeout(3000) })
    .then((r) => r.json()).then((j) => process.exit(j.fakecord === true ? 0 : 1), () => process.exit(1))`;
  return spawnSync(process.execPath, ["-e", code, url], { env: { ...process.env, NODE_OPTIONS: "" } }).status === 0;
}

const blockedError = (host) => new Error(`fakecord blocked a connection to real Discord (${host})`);

const hostOf = (target) => { try { return new URL(target?.url ?? target).hostname; } catch { return ""; } };
const check = (target) => { if (BLOCKED.test(hostOf(target))) throw blockedError(hostOf(target)); };

/** Gives the fakecord address for a real Discord address, or the same address for all others. */
function redirect(target, url) {
  if (!BLOCKED.test(hostOf(target))) return target;
  const u = new URL(target.url ?? target);
  if (/^(cdn\.|media\.)/.test(u.hostname)) return `${url}/cdn${u.pathname}${u.search}`;
  if (u.hostname.startsWith("gateway")) return `${url.replace(/^http/, "ws")}/gateway${u.search}`;
  if (u.pathname.startsWith("/api")) return `${url}${u.pathname}${u.search}`;
  throw blockedError(u.hostname);
}

/** Safety: this process must not reach real Discord. */
function blockDiscord(url) {
  const real = dns.lookup, realAsync = dns.promises.lookup;
  dns.lookup = function lookup(host, options, callback) {
    if (!BLOCKED.test(host)) return real.call(dns, host, options, callback);
    const done = typeof options === "function" ? options : callback;
    process.nextTick(done, blockedError(host));
  };
  const lookupAsync = async (host, options) => {
    if (BLOCKED.test(host)) throw blockedError(host);
    return realAsync.call(dns.promises, host, options);
  };
  dns.lookup[promisify.custom] = lookupAsync;
  dns.promises.lookup = lookupAsync;

  // Bun does not use dns.lookup, so fetch and WebSocket have their own check.
  // ponytail: Bun locks Bun.fetch, so a bot that calls Bun.fetch("https://discord.com/...") by that name is not caught.
  const realFetch = globalThis.fetch;
  if (realFetch) globalThis.fetch = Object.assign(async (target, init) => {
    const to = redirect(target, url);
    return realFetch(to !== target && target instanceof Request ? new Request(to, target) : to, init);
  }, realFetch);
  if (globalThis.WebSocket) globalThis.WebSocket = class extends globalThis.WebSocket {
    constructor(target, ...rest) { super(redirect(target, url), ...rest); }
  };
}

/** Changes each copy of @discordjs/rest that the bot can load. Returns how many it found. */
function patchDiscordJs(url) {
  const main = path.resolve(process.argv[1] || "index.js"), files = new Set();
  // The bot can start as "node bot.js", as "node .", or from another program such as pm2.
  for (const from of [main, path.join(main, "index.js"), path.resolve("index.js")]) {
    const here = createRequire(from);
    const find = (load) => { try { files.add(load().resolve("@discordjs/rest")); } catch (e) { if (e.code !== "MODULE_NOT_FOUND") throw e; } };
    find(() => here);
    // The bot can have its own copy next to the copy inside discord.js.
    find(() => createRequire(here.resolve("discord.js")));
  }
  for (const file of files) {
    patchRest(require(file), url);
    // "import" and "require" load two different files of the same package.
    const other = file.endsWith(".mjs") ? file.replace(/\.mjs$/, ".js") : file.replace(/\.js$/, ".mjs");
    try { patchRest(require(other), url); } catch (e) {
      // Old Node versions cannot load it here. The bot then stops with a clear "blocked" error.
      if (!["MODULE_NOT_FOUND", "ERR_REQUIRE_ESM"].includes(e.code)) throw e;
    }
  }
  return files.size;
}

function patchRest({ DefaultRestOptions, REST }, url) {
  const point = (options) => {
    options.api = `${url}/api`;
    options.cdn = options.mediaProxy = `${url}/cdn`;
    const send = options.makeRequest;
    options.makeRequest = async (target, init) => { check(target); return send(target, init); };
  };
  point(DefaultRestOptions);
  // A client that exists already has the old address. Its first request changes it.
  const request = REST.prototype.request;
  REST.prototype.request = function (options) {
    if (BLOCKED.test(hostOf(this.options.api))) point(this.options);
    return request.call(this, options);
  };
}

exports.connect = connect;
