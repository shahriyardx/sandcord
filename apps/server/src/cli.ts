#!/usr/bin/env bun
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { startServer } from "./server.ts";

const help = `fakecord - a fake Discord on your computer

  fakecord start    Start the server

Settings (environment variables):
  FAKECORD_PORT       default 4500
  FAKECORD_HOST       default 127.0.0.1
  FAKECORD_DATA       data folder, default ~/.fakecord
  FAKECORD_PASSWORD   needed if FAKECORD_HOST is not this computer`;

if (process.argv[2] !== "start") {
  console.log(help);
  process.exit(process.argv[2] === undefined || process.argv[2] === "help" ? 0 : 1);
}
const data = process.env.FAKECORD_DATA ?? join(homedir(), ".fakecord");
mkdirSync(data, { recursive: true });
try {
  const { url } = startServer({
    port: Number(process.env.FAKECORD_PORT ?? 4500), host: process.env.FAKECORD_HOST,
    dbPath: join(data, "fakecord.db"), password: process.env.FAKECORD_PASSWORD,
  });
  console.log(`fakecord is running.\n\n  Admin page:  ${url}/admin\n  Bot address: ${url}\n\nPress Ctrl+C to stop.`);
} catch (e) {
  console.error(`fakecord could not start: ${(e as Error).message}`);
  process.exit(1);
}
