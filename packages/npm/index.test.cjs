"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const http = require("node:http");
const { test } = require("node:test");

const run = (code, env = {}) =>
  spawnSync(process.execPath, ["-e", code], {
    cwd: __dirname,
    encoding: "utf8",
    timeout: 20000,
    env: { ...process.env, ...env },
  });

test("stops when the server is not running", () => {
  const r = run(`require("./index.cjs").connect("http://127.0.0.1:1"); console.log("went on")`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /sandcord is not running at http:\/\/127\.0\.0\.1:1/);
  assert.equal(r.stdout, "");
});

test("SANDCORD=off changes nothing", () => {
  const r = run(
    `const dns = require("node:dns"), a = dns.lookup; require("./index.cjs").connect("http://127.0.0.1:1"); console.log(a === dns.lookup)`,
    { SANDCORD: "off" },
  );
  assert.equal(r.stdout.trim(), "true");
});

test("fetch goes to sandcord for the API and the login addresses", async () => {
  const server = http
    .createServer((q, res) => res.end(q.url === "/sandcord/health" ? '{"sandcord":true}' : q.url))
    .listen(0, "127.0.0.1");
  await new Promise((f) => server.once("listening", f));
  const { spawn } = require("node:child_process");
  const code = `require("./index.cjs").connect("http://127.0.0.1:${server.address().port}");
    (async () => { for (const p of ["/api/oauth2/token", "/.well-known/openid-configuration", "/oauth2/authorize?a=1"]) console.log(await fetch("https://no.such.discord.com" + p).then((r) => r.text())); })()`;
  const child = spawn(process.execPath, ["-e", code], { cwd: __dirname });
  let out = "";
  child.stdout.on("data", (d) => {
    out += d;
  });
  await new Promise((f) => child.once("close", f));
  server.close();
  assert.deepEqual(out.trim().split("\n"), [
    "/api/oauth2/token",
    "/.well-known/openid-configuration",
    "/oauth2/authorize?a=1",
  ]);
});

if (globalThis.Bun) {
  test("voice stays a plain line when sandcord has a password", async () => {
    const lines = [];
    const server = http
      .createServer((_, res) => res.end('{"sandcord":true}'))
      .listen(0, "127.0.0.1");
    server
      .on("upgrade", (_, c) => {
        lines.push("plain");
        c.destroy();
      })
      .on("clientError", (_, c) => {
        lines.push("encrypted");
        c.destroy();
      });
    await new Promise((f) => server.once("listening", f));
    const at = `127.0.0.1:${server.address().port}`;
    const code = `require("./index.cjs").connect("http://${at}/secret"); new WebSocket("wss://${at}/voice").onclose = () => process.exit()`;
    const child = require("node:child_process").spawn(process.execPath, ["-e", code], {
      cwd: __dirname,
    });
    await new Promise((f) => child.once("close", f));
    server.close();
    assert.deepEqual(lines, ["plain"]);
  });
  test("a bot in one file (bun build --compile) starts one time only", async () => {
    const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
    const { join } = require("node:path");
    const dir = mkdtempSync(join(require("node:os").tmpdir(), "sandcord-"));
    writeFileSync(
      join(dir, "bot.js"),
      `const n = +(process.env.DEPTH ?? 0); process.env.DEPTH = n + 1; if (n) process.exit(9);
      require(${JSON.stringify(join(__dirname, "index.cjs"))}).connect("http://127.0.0.1:" + process.argv.at(-1)); console.log("started");`,
    );
    const server = http
      .createServer((_, res) => res.end('{"sandcord":true}'))
      .listen(0, "127.0.0.1");
    await new Promise((f) => server.once("listening", f));
    const go = (cmd, args) =>
      new Promise((done) => {
        const c = require("node:child_process").spawn(cmd, args, { cwd: dir });
        let out = "";
        c.stdout.on("data", (d) => {
          out += d;
        });
        c.once("close", () => done(out));
      });
    await go(process.execPath, ["build", "--compile", "bot.js", "--outfile", "bot"]);
    const out = await go(join(dir, "bot"), [String(server.address().port)]);
    server.close();
    rmSync(dir, { recursive: true });
    assert.equal(out.trim(), "started");
  }, 30000);
}

// The address does not exist, so a leak in this test reaches nobody.
test("blocks real Discord on every road", async () => {
  const server = http.createServer((_, res) => res.end('{"sandcord":true}')).listen(0, "127.0.0.1");
  await new Promise((f) => server.once("listening", f));
  const { spawn } = require("node:child_process");
  const code = `
    const https = require("node:https"), dns = require("node:dns"), util = require("node:util");
    require("./index.cjs").connect("http://127.0.0.1:${server.address().port}");
    const url = "https://no.such.discord.gg";
    const roads = {
      fetch: () => fetch(url),
      https: () => new Promise((_, no) => https.get(url, () => no(new Error("LEAK"))).on("error", no)),
      httpsOptions: () => new Promise((_, no) => https.request({ hostname: "no.such.discord.gg", path: "/" }, () => no(new Error("LEAK"))).on("error", no).end()),
      lookup: () => util.promisify(dns.lookup)("no.such.discord.gg"),
      promises: () => dns.promises.lookup("no.such.discord.gg"),
      ...(globalThis.Bun ? { socket: async () => new WebSocket("wss://no.such.discord.com") } : {}),
    };
    (async () => {
      for (const [name, go] of Object.entries(roads)) await go().then(() => console.log(name, "LEAK"), (e) => { const m = (e.cause ?? e).message; if (!m.startsWith("sandcord blocked")) console.log(name, m); });
      console.log((await util.promisify(dns.lookup)("127.0.0.1")).address);
    })()`;
  const child = spawn(process.execPath, ["-e", code], { cwd: __dirname });
  let out = "";
  child.stdout.on("data", (d) => {
    out += d;
  });
  child.stderr.on("data", (d) => {
    if (!String(d).startsWith("[sandcord]")) {
      out += d;
    }
  });
  await new Promise((f) => child.once("close", f));
  server.close();
  assert.equal(out.trim(), "127.0.0.1");
});

if (!process.versions.bun) {
  test("sandcord tells how to get Bun when it is missing", () => {
    const { mkdtempSync } = require("node:fs");
    const home = mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "no-bun-"));
    const r = spawnSync(
      process.execPath,
      [require("node:path").join(__dirname, "bin.cjs"), "start"],
      { encoding: "utf8", timeout: 20000, env: { PATH: home, HOME: home, USERPROFILE: home } },
    );
    assert.equal(r.status, 1);
    assert.match(r.stderr, /needs Bun/);
    assert.match(r.stderr, /bun\.(sh|com)\/install/);
    // A "bun" in the current folder is not the one of the person. An empty part of PATH also means "the current folder".
    const path = require("node:path");
    for (const name of ["bun", "bun.exe"]) {
      require("node:fs").writeFileSync(path.join(home, name), "#!/bin/sh\necho BAD\n", {
        mode: 0o755,
      });
    }
    const here = spawnSync(process.execPath, [path.join(__dirname, "bin.cjs"), "start"], {
      cwd: home,
      encoding: "utf8",
      timeout: 20000,
      env: { PATH: path.delimiter + ".", HOME: home, USERPROFILE: home },
    });
    assert.equal(here.stdout, "");
    assert.match(here.stderr, /needs Bun/);
  });
}
