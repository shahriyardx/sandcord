import fakecord
fakecord.connect()

import io
import os
import discord

client = discord.Client(intents=discord.Intents.all())
tree = discord.app_commands.CommandTree(client)


class Form(discord.ui.Modal, title="Form"):
    name = discord.ui.TextInput(label="Name")
    color = discord.ui.Label(text="Color", component=discord.ui.Select(options=[discord.SelectOption(label="Red", value="red")]))

    async def on_submit(self, interaction):
        await interaction.response.send_message(f"hi {self.name.value} {self.color.component.values[0]}", ephemeral=True)


class Panel(discord.ui.View):
    @discord.ui.button(label="Open", custom_id="open")
    async def open(self, interaction, button):
        await interaction.response.send_modal(Form())

    @discord.ui.select(custom_id="pick", options=[discord.SelectOption(label="A", value="a"), discord.SelectOption(label="B", value="b")])
    async def pick(self, interaction, select):
        await interaction.response.edit_message(content=f"picked {select.values[0]}")


@tree.command(description="Shows a panel")
async def panel(interaction: discord.Interaction, topic: str, who: discord.Member):
    await interaction.response.defer()
    await interaction.edit_original_response(content=f"{topic} {who.name}", view=Panel())
    await interaction.followup.send("followed")


@panel.autocomplete("topic")
async def topics(interaction, current):
    return [discord.app_commands.Choice(name=current.upper(), value=current)]


@tree.command(description="New style components")
async def fancy(interaction: discord.Interaction):
    view = discord.ui.LayoutView()
    view.add_item(discord.ui.Container(discord.ui.TextDisplay("fancy text"), accent_color=255))
    await interaction.response.send_message(view=view)


@tree.context_menu(name="Info")
async def info(interaction: discord.Interaction, member: discord.Member):
    await interaction.response.send_message(f"info {member.name}")


@client.event
async def on_ready():
    await tree.sync()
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


client.run(os.environ["TOKEN"], log_level=30)
