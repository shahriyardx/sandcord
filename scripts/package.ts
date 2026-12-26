// Makes the files for npm and PyPI in dist/. It uploads nothing.
//   bun run package        npm, and PyPI for this computer
//   bun run package all    npm, and PyPI for all systems
import { rmSync } from "node:fs";
import { join } from "node:path";
import { version } from "../apps/server/package.json";
import npm from "../packages/npm/package.json";

const root = join(import.meta.dir, ".."), dist = join(root, "dist"), pypi = join(root, "packages/pypi");
const python = /^version = "(.*)"$/m.exec(await Bun.file(join(pypi, "pyproject.toml")).text())?.[1];
if (npm.version !== version || python !== version) throw new Error(`The versions differ: server ${version}, npm ${npm.version}, PyPI ${python}.`);

// The oldest system that the Bun program supports.
const TAGS: Record<string, string> = { "linux-x64": "manylinux_2_17_x86_64", "linux-arm64": "manylinux_2_17_aarch64", "darwin-x64": "macosx_13_0_x86_64", "darwin-arm64": "macosx_13_0_arm64", "windows-x64": "win_amd64" };
const here = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`, all = process.argv[2] === "all";
rmSync(dist, { recursive: true, force: true });
await Bun.$`bun run compile ${all ? "all" : []}`.cwd(root);
// npm gets the server as one script, and the Bun program comes as its own package.
const app = join(root, "packages/npm/app");
rmSync(app, { recursive: true, force: true });
const made = await Bun.build({ entrypoints: [join(root, "apps/server/src/cli.ts")], outdir: app, target: "bun", minify: true });
if (!made.success) throw new Error(made.logs.join("\n"));
await Bun.$`npm pack --silent --pack-destination ${dist}`.cwd(join(root, "packages/npm"));
for (const target of all ? Object.keys(TAGS) : [here]) {
  if (!TAGS[target]) throw new Error(`There is no PyPI name for ${target}.`);
  const program = join(dist, `sandcord-${target}${target.startsWith("windows") ? ".exe" : ""}`);
  await Bun.$`uv build --quiet --wheel --out-dir ${dist} ${pypi}`.env({ ...process.env, SANDCORD_PROGRAM: program, SANDCORD_TAG: TAGS[target] });
}
console.log(`Ready in ${dist}`);
