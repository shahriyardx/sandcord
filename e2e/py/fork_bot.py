"""One small bot for each library that started as a copy of discord.py."""

import importlib
import os

import sandcord

sandcord.connect()
lib = importlib.import_module(os.environ["LIB"])
commands = importlib.import_module(os.environ["LIB"] + ".ext.commands")
bot = commands.Bot(command_prefix="!", intents=lib.Intents.all())


@bot.slash_command(name="hi", description="Say hi")
async def hi(ctx):
    answer = getattr(ctx, "respond", None) or getattr(ctx, "send", None)
    await answer("hi from slash")


@bot.command()
async def ping(ctx):
    picture = await ctx.author.display_avatar.read()
    await ctx.send(f"pong {picture[:4] == bytes([137]) + b'PNG'}")


@bot.event
async def on_member_join(member):
    await member.guild.system_channel.send(f"Welcome {member.name}!")


bot.run(os.environ["TOKEN"])
