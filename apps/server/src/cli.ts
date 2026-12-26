#!/usr/bin/env bun
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { startServer } from "./server.ts";

const help = `sandcord - a fake Discord on your computer

  sandcord          Start the server
  sandcord help     Show this text

Settings (environment variables):
  SANDCORD_PORT       default 4500
  SANDCORD_HOST       default 127.0.0.1
  SANDCORD_DATA       data folder, default ~/.sandcord
  SANDCORD_PASSWORD   needed if SANDCORD_HOST is not this computer
  SANDCORD_CONTAINER  1 = no password. Only for a container that shares its port with 127.0.0.1`;

const command = process.argv[2] ?? "start";
if (command !== "start") {
  console.log(help);
  process.exit(["help", "--help", "-h"].includes(command) ? 0 : 1);
}
const data = process.env.SANDCORD_DATA ?? join(homedir(), ".sandcord"), port = Number(process.env.SANDCORD_PORT ?? 4500);
try {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("SANDCORD_PORT must be a number from 0 to 65535.");
  mkdirSync(data, { recursive: true });
  const { url } = startServer({
    port, host: process.env.SANDCORD_HOST, dbPath: join(data, "sandcord.db"), password: process.env.SANDCORD_PASSWORD,
    container: process.env.SANDCORD_CONTAINER === "1",
  });
  const bot = url.replace("0.0.0.0", "127.0.0.1"), page = bot.replace("127.0.0.1", "localhost");
  console.log(`sandcord is running.\n\n  Discord:     ${page}/\n  Admin:       ${page}/admin\n  Developers:  ${page}/developers\n  Bot address: ${bot}\n\nPress Ctrl+C to stop.`);
} catch (e) {
  console.error(`sandcord could not start: ${(e as Error).message}`);
  process.exit(1);
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));
