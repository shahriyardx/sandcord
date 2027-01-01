# Guide

The details that do not fit in the [README](../README.md).

- [Test from the terminal](#test-from-the-terminal)
- [More libraries](#more-libraries)
- [Voice bots](#voice-bots)
- [Settings](#settings)
- [Docker](#docker)
- [Log in with Discord](#log-in-with-discord-and-linked-roles)
- [Other computers](#other-computers)
- [Limits](#limits)

## Test from the terminal

`sandcord start` runs in one terminal. The other commands control it from a second one.

| Command | What it does |
|---|---|
| `status` | Servers, people and bots. `--wait --bot MyBot` waits until the bot is online |
| `messages "#general"`, `commands`, `log --errors` | Look |
| `send "#general" "hi @alice"` | A person writes. `send @MyBot "hi"` is a private message |
| `run /ban user:bob` | A slash command. Sub-commands are words: `run /role add user:bob` |
| `click "Open"`, `click "Color" Red` | A button, or a choice in a menu |
| `submit Name:Ann Color:Red` | The form that the bot opened |
| `react 👍`, `join dave`, `leave`, `kick`, `ban`, `timeout`, `role`, `nick`, `boost bob 2`, `fill 20` | People |
| `bot MyBot` | Makes a bot and prints its token |
| `clone` | Copies a real server, see below |
| `api POST /boost '{…}'` | Everything else. With `--as bob`, it is Discord's own API as this person |

- `--as bob` says who does it. Names work everywhere, so you need no long numbers.
- `--wait` waits for the bot and shows its messages and actions. `run`, `click` and
  `submit` always wait. `--expect "text"` fails if the bot does not write this text.
- `--json` gives output for programs.
- The exit code is 0 for good, 1 for an error, and 2 if the bot did not answer.

An automatic test, for example on GitHub:

```bash
sandcord start --temp --port 4600 &
export SANDCORD_URL=http://127.0.0.1:4600
sandcord status --wait
python bot.py &                 # your bot, with the address 127.0.0.1:4600
sandcord status --wait --bot MyBot
sandcord join dave --expect "Welcome dave!"
sandcord run /ping --as dave --expect pong
```

### Copy a real server

Your bot is in a server on Discord, and you want the same server here. In the window, click
"+", then "Clone a Real Server". Or use the terminal:

```bash
sandcord clone                        # the servers that your bot is in
sandcord clone 123456789012345678     # copy one
```

- It takes the token of your bot from `DISCORD_TOKEN`. If that is not set, it asks. The token
  goes only to Discord. sandcord does not save it.
- It copies the roles, channels, permissions (also those of one member), the members with
  their roles and nicknames, and the settings. All ids stay the same, so a bot that has
  ids in its settings works in the copy.
- You see the copy as one of its members. The window makes you the owner. To change who you
  are, click your card, then "Switch Accounts", then "Manage Accounts".
- It only reads. Nothing changes on Discord.
- The bot needs "Server Members Intent", on the page "Bot" of the Discord developer page.
- Discord leaves out the channels that the bot cannot see. With the permission
  Administrator it sees all.
- Pictures, messages, threads, own emojis, webhooks and automod rules do not come along.
- `--replace` makes a new copy. The window asks you first. What you changed in the old one is lost.
- The copy has the names of real people. Think of that before you share your data folder.

### For an AI agent

Put this in the file that your agent reads, such as `AGENTS.md` or `CLAUDE.md`:

```markdown
Test the bot with sandcord, a Discord sandbox on this computer. Never use real Discord.
- Start: `sandcord start --temp --port 4600` in the background, and set
  `SANDCORD_URL=http://127.0.0.1:4600`. Then `sandcord status --wait`.
- Start the bot with that address, then `sandcord status --wait --bot <name>`.
- Act as people: `sandcord send|run|click|submit|join|kick … --as <person> --wait --json`.
- `sandcord commands` lists the bot's commands. `sandcord log --errors` shows its API errors.
- Exit code 2 means that the bot did not answer. `sandcord help` shows all commands.
```

An agent can do all that you can do in the window, also delete things. With `--temp` it
works in its own sandcord, and your servers stay as they are.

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

## Test a Python bot with pytest

`pip install sandcord pytest` also gives you a test helper. It works with discord.py,
hikari, py-cord, disnake and nextcord, and you change nothing in your bot. Say in
`pytest.ini` how to start the bot:

```ini
[pytest]
sandcord_bot = bot.py
```

Then write a test, for example `test_bot.py`, and run `pytest`:

```python
def test_welcome(sandbox):
    dave = sandbox.join("dave")
    dave.sees("Welcome dave!")

def test_ban(sandbox):
    alice, bob = sandbox.person("alice"), sandbox.person("bob")
    answer = alice.run("/ban", user=bob)
    assert answer.text == "Ban bob?"
    answer.click("Yes")
    sandbox.until(lambda: "bob" in sandbox.server.banned)

def test_discord_has_a_problem(sandbox):
    sandbox.fail(500, "POST", "/channels/*/messages")
    sandbox.join("dave").sees("Welcome dave!")
```

Each test starts with a new, empty Discord. It has the people alice, bob and charlie, and
your bot. The bot gets a token that is not real, and it cannot reach real Discord.

| Write | What happens |
|---|---|
| `bob.send("hi @alice", "general")`, `bob.send("hi", sandbox.bot)` | A message, or a private message |
| `bob.sees("text")`, `sandbox.quiet()` | Waits for the bot, or checks that it writes nothing |
| `bob.run("/role add", role="Helper")`, `bob.run("Info", alice)` | A command, or a command on a person or a message |
| `answer.click("Yes")`, `answer.choose("Color", "Red")` | A button, or a menu |
| `form = answer.click("Open")`, then `form.submit(name="Ann")` | A form |
| `bob.react(message, "👍")`, `bob.vote(poll, "Yes")`, `bob.join_voice("General")` | Other things that people do |
| `alice.kick(bob)`, `ban`, `timeout`, `nick`, `give_role`, `create_invite` | A person does it, with their own rights |
| `bob.roles`, `message.buttons`, `sandbox.server.channels`, `sandbox.errors()` | Look |
| `sandbox.fail(429)`, `slow(5)`, `lose()`, `with sandbox.outage():` | Discord has a problem |
| `bob.api("GET", "/users/@me")`, `sandbox.api(...)` | Everything else, with Discord's own API |

- `answer.private` says if only this person sees the answer. `NoAnswer` means that the bot
  did not answer.
- If a test fails, you see what the bot wrote, the errors of Discord and the output of the bot.
- Your bot needs more settings? Add `sandcord_env =` with one `NAME=value` on each line.
- With no pytest: `from sandcord.testing import Sandbox`.

## Make Discord fail

Discord is sometimes slow, or it gives an error. See what your bot does then. In the admin
panel, open Simulate and look under "Discord has a problem". Or use the terminal:

```bash
sandcord fail 500                                   # the next request gets error 500
sandcord fail 403 POST "/channels/*/messages"       # only when the bot sends a message
sandcord fail 429 --retry-after 5                   # too fast, wait 5 seconds
sandcord fail slow 5 --times 3                      # the next 3 answers come 5 seconds late
sandcord fail lost POST                             # it works, but the bot gets no answer
sandcord outage 30                                  # the server is not available for 30 seconds
sandcord fail                                       # what fails now
sandcord fail stop                                  # end it all
```

Only bots get these errors. You can still use the Discord window. The log says
"on purpose" next to each one.

## Voice bots

Voice libraries always want an encrypted line, and sandcord has none. The package has
a small piece of code that changes this. Add it to the bot, as a development package:

```bash
pip install sandcord              # discord.py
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

`sandcord start` tells you when a newer version is out. For this, it asks npm or PyPI for the
newest version number. `SANDCORD_NO_UPDATE_CHECK=1` turns it off. It is always off in scripts
and in automatic tests.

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

If the server of your website uses `@discordjs/rest`, give it the address too:
`new REST({ version: "10", api: "http://localhost:4500/api" })`. In Next.js this is the
only way, because Next.js packs the library into its own files.

If your website logs people in from the browser, with no server of its own, save
its redirect address on the developer page. sandcord blocks all other websites.

A role can follow the data of an app: open the role in the server settings and
press "Make this a linked role". A member gets it when the data fits.

## Pictures do not load in the bot

Some bots refuse addresses such as `127.0.0.1`, so that nobody can make them read
private services. Pictures from sandcord have such an address. Let the bot accept it
while you develop, for example with a setting that is off in production.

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

- Calls, friends, super reactions, avatar decorations and paid role
  subscriptions.
- Activities have all their API calls, but sandcord does not show the activity itself.

**A little different**

- The verification level, the inactive channel and the content filter are values that
  a bot can read. They stop or move nobody.
- Rate limits are off until you turn on "Real rate limits" in the admin panel. Then
  most routes have the limits that real Discord sent to a bot in December 2026. Discord does
  not publish them and can change them, so your bot must read the response headers.
- AutoMod: the ready word lists have a few test words only. "Spam" means the same text
  five times in ten seconds. Real Discord keeps its own rules secret.
- A member gets a linked role at once when the data fits. In real Discord, the member
  must also ask for it.
