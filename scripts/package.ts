// Makes the files for npm and PyPI in dist/. It uploads nothing. Both have the same app, and both need Bun on the computer.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { version } from "../apps/server/package.json";
import npm from "../packages/npm/package.json";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");
const pypi = join(root, "packages/pypi");
const app = join(root, "packages/npm/app");
const python = /^version = "(.*)"$/m.exec(await Bun.file(join(pypi, "pyproject.toml")).text())?.[1];
if (npm.version !== version || python !== version) {
  throw new Error(`The versions differ: server ${version}, npm ${npm.version}, PyPI ${python}.`);
}

for (const old of [dist, app]) {
  rmSync(old, { recursive: true, force: true });
}
await Bun.$`bun run build`.cwd(root);
const made = await Bun.build({
  entrypoints: [join(root, "apps/server/src/cli.ts")],
  outdir: app,
  target: "bun",
  minify: true,
});
if (!made.success) {
  throw new Error(made.logs.join("\n"));
}
await Bun.$`mkdir -p ${dist}`;
await Bun.$`npm pack --silent --pack-destination ${dist}`.cwd(join(root, "packages/npm"));
await Bun.$`uv build --quiet --wheel --out-dir ${dist} ${pypi}`;
console.log(`Ready in ${dist}`);
