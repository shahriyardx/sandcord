# sandcord

A Discord sandbox on your own computer, for testing Discord bots. Your real bot connects to
it and works as always. You play the members: join, chat, press buttons, use commands and
get banned. You need no alt account and no test server.

[Website](https://sandcord.com) · [Guide](https://sandcord.com/guide/) · [Video, 3 minutes](https://youtu.be/hlsuMIbgt3I) · [Source code](https://github.com/shahriyardx/sandcord)

## Install

sandcord needs [Bun](https://bun.sh) 1.4 or newer.

```bash
pip install sandcord
sandcord start
```

Then open <http://localhost:4500>, and right-click anything to see what you can do.
To try it with no install, use `uvx sandcord start`.

## Connect your bot

discord.py:

```python
import discord, yarl

discord.http.Route.BASE = "http://127.0.0.1:4500/api/v10"
discord.asset.Asset.BASE = "http://127.0.0.1:4500/cdn"
discord.gateway.DiscordWebSocket.DEFAULT_GATEWAY = yarl.URL("ws://127.0.0.1:4500/gateway")
```

hikari:

```python
bot = hikari.GatewayBot(token, rest_url="http://127.0.0.1:4500/api/v10")
```

Your token stays the same. Remove these lines to go back to real Discord.
The guide has [other libraries](https://sandcord.com/guide/more-libraries/) and [voice bots](https://sandcord.com/guide/voice-bots/).

## Test with pytest

Put `sandcord_bot = bot.py` in `pytest.ini`. Your bot needs no change.

```python
def test_welcome(sandbox):
    dave = sandbox.join("dave")
    dave.sees("Welcome dave!")
    assert dave.run("/ping").text == "pong"
```

People can also click, fill in forms, vote, join voice and more. See the [pytest guide](https://sandcord.com/guide/test-a-python-bot-with-pytest/).

## Test from a script

Every action is also a command. It fails if the bot does not answer.

```bash
sandcord join dave --expect "Welcome dave!"
sandcord run /ping --as dave --expect pong
```

See [all commands](https://sandcord.com/guide/test-from-the-terminal/), also for CI and AI agents.

## Good to know

- Tested on Linux. It should also run on Windows, but that is not tested yet.
- Only your computer can open it, and it does not store your bot token.
- MIT license. sandcord is not made by Discord and has no connection to it.
