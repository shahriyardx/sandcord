// Makes programs of one file, with no need for Bun or Node.
//   bun run compile        for this computer
//   bun run compile all    for all systems (Bun downloads its own program for each)
const here = `bun-${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
const all = ["bun-linux-x64", "bun-linux-arm64", "bun-darwin-x64", "bun-darwin-arm64", "bun-windows-x64"];
for (const target of process.argv[2] === "all" ? all : [here]) {
  const outfile = `dist/sandcord-${target.slice(4)}${target.includes("windows") ? ".exe" : ""}`;
  const made = await Bun.build({ entrypoints: ["apps/server/src/cli.ts"], compile: { target: target as Bun.Build.CompileTarget, outfile }, minify: true });
  if (!made.success) { console.error(made.logs.join("\n")); process.exit(1); }
  console.log(`Made ${outfile}`);
}
export {};
