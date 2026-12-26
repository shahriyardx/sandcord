import fakecord
fakecord.connect()

import io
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
    if message.content == "!card":
        picture = await message.author.display_avatar.read()
        embed = discord.Embed(title="Card").set_image(url="attachment://card.png")
        await message.channel.send(file=discord.File(io.BytesIO(picture), "card.png"), embed=embed)
        await message.author.send("hello in private")
        await message.guild.create_text_channel("made by bot", topic="x")
        await message.pin()
    if message.content == "!kick alice":
        try:
            await discord.utils.get(message.guild.members, name="alice").kick()
        except discord.Forbidden as e:
            await message.reply(f"error {e.code}")


client.run(os.environ["TOKEN"], log_handler=None)
