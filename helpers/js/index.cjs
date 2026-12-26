"use strict";
const { spawnSync } = require("node:child_process");
const dns = require("node:dns");
const { createRequire } = require("node:module");
const path = require("node:path");

const DEFAULT_URL = "http://127.0.0.1:4500";
const BLOCKED = /(^|\.)(discord\.com|discord\.gg|discordapp\.com|discordapp\.net)\.?$/i;
let connected = false;

function connect(url) {
  if (connected || (process.env.FAKECORD || "").toLowerCase() === "off") return;
  url = (url || process.env.FAKECORD_URL || DEFAULT_URL).replace(/\/+$/, "");
  if (!isRunning(url)) throw new Error(`fakecord is not running at ${url}. Start it with: fakecord start`);
  blockDiscord();
  patchDiscordJs(url);
  connected = true;
  console.error(`[fakecord] This bot uses the FAKE Discord at ${url}`);
}

/** A second process does the check, because connect() must finish before the bot's next line. */
function isRunning(url) {
  const code = `fetch(process.argv[1] + "/fakecord/health", { signal: AbortSignal.timeout(3000) })
    .then((r) => r.json()).then((j) => process.exit(j.fakecord === true ? 0 : 1), () => process.exit(1))`;
  return spawnSync(process.execPath, ["-e", code, url], { env: { ...process.env, NODE_OPTIONS: "" } }).status === 0;
}

const blockedError = (host) => new Error(`fakecord blocked a connection to real Discord (${host})`);

/** Safety: this process must not reach real Discord. */
function blockDiscord() {
  const real = dns.lookup;
  dns.lookup = function lookup(host, options, callback) {
    if (!BLOCKED.test(host)) return real.call(dns, host, options, callback);
    const done = typeof options === "function" ? options : callback;
    process.nextTick(done, blockedError(host));
  };
  // Bun does not use dns.lookup for fetch and WebSocket.
  if (!process.versions.bun) return;
  const hostOf = (target) => { try { return new URL(target?.url ?? target).hostname; } catch { return ""; } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async (target, init) => {
    if (BLOCKED.test(hostOf(target))) throw blockedError(hostOf(target));
    return realFetch(target, init);
  }, realFetch);
  globalThis.WebSocket = class extends globalThis.WebSocket {
    constructor(target, ...rest) {
      if (BLOCKED.test(hostOf(target))) throw blockedError(hostOf(target));
      super(target, ...rest);
    }
  };
}

function patchDiscordJs(url) {
  const missing = (e) => { if (e.code !== "MODULE_NOT_FOUND") throw e; };
  const patch = (load) => {
    const defaults = load("@discordjs/rest").DefaultRestOptions;
    defaults.api = `${url}/api`;
    defaults.cdn = defaults.mediaProxy = `${url}/cdn`;
  };
  const bot = createRequire(path.resolve(process.argv[1] || "index.js"));
  // The bot can have its own copy of @discordjs/rest next to the copy inside discord.js.
  try { patch(bot); } catch (e) { missing(e); }
  try { patch(createRequire(bot.resolve("discord.js"))); } catch (e) { missing(e); }
}

exports.connect = connect;
