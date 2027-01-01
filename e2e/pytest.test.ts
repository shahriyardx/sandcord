// The Python test helper, with a real bot of each library.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { python } from "./python.ts";

const py = join(import.meta.dir, "py");
const dir = join(py, "helper");
const helper = join(import.meta.dir, "../packages/pypi");
/** Without our own SANDCORD_URL, so that the helper must start its own sandcord. */
const run = async (cmd: string[], env: Record<string, string> = {}) => {
  const { SANDCORD_URL: _, TOKEN: __, ...mine } = process.env;
  const p = Bun.spawn([...cmd, "-p", "no:cacheprovider", "-q"], {
    cwd: dir,
    env: { ...mine, ...env } as any,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { code, text: out + err };
};
const good = (r: { code: number; text: string }) => {
  if (r.code) {
    throw new Error(r.text.slice(-6000));
  }
};
for (const [name, bot] of [
  ["discord.py", "discordpy_bot.py"],
  ["hikari", "hikari_bot.py"],
] as const) {
  test.concurrent(
    `pytest: everyday tests with ${name}`,
    async () =>
      good(
        await run([
          python,
          "-m",
          "pytest",
          "test_everyday.py",
          "test_lost.py",
          "--sandcord-bot",
          join(py, bot),
        ]),
      ),
    90_000,
  );
}
test.concurrent(
  "pytest: all that people can do",
  async () =>
    good(
      await run([
        python,
        "-m",
        "pytest",
        "test_people.py",
        "--sandcord-bot",
        join(py, "discordpy_bot.py"),
      ]),
    ),
  90_000,
);
for (const [lib, version] of [
  ["discord", "py-cord==2.8.1"],
  ["disnake", "disnake==2.12.2"],
  ["nextcord", "nextcord==3.2.0"],
] as const) {
  test.concurrent(
    `pytest: ${version}`,
    async () =>
      good(
        await run(
          [
            "uv",
            "run",
            "-q",
            "--no-project",
            "-p",
            "3.13",
            "--with",
            version,
            "--with",
            "audioop-lts",
            "--with",
            "pytest",
            "--with-editable",
            helper,
            "python",
            "-m",
            "pytest",
            "test_fork.py",
            "--sandcord-bot",
            join(py, "fork_bot.py"),
          ],
          { LIB: lib },
        ),
      ),
    90_000,
  );
}
test.concurrent("pytest: a failed test says why", async () => {
  const r = await run([
    python,
    "-m",
    "pytest",
    "broken.py",
    "--sandcord-bot",
    join(py, "discordpy_bot.py"),
  ]);
  expect(r.code).toBe(1);
  expect(r.text).toContain('dave does not see "Hello dave!"');
  expect(r.text).toContain("Welcome dave!"); // What the bot wrote in its place.
  expect(r.text).toContain("403"); // The error that Discord gave.
  expect(r.text).toContain("Forbidden"); // The output of the bot.
}, 60_000);
test.concurrent("pytest: a bot that does not start says why, and settings can be in a file", async () => {
  const here = mkdtempSync(join(tmpdir(), "sandcord-pytest-"));
  try {
    writeFileSync(
      join(here, "bot.py"),
      'import os\nraise SystemExit("my bot is broken " + os.environ["COLOR"] + str("TOKEN" in os.environ))',
    );
    writeFileSync(
      join(here, "pytest.ini"),
      "[pytest]\nsandcord_bot = bot.py\nsandcord_env =\n    COLOR=red\n",
    );
    writeFileSync(join(here, "test_a.py"), "def test_a(sandbox):\n    pass\n");
    const r = await run([python, "-m", "pytest", here]);
    expect(r.code).toBe(1);
    expect(r.text).toContain("my bot is broken redTrue");
    writeFileSync(join(here, "pytest.ini"), "[pytest]\n");
    expect((await run([python, "-m", "pytest", here])).text).toContain("sandcord_bot");
  } finally {
    rmSync(here, { recursive: true });
  }
}, 60_000);
