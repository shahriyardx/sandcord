<p align="center">
  <img src="https://raw.githubusercontent.com/shahriyardx/sandcord/main/assets/banner.png" alt="sandcord, a local Discord sandbox for bot developers" width="100%">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/sandcord"><img src="https://img.shields.io/npm/v/sandcord?style=flat-square&labelColor=1c1b20&color=f2b456&logo=npm&logoColor=white" alt="sandcord on npm"></a>
  <a href="https://docs.discord.com/developers"><img src="https://img.shields.io/badge/Discord%20API-v10-f2b456?style=flat-square&labelColor=1c1b20&color=f2b456" alt="Discord API v10"></a>
  <a href="https://github.com/shahriyardx/sandcord/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-f2b456?style=flat-square&labelColor=1c1b20&color=f2b456" alt="MIT license"></a>
</p>

# sandcord: test your Discord bot on your own computer

**sandcord is a local Discord sandbox for bot developers.** Your real bot connects to it
and works as always. You play everyone else: join as a new member, click buttons, use slash
commands, get banned. You need no alt account, no test server and no internet.

- **Your own bot code.** Works with discord.js, discord.py, hikari, py-cord, disnake and nextcord.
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
npx sandcord start
```

Then open <http://localhost:4500>. Right-click anything to see what you can do.

Or install it, and run `sandcord start`:

```bash
npm install -g sandcord
```

| Page | What it is |
|---|---|
| [`localhost:4500`](http://localhost:4500) | The Discord window |
| [`localhost:4500/admin`](http://localhost:4500/admin) | Make events happen, and see the live log |
| [`localhost:4500/developers`](http://localhost:4500/developers) | Your bots, their tokens and settings |

## Connect your bot

Give your library the address of sandcord. Your token stays the same. Remove the lines to go
back to real Discord.

### discord.js

```js
import { Client } from "discord.js";

const client = new Client({
  intents: [/* your intents */],
  rest: { api: "http://127.0.0.1:4500/api", cdn: "http://127.0.0.1:4500/cdn" },
});
```

If a second file sends your slash commands, give it the address too:

```js
const rest = new REST({ api: "http://127.0.0.1:4500/api" }).setToken(token);
```

Do you use discord.py, hikari, py-cord, disnake or nextcord? See the [guide](https://github.com/shahriyardx/sandcord/blob/main/README.md#connect-your-bot).

### Bots that use voice

Voice needs the small helper in this package. Use it in place of the lines above. It also
blocks real Discord, so a mistake cannot reach it.

```bash
npm install --save-dev sandcord
```

```js
import { connect } from "sandcord";
connect(); // before you create the client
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
node bot.js &    # your bot, with the address 127.0.0.1:4600
sandcord status --wait --bot MyBot
sandcord join dave --expect "Welcome dave!"
sandcord run /ping --as dave --expect pong
```

`sandcord help` shows all commands. The guide has a ready text for
[AI agents](https://github.com/shahriyardx/sandcord/blob/main/docs/guide.md#for-an-ai-agent).

## Good to know

- **Node** 18 or newer. The package also has types for TypeScript.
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
