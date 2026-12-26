"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const http = require("node:http");
const { test } = require("node:test");

const run = (code, env = {}) =>
  spawnSync(process.execPath, ["-e", code], { cwd: __dirname, encoding: "utf8", timeout: 20000, env: { ...process.env, ...env } });

test("stops when the server is not running", () => {
  const r = run(`require("./index.cjs").connect("http://127.0.0.1:1"); console.log("went on")`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /fakecord is not running at http:\/\/127\.0\.0\.1:1/);
  assert.equal(r.stdout, "");
});

test("FAKECORD=off changes nothing", () => {
  const r = run(`const dns = require("node:dns"), a = dns.lookup; require("./index.cjs").connect("http://127.0.0.1:1"); console.log(a === dns.lookup)`, { FAKECORD: "off" });
  assert.equal(r.stdout.trim(), "true");
});

test("blocks real Discord", async () => {
  const server = http.createServer((_, res) => res.end('{"fakecord":true}')).listen(0, "127.0.0.1");
  await new Promise((f) => server.once("listening", f));
  const { spawn } = require("node:child_process");
  const code = `require("./index.cjs").connect("http://127.0.0.1:${server.address().port}");
    fetch("https://gateway.discord.gg").then(() => console.log("LEAK"), (e) => console.log((e.cause ?? e).message))`;
  const child = spawn(process.execPath, ["-e", code], { cwd: __dirname });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  await new Promise((f) => child.once("close", f));
  server.close();
  assert.equal(out.trim(), "fakecord blocked a connection to real Discord (gateway.discord.gg)");
});
