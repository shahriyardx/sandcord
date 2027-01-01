#!/usr/bin/env node
// Starts sandcord. It runs on Bun, which the person installs. That keeps this package small.
"use strict";
const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const path = require("node:path");

const win = process.platform === "win32";
function findBun() {
  if (process.versions.bun) {
    return process.execPath;
  }
  // We look for it here, because Windows looks in the current folder first, and a strange folder could hold a bad "bun".
  // The last place is where the installer puts it. A terminal that was open before the install does not have it in PATH.
  const folders = [
    ...(process.env.PATH || "").split(path.delimiter),
    path.join(process.env.BUN_INSTALL || path.join(homedir(), ".bun"), "bin"),
  ];
  return folders
    .filter((f) => path.isAbsolute(f))
    .map((f) => path.join(f, win ? "bun.exe" : "bun"))
    .find((f) => existsSync(f));
}

const bun = findBun();
if (!bun) {
  console.error(`sandcord needs Bun, and Bun is not installed. Install it, then run sandcord again:

  ${win ? 'powershell -c "irm bun.sh/install.ps1 | iex"' : "curl -fsSL https://bun.sh/install | bash"}

More ways: https://bun.sh/docs/installation`);
  process.exit(1);
}
const app = spawn(bun, [path.join(__dirname, "app", "cli.js"), ...process.argv.slice(2)], {
  stdio: "inherit",
});
app.on("error", (e) => {
  console.error(`sandcord could not start Bun: ${e.message}`);
  process.exit(1);
});
// Ctrl+C reaches both programs. This one waits for the other. On Windows, kill() would end it with no goodbye to the bots.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (!win) {
      app.kill(signal);
    }
  });
}
app.on("exit", (code, signal) => process.exit(signal ? 0 : code));
