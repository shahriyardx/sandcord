// The line that says that a newer version is out.
import { expect, test } from "bun:test";
import { update } from "../src/screen.ts";
import { howToUpdate, newer } from "../src/update.ts";

const npm = howToUpdate("/usr/lib/node_modules/sandcord/app")!;
const pip = howToUpdate("/home/ann/bot/.venv/lib/python3.13/site-packages/sandcord/app")!;
const says =
  (body: unknown, status = 200) =>
  async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

test("each way to install has its own command", () => {
  const command = (dir: string, project = false) => howToUpdate(dir, () => project)?.command;
  expect(command("/usr/lib/node_modules/sandcord/app")).toBe("npm install -g sandcord@latest");
  expect(command("C:\\Users\\ann\\AppData\\Roaming\\npm\\node_modules\\sandcord\\app")).toBe(
    "npm install -g sandcord@latest",
  );
  expect(command("/home/ann/bot/node_modules/sandcord/app", true)).toBe(
    "npm install sandcord@latest",
  );
  expect(command("/home/ann/.npm/_npx/286688265d708591/node_modules/sandcord/app", true)).toBe(
    "npx sandcord@latest start",
  );
  expect(command("/home/ann/.bun/install/global/node_modules/sandcord/app", true)).toBe(
    "bun add -g sandcord@latest",
  );
  expect(command("/home/ann/bot/.venv/lib/python3.13/site-packages/sandcord/app")).toBe(
    "pip install --upgrade sandcord",
  );
  expect(
    command("/home/ann/.local/share/uv/tools/sandcord/lib/python3.13/site-packages/sandcord/app"),
  ).toBe("uv tool upgrade sandcord");
  expect(
    command("/home/ann/.cache/uv/archive-v0/q8oX/lib/python3.13/site-packages/sandcord/app"),
  ).toBe("uvx sandcord@latest start");
  expect(
    command("/home/ann/.local/share/pipx/venvs/sandcord/lib/python3.13/site-packages/sandcord/app"),
  ).toBe("pipx upgrade sandcord");
  // The source code and the Docker image have no package to update.
  expect(command("/home/ann/sandcord/apps/server/src")).toBeUndefined();
});
test("it asks the place that the person installed from", async () => {
  const asked: string[] = [];
  const ask = (body: unknown) => async (url: string) => {
    asked.push(url);
    return Response.json(body);
  };
  expect(await newer("0.0.5", npm, ask({ version: "0.0.6" }))).toBe("0.0.6");
  expect(await newer("0.0.5", pip, ask({ info: { version: "0.0.10" } }))).toBe("0.0.10");
  expect(asked).toEqual([
    "https://registry.npmjs.org/sandcord/latest",
    "https://pypi.org/pypi/sandcord/json",
  ]);
});
test("no newer version, no internet or a strange answer: it says nothing", async () => {
  for (const version of ["0.0.5", "0.0.4", "", "\x1b[2J9.9.9", "9.9.9\n", 7, null]) {
    expect(await newer("0.0.5", npm, says({ version }))).toBeUndefined();
  }
  for (const answer of [
    says("<html>"),
    says(null),
    says({ version: "9.9.9" }, 500),
    async () => {
      throw new Error("no internet");
    },
  ]) {
    expect(await newer("0.0.5", npm, answer)).toBeUndefined();
  }
});
test("the line names both versions and the command", () => {
  expect(update("0.0.6", "0.0.5", "npm install -g sandcord@latest", false)).toBe(
    "  ▲ sandcord 0.0.6 is out. You have 0.0.5. Update: npm install -g sandcord@latest",
  );
});
