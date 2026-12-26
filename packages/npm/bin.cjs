#!/usr/bin/env node
// Starts sandcord. It runs on Bun, which the person installs. That keeps this package small.
"use strict";
const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const path = require("node:path");

const win = process.platform === "win32";
function findBun() {
  if (process.versions.bun) return process.execPath;
  // A terminal that was open before the install of Bun does not find it yet. This is where the installer puts it.
  const usual = path.join(process.env.BUN_INSTALL || path.join(homedir(), ".bun"), "bin", win ? "bun.exe" : "bun"), name = path.basename(usual);
  return !(process.env.PATH || "").split(path.delimiter).some((dir) => dir && existsSync(path.join(dir, name))) && existsSync(usual) ? usual : "bun";
}

const app = spawn(findBun(), [path.join(__dirname, "app", "cli.js"), ...process.argv.slice(2)], { stdio: "inherit" });
app.on("error", (e) => {
  console.error(e.code !== "ENOENT" ? `sandcord could not start Bun: ${e.message}` : `sandcord needs Bun, and Bun is not installed. Install it, then run sandcord again:

  ${win ? 'powershell -c "irm bun.sh/install.ps1 | iex"' : "curl -fsSL https://bun.sh/install | bash"}

More ways: https://bun.sh/docs/installation`);
  process.exit(1);
});
// Ctrl+C reaches both programs. This one waits for the other. On Windows, kill() would end it with no goodbye to the bots.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { if (!win) app.kill(signal); });
app.on("exit", (code, signal) => process.exit(signal ? 0 : code));
