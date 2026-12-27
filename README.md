<p align="center">
  <img src="assets/banner.png" alt="sandcord: a Discord sandbox on your own computer. Test your bot with no alt account." width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-pip-f2b456?style=flat-square&labelColor=1c1b20&logo=python&logoColor=white" alt="Python: pip">
  <img src="https://img.shields.io/badge/Node-npm-f2b456?style=flat-square&labelColor=1c1b20&logo=nodedotjs&logoColor=white" alt="Node: npm">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f2b456?style=flat-square&labelColor=1c1b20" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/Discord%20API-v10-f2b456?style=flat-square&labelColor=1c1b20" alt="Discord API v10">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#connect-your-bot">Connect your bot</a> ·
  <a href="#test-from-the-terminal">Terminal</a> ·
  <a href="https://sandcord.com/guide/">Guide</a> ·
  <a href="https://sandcord.com">Website</a>
</p>

---

sandcord is a Discord that runs on your computer. Your real bot connects to it and
works as always. You play everyone else: join as a new member, click its buttons, use
its commands, get banned. No alt account, no test server, no internet.

<p align="center">
  <img src="assets/window.png" alt="The sandcord window: a server with channels, people in voice, members by role, and a bot that answers a slash command" width="100%">
</p>

## Watch the tutorial

In three minutes: write a bot in discord.py, discord.js and hikari, and test it as different members.

<p align="center">
  <a href="https://youtu.be/hlsuMIbgt3I"><img src="assets/tutorial.png" alt="Watch the tutorial on YouTube: test your Discord bot with no alt account" width="70%"></a>
</p>

## Quick start

sandcord runs on [Bun](https://bun.sh). You install Bun one time:

```bash
curl -fsSL https://bun.sh/install | bash
```

Then install sandcord. Python:

```bash
pip install sandcord
sandcord start
```

Node:

```bash
npm install -g sandcord
sandcord start
```

`uvx sandcord start` and `npx sandcord start` also work, with no install. sandcord is
tested on Linux. It should also run on Windows, but that is not tested yet.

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
- **Commands:** slash commands, options, suggestions, permissions, commands on a person or a message, apps that a person installs
- **Moderation:** AutoMod, audit log, slow mode, rate limits, server rules
- **Voice:** join, play and record real sound, soundboard, stages
- **Shop:** products, purchases and subscriptions, with no real money

## Test from the terminal

Everything also works as a command. So a script, a GitHub action or an AI agent can test
your bot, and a command fails if the bot does not answer.

<p align="center">
  <img src="assets/terminal.png" alt="Commands in a terminal: a member joins, a message gets the answer pong, a panel opens and a menu is used" width="100%">
</p>

The guide has [all commands](docs/guide.md#test-from-the-terminal) and a ready text for
[AI agents](docs/guide.md#for-an-ai-agent).

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) tells
you how to set up the project and run the tests.

---

<sub>[MIT](LICENSE) licensed. sandcord is not made by Discord and has no connection to it.</sub>
