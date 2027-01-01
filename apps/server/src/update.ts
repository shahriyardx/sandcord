// Looks if a newer version is out. It sends nothing about the person: it only reads the public page of the package.
import { existsSync } from "node:fs";

const NPM = "https://registry.npmjs.org/sandcord/latest";
const PYPI = "https://pypi.org/pypi/sandcord/json";
export interface Source {
  url: string;
  command: string;
}

/** The folder of the program tells how the person installed it. Nothing for the source code and for Docker. */
export function howToUpdate(
  dir: string,
  exists: (file: string) => boolean = existsSync,
): Source | undefined {
  const at = dir.replaceAll("\\", "/");
  const npm = (command: string) => ({ url: NPM, command });
  const pypi = (command: string) => ({ url: PYPI, command });
  if (at.includes("/archive-v0/")) {
    return pypi("uvx sandcord@latest start");
  }
  if (at.includes("/uv/tools/")) {
    return pypi("uv tool upgrade sandcord");
  }
  if (at.includes("/pipx/")) {
    return pypi("pipx upgrade sandcord");
  }
  if (/\/(site|dist)-packages\//.test(at)) {
    return pypi("pip install --upgrade sandcord");
  }
  if (at.includes("/_npx/")) {
    return npm("npx sandcord@latest start");
  }
  if (at.includes("/.bun/install/global/")) {
    return npm("bun add -g sandcord@latest");
  }
  const end = at.lastIndexOf("/node_modules/");
  // A package.json beside node_modules is a project, so the person did not install it for the whole computer.
  if (end >= 0) {
    return npm(
      exists(`${at.slice(0, end)}/package.json`)
        ? "npm install sandcord@latest"
        : "npm install -g sandcord@latest",
    );
  }
}

/** The newer version, or nothing. It never fails: no internet is normal. */
export async function newer(
  have: string,
  from: Source,
  ask: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<string | undefined> {
  try {
    const answer = await ask(from.url, { signal: AbortSignal.timeout(5000) });
    if (!answer.ok) {
      return;
    }
    const body = (await answer.json()) as { version?: unknown; info?: { version?: unknown } };
    const latest = body.version ?? body.info?.version;
    // The text goes to the terminal, so it must be a plain version.
    if (
      typeof latest === "string" &&
      /^\d+\.\d+\.\d+$/.test(latest) &&
      Bun.semver.order(latest, have) > 0
    ) {
      return latest;
    }
  } catch {
    /* We say nothing, and the next start asks again. */
  }
}
