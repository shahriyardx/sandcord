<h1><img src="assets/banner.png" alt="sandcord: a fake Discord on your own computer. Test your bot with no alt account."></h1>

- Use the bot library that you already have, and start your bot as usual.
- Act as any member: join, write, click buttons, use commands, kick, ban, boost.
- See each event and API call live.
- No login, no internet, no real servers.

## Start

You need [Bun](https://bun.sh).

```bash
bun install
bun start
```

| Page | What it is for |
|---|---|
| <http://localhost:4500> | The Discord window. Right-click things to see what you can do |
| <http://localhost:4500/admin> | Simulate events, see the live log |
| <http://localhost:4500/developers> | Your bots, tokens and intents |

## Connect your bot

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

**discord.py, py-cord, disnake, nextcord**

These have no option for the address, so they need a small helper:

```bash
pip install -e /path/to/sandcord/packages/sandcord-python
```

```python
import sandcord
sandcord.connect()  # before the code that makes the bot
```

discord.js bots that use voice need the helper too:
`npm install /path/to/sandcord/packages/sandcord-js`, then
`import { connect } from "sandcord"; connect();`.

The [guide](docs/guide.md) has the rest: Docker, other languages, "Log in with
Discord", other computers, and the limits.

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

```bash
bun run dev     # server and page, with live reload
bun run setup   # one time, before the tests
bun run test
```

| Folder | What it is |
|---|---|
| `apps/server` | The fake Discord: Bun, Hono, SQLite |
| `apps/web` | The pages: React, Vite, Tailwind, shadcn/ui |
| `packages` | The helpers for JavaScript and Python |
| `e2e` | Tests with real bots |
