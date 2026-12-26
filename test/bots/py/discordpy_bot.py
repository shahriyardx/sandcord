import fakecord
fakecord.connect()

import os
import discord

client = discord.Client(intents=discord.Intents.all())


@client.event
async def on_ready():
    print("READY", flush=True)


@client.event
async def on_member_join(member):
    message = await member.guild.system_channel.send(f"Welcome {member.name}!")
    await message.add_reaction("👋")
    await member.add_roles(discord.utils.get(member.guild.roles, name="Newbie"))


@client.event
async def on_message(message):
    if message.content == "!ping":
        await message.reply("pong")
    if message.content == "!kick alice":
        try:
            await discord.utils.get(message.guild.members, name="alice").kick()
        except discord.Forbidden as e:
            await message.reply(f"error {e.code}")


client.run(os.environ["TOKEN"], log_handler=None)
