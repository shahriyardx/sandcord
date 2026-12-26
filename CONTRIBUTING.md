# Contributing

Thank you for your help. Bug reports, ideas and pull requests are all welcome. Your
code gets the same [MIT license](LICENSE) as the project.

## Report a bug

Tell us your library and its version, what you did, and what real Discord does in the
same case. The output of `sandcord log --errors` often shows the cause.

## Set up

You need [Bun](https://bun.sh). The tests with real bots also need
[Node](https://nodejs.org) and [uv](https://docs.astral.sh/uv/).

```bash
bun install
bun run dev      # the server and the page, with live reload
bun run setup    # one time, before the tests
```

| Folder | What it is |
|---|---|
| [`apps/server`](apps/server) | The sandbox: Bun, Hono, SQLite |
| [`apps/web`](apps/web) | The pages: React, Vite, Tailwind, shadcn/ui |
| [`packages`](packages) | What goes to npm and PyPI |
| [`e2e`](e2e) | Tests with real bots |

In the server, `world.ts` has the data and the rules, and each larger feature has its own
file in `features/`. `rest.ts` and `gateway.ts` are what a bot talks to. `control.ts` is
what our own pages and commands talk to.

## Test

```bash
bun run check          # types
bun run test           # everything
bun run test:server    # the server and the pages only, a few seconds
```

- Write a test that fails before you fix a bug or add a feature.
- Do what real Discord does, also for errors. Its
  [documentation](https://docs.discord.com/developers) decides. The tests compare our
  answers with Discord's official API file.
- Something that sandcord cannot do yet answers with 404 and says so. It never answers
  with a server error.
- Never save or log a bot token.

## Make the packages

```bash
bun run package        # npm, and PyPI for your system
bun run package all    # npm, and PyPI for all systems
```

The files go to `dist/`. This uploads nothing.

## Make a release

1. Set the new version in `apps/server/package.json`, `packages/npm/package.json` and
   `packages/pypi/pyproject.toml`.
2. Push a tag with the same version, for example `v0.0.2`.

GitHub then runs the tests, makes the release, and uploads it to npm and PyPI.
