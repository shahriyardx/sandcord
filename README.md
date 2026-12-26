<h1><img src="assets/banner.png" alt="sandcord: a Discord sandbox on your own computer. Test your bot with no alt account."></h1>

- Use the bot library that you already have, and start your bot as usual.
- Act as any member: join, write, click buttons, use commands, kick, ban, boost.
- See each event and API call live.
- No login, no internet, no real servers.

## Start

```bash
uvx sandcord start    # with Python
npx sandcord start    # with Node
```

To keep it, use `uv tool install sandcord`, `pipx install sandcord` or
`npm install -g sandcord`, and run
`sandcord start`.

| Page | What it is for |
|---|---|
| <http://localhost:4500> | The Discord window. Right-click things to see what you can do |
| <http://localhost:4500/admin> | Simulate events, see the live log |
| <http://localhost:4500/developers> | Your bots, tokens and intents |

| Flag | |
|---|---|
| `-p`, `--port` | The port. Default 4500 |
| `--host` | Who can open it. Default: this computer only |
| `--password` | Needed if other computers can open it |
| `-d`, `--data` | Where the data is. Default `~/.sandcord` |
| `-t`, `--temp` | Start empty, on a free port, and keep nothing. Good for tests |
| `-o`, `--open` | Open the page in your browser |

## Connect your bot

Show your library the address of sandcord. Remove the lines to go back to real Discord.

**hikari**

```python
bot = hikari.GatewayBot(token, rest_url="http://127.0.0.1:4500/api/v10")
```

**discord.js**

```js
const client = new Client({
  intents: [/* your intents */],
  rest: { api: "http://127.0.0.1:4500/api", cdn: "http://127.0.0.1:4500/cdn" },
});
```

**discord.py**

```python
import discord, yarl

discord.http.Route.BASE = "http://127.0.0.1:4500/api/v10"
discord.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
discord.gateway.DiscordWebSocket.DEFAULT_GATEWAY = yarl.URL("ws://127.0.0.1:4500/gateway")
```

The [guide](docs/guide.md) has py-cord, disnake, nextcord, other languages, voice
bots, Docker, "Log in with Discord", and the limits.

## Test from the terminal

You, a script or an AI agent can do everything with commands, too:

```bash
sandcord join dave --expect "Welcome dave!"
sandcord send "#general" "!ping" --as bob --wait
sandcord run /ban user:dave --as alice
sandcord click "Open" --as bob
```

They show what the bot did, and fail if it did nothing. See the
[guide](docs/guide.md#test-from-the-terminal), or `sandcord help`.

## What you can test

| | |
|---|---|
| **Servers** | Members, roles, permissions, channels, threads, forums, invites, boosts, audit log |
| **Messages** | Embeds, polls, stickers, reactions, replies, forwards, webhooks |
| **Commands** | Slash commands, buttons, menus, forms, command permissions |
| **Moderation** | AutoMod, timeouts, bans, slow mode, rate limits, server rules |
| **Voice** | Join, play and record real sound, soundboard, stages |
| **Money** | Products, purchases and subscriptions, with no real money |

## Work on sandcord

You need [Bun](https://bun.sh).

```bash
bun install
bun run dev       # server and page, with live reload
bun run setup     # one time, before the tests
bun run test
bun run package   # makes the files for npm and PyPI
```

| Folder | What it is |
|---|---|
| `apps/server` | The Discord sandbox: Bun, Hono, SQLite |
| `apps/web` | The pages: React, Vite, Tailwind, shadcn/ui |
| `packages` | What goes to npm and PyPI |
| `e2e` | Tests with real bots |
