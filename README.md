<p align="center">
  <img src="assets/banner.png" alt="sandcord: a Discord sandbox on your own computer. Test your bot with no alt account." width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-uvx-f2b456?style=flat-square&labelColor=1c1b20&logo=python&logoColor=white" alt="Python: uvx">
  <img src="https://img.shields.io/badge/Node-npx-f2b456?style=flat-square&labelColor=1c1b20&logo=nodedotjs&logoColor=white" alt="Node: npx">
  <img src="https://img.shields.io/badge/Discord%20API-v10-f2b456?style=flat-square&labelColor=1c1b20" alt="Discord API v10">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#connect-your-bot">Connect your bot</a> ·
  <a href="#test-from-the-terminal">Terminal</a> ·
  <a href="docs/guide.md">Guide</a>
</p>

---

sandcord is a Discord that runs on your computer. Your real bot connects to it and
works as always. You play everyone else: join as a new member, click its buttons, use
its commands, get banned. No alt account, no test server, no internet.

<p align="center">
  <img src="assets/window.png" alt="The sandcord window. A bot has welcomed a new member, and a right-click menu shows what you can do with this person" width="92%">
</p>

## Quick start

```bash
uvx sandcord start    # Python
npx sandcord start    # Node
```

Open <http://localhost:4500>, and right-click anything to see what you can do.
The live log is at [`/admin`](http://localhost:4500/admin), and your bots are at
[`/developers`](http://localhost:4500/developers).

## Connect your bot

Tell your library where sandcord is. Your token stays the same. Remove the lines to go
back to real Discord.

<details open>
<summary><b>discord.py</b></summary>

```python
import discord, yarl

discord.http.Route.BASE = "http://127.0.0.1:4500/api/v10"
discord.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
discord.gateway.DiscordWebSocket.DEFAULT_GATEWAY = yarl.URL("ws://127.0.0.1:4500/gateway")
```

</details>

<details>
<summary><b>discord.js</b></summary>

```js
const client = new Client({
  intents: [/* your intents */],
  rest: { api: "http://127.0.0.1:4500/api", cdn: "http://127.0.0.1:4500/cdn" },
});
```

</details>

<details>
<summary><b>hikari</b></summary>

```python
bot = hikari.GatewayBot(token, rest_url="http://127.0.0.1:4500/api/v10")
```

</details>

<details>
<summary><b>py-cord, disnake, nextcord and others</b></summary>

<br>

See [More libraries](docs/guide.md#more-libraries) in the guide. Bots that use voice need
[two more lines](docs/guide.md#voice-bots).

</details>

## What you can test

- **Members:** joins, leaves, roles, permissions, nicknames, boosts, bans, timeouts
- **Messages:** embeds, buttons, menus, forms, polls, reactions, threads, forums, webhooks
- **Commands:** slash commands, options, suggestions, permissions, commands on a person or a message
- **Moderation:** AutoMod, audit log, slow mode, rate limits, server rules
- **Voice:** join, play and record real sound, soundboard, stages
- **Shop:** products, purchases and subscriptions, with no real money

## Test from the terminal

Everything also works as a command. So a script, a GitHub action or an AI agent can test
your bot, and a command fails if the bot does not answer.

<p align="center">
  <img src="assets/terminal.png" alt="Commands in a terminal: a member joins, a message gets the answer pong, a panel opens and a menu is used" width="86%">
</p>

The guide has [all commands](docs/guide.md#test-from-the-terminal), an
[automatic test](docs/guide.md#test-from-the-terminal), and a text for
[AI agents](docs/guide.md#for-an-ai-agent).

## Work on sandcord

You need [Bun](https://bun.sh).

```bash
bun install
bun run dev      # the server and the page, with live reload
bun run setup    # one time, before the tests
bun run test
```

| | |
|---|---|
| [`apps/server`](apps/server) | The sandbox: Bun, Hono, SQLite |
| [`apps/web`](apps/web) | The pages: React, Vite, Tailwind, shadcn/ui |
| [`packages`](packages) | What goes to npm and PyPI |
| [`e2e`](e2e) | Tests with real bots |

---

<sub>sandcord is not made by Discord and has no connection to it.</sub>
