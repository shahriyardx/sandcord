"""A bot with no helper: these lines give discord.py and its forks the address of sandcord."""

import importlib
import os

import yarl

url = os.environ["SANDCORD_URL"]
discord = importlib.import_module(os.environ["LIB"])

if hasattr(discord.http.Route, "API_BASE_URL"):  # py-cord
    discord.http.Route.API_BASE_URL = url + "/api/v{API_VERSION}"
else:
    discord.http.Route.BASE = url + "/api/v10"
discord.asset.Asset.BASE = url + "/cdn"
if os.environ["LIB"] == "discord" and not hasattr(
    discord.http.Route, "API_BASE_URL"
):  # discord.py only
    discord.gateway.DiscordWebSocket.DEFAULT_GATEWAY = yarl.URL(
        url.replace("http", "ws", 1) + "/gateway"
    )

client = discord.Client(intents=discord.Intents.all())


@client.event
async def on_message(message):
    if message.content == "!ping":
        picture = await message.author.display_avatar.read()
        await message.channel.send(
            "pong 200" if picture[:4] == b"\x89PNG" else "no picture"
        )


client.run(os.environ["TOKEN"])
