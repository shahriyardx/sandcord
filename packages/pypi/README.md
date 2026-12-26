<p align="center">
  <img src="https://raw.githubusercontent.com/shahriyardx/sandcord/main/assets/banner.png" alt="sandcord, a local Discord sandbox for bot developers" width="100%">
</p>

<p align="center">
  <a href="https://pypi.org/project/sandcord/"><img src="https://img.shields.io/pypi/v/sandcord?style=flat-square&labelColor=1c1b20&color=f2b456&logo=python&logoColor=white" alt="sandcord on PyPI"></a>
  <a href="https://docs.discord.com/developers"><img src="https://img.shields.io/badge/Discord%20API-v10-f2b456?style=flat-square&labelColor=1c1b20&color=f2b456" alt="Discord API v10"></a>
  <a href="https://github.com/shahriyardx/sandcord/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-f2b456?style=flat-square&labelColor=1c1b20&color=f2b456" alt="MIT license"></a>
</p>

# sandcord: test your Discord bot on your own computer

**sandcord is a local Discord sandbox for bot developers.** Your real bot connects to it
and works as always. You play everyone else: join as a new member, click buttons, use slash
commands, get banned. You need no alt account, no test server and no internet.

- **Your own bot code.** Works with discord.py, hikari, py-cord, disnake, nextcord and discord.js.
- **A window like Discord.** Servers, channels, roles, members, threads and voice.
- **Act as any member.** Test welcome messages, permissions and moderation in seconds.
- **Automatic tests.** Every action is also a command, for scripts, CI and AI agents.

<p align="center">
  <img src="https://raw.githubusercontent.com/shahriyardx/sandcord/main/assets/window.png" alt="The sandcord window: a Discord server with channels, members by role, and a bot that answers a slash command" width="100%">
</p>

## Quick start

sandcord runs on [Bun](https://bun.sh). You install Bun one time:

```bash
curl -fsSL https://bun.sh/install | bash
```

Then start sandcord:

```bash
pip install sandcord
sandcord start
```

Then open <http://localhost:4500>. Right-click anything to see what you can do.

Do you use uv or pipx? These start it with no install:

```bash
uvx sandcord start
pipx run sandcord start
```

| Page | What it is |
|---|---|
| [`localhost:4500`](http://localhost:4500) | The Discord window |
| [`localhost:4500/admin`](http://localhost:4500/admin) | Make events happen, and see the live log |
| [`localhost:4500/developers`](http://localhost:4500/developers) | Your bots, their tokens and settings |

## Connect your bot

Give your library the address of sandcord. Your token stays the same. Remove the lines to go
back to real Discord.

### discord.py

```python
import discord, yarl

discord.http.Route.BASE = "http://127.0.0.1:4500/api/v10"
discord.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
discord.gateway.DiscordWebSocket.DEFAULT_GATEWAY = yarl.URL("ws://127.0.0.1:4500/gateway")
```

### hikari

```python
bot = hikari.GatewayBot(token, rest_url="http://127.0.0.1:4500/api/v10")
```

### py-cord

```python
import discord

discord.http.Route.API_BASE_URL = "http://127.0.0.1:4500/api/v{API_VERSION}"
discord.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
```

### disnake and nextcord

```python
import disnake  # or nextcord

disnake.http.Route.BASE = "http://127.0.0.1:4500/api/v10"
disnake.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
```

Do you use discord.js? See the [guide](https://github.com/shahriyardx/sandcord/blob/main/README.md#connect-your-bot).

### Bots that use voice

Voice needs the small helper in this package. Use it in place of the lines above. It also
blocks real Discord, so a mistake cannot reach it.

```python
import sandcord
sandcord.connect()  # before you create the bot
```

## What you can test

| Area | Features |
|---|---|
| **Members** | Joins, leaves, roles, permissions, nicknames, boosts, kicks, bans, timeouts |
| **Messages** | Embeds, buttons, select menus, modals, polls, reactions, threads, forums, webhooks |
| **Commands** | Slash commands, options, autocomplete, permissions, user and message commands |
| **Moderation** | AutoMod, audit log, slow mode, rate limits, server rules |
| **Voice** | Join, play and record real sound, soundboard, stages |
| **Shop** | Products, purchases and subscriptions, with no real money |

## Test a Discord bot from the terminal or CI

A command fails if the bot does not give the answer that you expect.

```bash
sandcord start --temp --port 4600 &
export SANDCORD_URL=http://127.0.0.1:4600
sandcord status --wait
python bot.py &    # your bot, with the address 127.0.0.1:4600
sandcord status --wait --bot MyBot
sandcord join dave --expect "Welcome dave!"
sandcord run /ping --as dave --expect pong
```

`sandcord help` shows all commands. The guide has a ready text for
[AI agents](https://github.com/shahriyardx/sandcord/blob/main/docs/guide.md#for-an-ai-agent).

## Good to know

- **Python** 3.10 or newer. The package has no dependencies.
- **Bun** 1.4 or newer. On Windows, install it with `powershell -c "irm bun.sh/install.ps1 | iex"`.
- **Small.** The download is less than 1 MB, because Bun is not inside.
- **Linux** is tested. **Windows** should work, but it is not tested yet.
- **Private.** Only your computer can open it, and it does not store your bot token.

## Links

- [Website](https://sandcord.com)
- [Guide](https://github.com/shahriyardx/sandcord/blob/main/docs/guide.md)
- [Source code](https://github.com/shahriyardx/sandcord)
- [Report a bug](https://github.com/shahriyardx/sandcord/issues)

---

[MIT](https://github.com/shahriyardx/sandcord/blob/main/LICENSE) licensed. sandcord is not made by Discord and has no connection to it.
