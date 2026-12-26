#!/usr/bin/env node
// Starts sandcord. It runs on Bun, and npm installs the Bun program for this system next to it.
"use strict";
const { spawn } = require("node:child_process");
const { existsSync, readdirSync } = require("node:fs");
const path = require("node:path");

function findBun() {
  if (process.versions.bun) return process.execPath;
  const cpu = process.arch === "arm64" ? "aarch64" : process.arch, os = process.platform === "win32" ? "windows" : process.platform;
  // Alpine Linux and some others use musl in place of glibc.
  const musl = os === "linux" && existsSync("/lib") && readdirSync("/lib").some((f) => f.startsWith("ld-musl-")) ? "-musl" : "";
  try { return path.join(path.dirname(require.resolve(`@oven/bun-${os}-${cpu}${musl}/package.json`)), "bin", os === "windows" ? "bun.exe" : "bun"); } catch { return "bun"; }
}

const app = spawn(findBun(), [path.join(__dirname, "app", "cli.js"), ...process.argv.slice(2)], { stdio: "inherit" });
app.on("error", () => {
  console.error("sandcord could not start: the Bun program for this system is missing. Install sandcord again without --omit=optional, or install Bun: https://bun.sh");
  process.exit(1);
});
// Ctrl+C reaches both programs. This one waits for the other. On Windows, kill() would end it with no goodbye to the bots.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { if (process.platform !== "win32") app.kill(signal); });
app.on("exit", (code, signal) => process.exit(signal ? 0 : code));
