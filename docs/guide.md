# Guide

The details that do not fit in the [README](../README.md).

- [Other ways to start](#other-ways-to-start)
- [The helper](#the-helper)
- [Other languages](#other-languages)
- [Log in with Discord](#log-in-with-discord-and-linked-roles)
- [Other computers](#other-computers)
- [Limits](#limits)

## Other ways to start

- One file, with no Bun: `bun run compile` makes `dist/sandcord-…`. Run it.
- Docker: `docker compose up`. Keep `127.0.0.1` in `compose.yaml`: without it,
  other computers can use your sandcord with no password.

| Setting | What it does |
|---|---|
| `SANDCORD_PORT` | The port. 4500 if you set nothing |
| `SANDCORD_DATA` | The folder for the data. `~/.sandcord` if you set nothing |
| `SANDCORD_HOST`, `SANDCORD_PASSWORD` | See [Other computers](#other-computers) |
| `SANDCORD_URL` | For your bot: where sandcord is |
| `SANDCORD=off` | For your bot: the helper does nothing, and the bot uses real Discord |

## The helper

| Library | Use the helper if |
|---|---|
| discord.py, py-cord, disnake, nextcord | always |
| hikari | your bot reads pictures of people |
| discord.js | your bot uses voice channels |

The helper also blocks real Discord, so a mistake cannot reach it. Your bot can
keep its token. sandcord reads the bot's ID from it and does not store it.

A bot that uses an HTTP proxy or the `uvloop` package can get past the block. In
Bun, code that calls `Bun.fetch` by that name can too.

With discord.js and no helper, a second file that sends your commands with
`new REST()` needs the address too: `new REST({ api: "http://127.0.0.1:4500/api" })`.
Without it, that file talks to real Discord.

## Other languages

Set the API address to `http://127.0.0.1:4500/api/v10` in your bot. Nothing stops
such a bot from using real Discord if you set it wrong.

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

## Other computers

Set `SANDCORD_HOST` and `SANDCORD_PASSWORD`. The web page then asks for the user
name `sandcord` and the password. Bots put the password in the address:
`SANDCORD_URL=http://host:4500/PASSWORD`.

sandcord does not encrypt its traffic, so use it on a network that you trust. A bot
can set a web address for its interactions, and sandcord sends requests to it, also
inside your own network. So give the password only to people that you trust.

## Limits

**Voice**

- There is no end-to-end encryption (DAVE). A voice library that does not know DAVE
  is refused, because real Discord refuses it since March 2026.
- Voice works with `@discordjs/voice` and discord.py, through the helper. Other
  voice programs, such as Lavalink, want an encrypted address (`wss`), and sandcord
  has none.
- Voice uses UDP on the same port number as the web page. If that port is not free,
  it takes another one.

**Not built**

- Group chats, calls, friends, super reactions, avatar decorations and paid role
  subscriptions.
- Activities have all their API calls, but sandcord does not show the activity itself.

**A little different**

- The verification level, the inactive channel and the content filter are values that
  a bot can read. They stop or move nobody.
- Discord does not publish its rate limits. Ours are close, not exact.
- AutoMod: the ready word lists have a few test words only. "Spam" means the same text
  five times in ten seconds. Real Discord keeps its own rules secret.
- A member gets a linked role at once when the data fits. In real Discord, the member
  must also ask for it.
