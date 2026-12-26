# sandcord

A fake Discord on your own computer. Test your bot with no alt account.

## Start

    bun install
    bun start

| Page | What it is for |
|---|---|
| http://localhost:4500/ | The Discord window. Act as any member. |
| http://localhost:4500/admin | Simulate events, see the live log, manage servers and people |
| http://localhost:4500/developers | Your bots, tokens, intents, and the API log |

There is no login. In the Discord window, right-click a member, a message, a
channel or a server to see what you can do. Click your name at the bottom left
to become another person. The shield next to it gives you all permissions.

Other ways to start:

- One file, with no Bun: `bun run compile` makes `dist/sandcord-…`. Run it.
- Docker: `docker compose up`. Keep `127.0.0.1` in `compose.yaml`: without it,
  other computers can use your sandcord with no password.

## Connect a bot

hikari and discord.js can use another address by themselves. This is the best
way for most bots: there is nothing to install.

hikari:

    bot = hikari.GatewayBot(token, rest_url="http://127.0.0.1:4500/api/v10")

discord.js:

    const client = new Client({
      intents: [/* your intents */],
      rest: { api: "http://127.0.0.1:4500/api", cdn: "http://127.0.0.1:4500/cdn" },
    });

A second file that sends your commands with `new REST()` needs the address too:
`new REST({ api: "http://127.0.0.1:4500/api" })`. Without it, that file talks to
real Discord. Remove the setting to go back to real Discord.

### The helper

discord.py, py-cord, disnake and nextcord have no such option. They need the
helper. The other two need it for some things:

| Library | Use the helper if |
|---|---|
| discord.py and its forks | always |
| hikari | your bot reads pictures of people |
| discord.js | your bot uses voice channels |

The helper also blocks real Discord, so a mistake cannot reach it.

Install it one time in the folder of your bot. The helpers are not on PyPI or npm
yet, so use the path of your sandcord folder:

    uv add --editable /path/to/sandcord/packages/sandcord-python
    pip install -e /path/to/sandcord/packages/sandcord-python
    npm install /path/to/sandcord/packages/sandcord-js
    bun add /path/to/sandcord/packages/sandcord-js

Then add two lines before the code that creates the bot.

Python:

    import sandcord
    sandcord.connect()

JavaScript:

    import { connect } from "sandcord";
    connect();

Run the bot as usual. Set `SANDCORD=off` to use real Discord.

Your bot can keep its token. Sandcord reads the bot's ID from it and does not store it.

Other languages: set the API address to `http://127.0.0.1:4500/api/v10` in your
bot. Nothing stops such a bot from using real Discord if you set it wrong.

## What you can test

Members, roles, channels, permissions, messages, commands, buttons, menus and
forms. Threads, forums, polls, emoji, stickers, forwards, webhooks, invites,
templates, events, AutoMod, onboarding and requests to join.

Voice with real sound: a bot joins, plays and records. You hear it on the page.
Click the microphone next to "Voice connected" to talk, or send a test tone.
The soundboard and stage channels work too.

Paid features: make a product on the developer page and let a person buy it. The
bot gets the same events as for a real purchase. No real money exists here.

Lobbies, game accounts and activities have all their API calls. sandcord shows
who is in an activity, but not the activity itself.

Polls, invites, plans, threads and events end by the clock. On the admin page you can
let the clock jump, so you do not have to wait.

## "Log in with Discord" and linked roles

A website that logs people in with Discord must use other addresses:

| Real Discord | sandcord |
|---|---|
| `https://discord.com/oauth2/authorize` | `http://localhost:4500/oauth2/authorize` |
| `https://discord.com/api` | `http://localhost:4500/api` |

Keep your client ID. Any client secret is good: sandcord does not check or store
it. On the login page you choose which person you are. The developer page can
make a login address for you, and it holds the list of redirect addresses.

If your website logs people in from the browser, with no server of its own, save
its redirect address on the developer page. sandcord blocks all other websites.

A role can follow the data of an app: open the role in the server settings and
press "Make this a linked role". A member gets it when the data fits.

## Limits

- The helper lines change only the bot library and `fetch`. Other login
  libraries need the addresses in the table above.
- A member gets a linked role at once when the data fits. In real Discord, the
  member must also ask for it.

- Voice has no end-to-end encryption (DAVE). A voice library that does not know
  DAVE is refused, because real Discord refuses it since March 2026.
- Voice works with `@discordjs/voice` and discord.py, through the two helper
  lines. Other voice programs, such as Lavalink, want an encrypted address
  (`wss`), and sandcord has none.
- Voice uses UDP on the same port number as the web page. If that port is not
  free, it takes another one.
- AutoMod: the ready word lists have a few test words only. "Spam" means the same
  text five times in ten seconds. Real Discord keeps its own rules secret.

- To open sandcord to other computers, set `SANDCORD_HOST` and `SANDCORD_PASSWORD`.
  The web page then asks for the user name `sandcord` and the password. Bots put
  the password in the address: `SANDCORD_URL=http://host:4500/PASSWORD`.
- There are no group chats, calls, friends, super reactions, avatar decorations
  or paid role subscriptions.
- The verification level, the inactive channel and the content filter are values
  that a bot can read. They stop or move nobody.
- Discord does not publish its rate limits. Ours are close, not exact.
- sandcord does not encrypt its traffic. Use it on a network that you trust.
- discord.js ignores a member join that happened while it was offline. Real
  Discord has the same effect.

- A bot can set a web address for its interactions, as on real Discord. sandcord
  then sends requests to that address, also inside your own network. So give the
  password only to people that you trust.
- A bot that uses an HTTP proxy or the `uvloop` package can get past the block
  that keeps it away from real Discord. In Bun, code that calls `Bun.fetch` by
  that name can too.

## Work on sandcord

`bun run dev` starts the server and the web page with live reload.

## Tests

    bun run setup
    bun run test

## Folders

| Folder | What it is |
|---|---|
| `apps/server` | The fake Discord server (Bun, Hono, SQLite) |
| `apps/web` | The web pages (React, Vite, Tailwind, shadcn/ui) |
| `packages/sandcord-js` | The `sandcord` helper for JavaScript bots |
| `packages/sandcord-python` | The `sandcord` helper for Python bots |
| `e2e` | Tests with real bots |
