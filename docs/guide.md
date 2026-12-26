# Guide

The details that do not fit in the [README](../README.md).

- [More libraries](#more-libraries)
- [Voice bots](#voice-bots)
- [Settings](#settings)
- [Docker](#docker)
- [Log in with Discord](#log-in-with-discord-and-linked-roles)
- [Other computers](#other-computers)
- [Limits](#limits)

## More libraries

py-cord:

```python
discord.http.Route.API_BASE_URL = "http://127.0.0.1:4500/api/v{API_VERSION}"
discord.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
```

disnake and nextcord. Write `nextcord` in place of `disnake`:

```python
disnake.http.Route.BASE = "http://127.0.0.1:4500/api/v10"
disnake.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
```

hikari, if your bot reads pictures of people:

```python
hikari.urls.CDN_URL = "http://127.0.0.1:4500/cdn"
```

discord.js, in a second file that sends your commands:
`new REST({ api: "http://127.0.0.1:4500/api" })`. Without it, that file talks to real
Discord.

All others: find the setting for the API address and use
`http://127.0.0.1:4500/api/v10`. Most libraries then ask that address for the rest.

Your bot can keep its token. sandcord reads the bot's ID from it and does not store it.
If you set an address wrong, the bot can still reach real Discord.

## Voice bots

Voice libraries always want an encrypted line, and sandcord has none. The package has
a small piece of code that changes this. Add it to the bot, as a development package:

```bash
uv add --dev sandcord          # discord.py
npm install --save-dev sandcord   # discord.js
```

Put it before the code that makes the bot, in place of the address lines:

```python
import sandcord
sandcord.connect()
```

```js
import { connect } from "sandcord";
connect();
```

It also blocks real Discord, so a mistake cannot reach it. `SANDCORD=off` turns it off.
`SANDCORD_URL` gives it another address. It does not catch a bot that uses an HTTP proxy
or the `uvloop` package, or Bun code that calls `Bun.fetch` by that name.

## Settings

Each flag has a variable, too. A flag wins.

| Flag | Variable |
|---|---|
| `--port` | `SANDCORD_PORT` |
| `--host` | `SANDCORD_HOST` |
| `--password` | `SANDCORD_PASSWORD`. Better than the flag, which other programs can see |
| `--data` | `SANDCORD_DATA` |

## Docker

`docker compose up` in the project folder. Keep `127.0.0.1` in `compose.yaml`: without
it, other computers can use your sandcord with no password.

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

Run `sandcord start --host 0.0.0.0` with a password. The web page then asks for the user
name `sandcord` and the password. Bots put the password in the address, for example
`http://host:4500/PASSWORD/api/v10`.

sandcord does not encrypt its traffic, so use it on a network that you trust. A bot
can set a web address for its interactions, and sandcord sends requests to it, also
inside your own network. So give the password only to people that you trust.

## Limits

**Voice**

- There is no end-to-end encryption (DAVE). A voice library that does not know DAVE
  is refused, because real Discord refuses it since March 2026.
- Voice works with `@discordjs/voice` and discord.py, through the piece of
  code above. Other voice programs, such as Lavalink, do not work yet.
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
