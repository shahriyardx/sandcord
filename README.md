# sandcord

A Discord sandbox on your own computer, for testing Discord bots. Your real bot connects to
it and works as always. You play the members: join, chat, press buttons, use commands and
get banned. You need no alt account and no test server.

[Website](https://sandcord.com) · [Guide](https://sandcord.com/guide/) · [Video, 3 minutes](https://youtu.be/hlsuMIbgt3I) · [npm](https://www.npmjs.com/package/sandcord) · [PyPI](https://pypi.org/project/sandcord/)

![The sandcord window: a server with channels, people in voice, members by role, and a bot that answers a slash command](assets/window.png)

## Quick start

sandcord needs [Bun](https://bun.sh) 1.4 or newer:

```bash
curl -fsSL https://bun.sh/install | bash
```

Install it with pip or npm, and start it:

```bash
pip install sandcord        # or: npm install -g sandcord
sandcord start
```

Open <http://localhost:4500>, and right-click anything to see what you can do. The live log
is at [`/admin`](http://localhost:4500/admin), and your bots are at
[`/developers`](http://localhost:4500/developers).

To try it with no install, use `uvx sandcord start` or `npx sandcord start`. sandcord is
tested on Linux. It should also run on Windows, but that is not tested yet.

## Connect your bot

Tell your library where sandcord is. Your token stays the same. Remove the lines to go back
to real Discord.

**discord.py**

```python
import discord, yarl

discord.http.Route.BASE = "http://127.0.0.1:4500/api/v10"
discord.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
discord.gateway.DiscordWebSocket.DEFAULT_GATEWAY = yarl.URL("ws://127.0.0.1:4500/gateway")
```

**discord.js**

```js
const client = new Client({
  intents: [/* your intents */],
  rest: { api: "http://127.0.0.1:4500/api", cdn: "http://127.0.0.1:4500/cdn" },
});
```

**hikari**

```python
bot = hikari.GatewayBot(token, rest_url="http://127.0.0.1:4500/api/v10")
```

The guide has [py-cord, disnake, nextcord and others](docs/guide.md#more-libraries), and
[bots that use voice](docs/guide.md#voice-bots).

## What you can test

- **Members:** joins, leaves, roles, permissions, nicknames, boosts, bans, timeouts
- **Messages:** embeds, buttons, menus, forms, polls, reactions, threads, forums, webhooks
- **Commands:** slash commands, options, suggestions, permissions, commands on a person or a message, apps that a person installs
- **Moderation:** AutoMod, audit log, slow mode, rate limits, server rules
- **Voice:** join, play and record real sound, soundboard, stages
- **Shop:** products, purchases and subscriptions, with no real money

## Test from the terminal

Everything also works as a command. So a script, a GitHub action or an AI agent can test
your bot, and a command fails if the bot does not answer.

```bash
sandcord join dave --expect "Welcome dave!"
sandcord run /ping --as dave --expect pong
```

The guide has [all commands](docs/guide.md#test-from-the-terminal) and a ready text for
[AI agents](docs/guide.md#for-an-ai-agent).

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) tells
you how to set up the project and run the tests.

[MIT](LICENSE) licensed. sandcord is not made by Discord and has no connection to it.
