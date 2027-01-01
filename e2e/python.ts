import { join } from "node:path";
/** The Python with the bot libraries. "bun run setup" makes it. */
export const python = join(
  import.meta.dir,
  "py/.venv",
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
);
