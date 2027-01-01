import sandcord

sandcord.connect()

import asyncio
import base64
import datetime
import io
import os
import pathlib
import traceback

import discord

client = discord.Client(intents=discord.Intents.all())
tree = discord.app_commands.CommandTree(client)


class Form(discord.ui.Modal, title="Form"):
    name = discord.ui.TextInput(label="Name")
    color = discord.ui.Label(
        text="Color",
        component=discord.ui.Select(
            options=[discord.SelectOption(label="Red", value="red")]
        ),
    )

    async def on_submit(self, interaction):
        await interaction.response.send_message(
            f"hi {self.name.value} {self.color.component.values[0]}", ephemeral=True
        )


class Panel(discord.ui.View):
    @discord.ui.button(label="Open", custom_id="open")
    async def open(self, interaction, button):
        await interaction.response.send_modal(Form())

    @discord.ui.select(
        custom_id="pick",
        options=[
            discord.SelectOption(label="A", value="a"),
            discord.SelectOption(label="B", value="b"),
        ],
    )
    async def pick(self, interaction, select):
        await interaction.response.edit_message(content=f"picked {select.values[0]}")


@tree.command(description="Shows a panel")
async def panel(interaction: discord.Interaction, topic: str, who: discord.Member):
    await interaction.response.defer()
    await interaction.edit_original_response(
        content=f"{topic} {who.name}", view=Panel()
    )
    await interaction.followup.send("followed")


@panel.autocomplete("topic")
async def topics(interaction, current):
    return [discord.app_commands.Choice(name=current.upper(), value=current)]


@tree.command(description="New style components")
async def fancy(interaction: discord.Interaction):
    view = discord.ui.LayoutView()
    view.add_item(
        discord.ui.Container(discord.ui.TextDisplay("fancy text"), accent_color=255)
    )
    await interaction.response.send_message(view=view)


@tree.context_menu(name="Info")
async def info(interaction: discord.Interaction, member: discord.Member):
    await interaction.response.send_message(f"info {member.name}")


class OggFile(discord.AudioSource):
    """Plays a file that is Opus already, so the test needs no other program."""

    def __init__(self, path):
        self.packets = discord.oggparse.OggStream(open(path, "rb")).iter_packets()
        next(self.packets), next(self.packets)  # the two packets with the names

    def read(self):
        return next(self.packets, b"")

    def is_opus(self):
        return True


@client.event
async def on_ready():
    await tree.sync()
    print("READY", flush=True)


@client.event
async def on_member_join(member):
    message = await member.guild.system_channel.send(f"Welcome {member.name}!")
    await message.add_reaction("👋")
    await member.add_roles(discord.utils.get(member.guild.roles, name="Newbie"))


heard = set()
for name in [
    "thread_create",
    "thread_member_join",
    "webhooks_update",
    "invite_create",
    "guild_emojis_update",
    "guild_stickers_update",
    "scheduled_event_create",
    "automod_rule_create",
    "poll_vote_add",
    "automod_action",
]:

    def listen(name):
        async def handler(*_):
            heard.add(name)

        setattr(client, f"on_{name}", handler)

    listen(name)

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)


async def extras(message):
    guild, channel, now = message.guild, message.channel, discord.utils.utcnow()
    thread = await message.create_thread(name="talk")
    await thread.send("in thread")
    await thread.add_user(message.author)
    await thread.edit(archived=True)
    hook = await channel.create_webhook(name="hook")
    sent = await hook.send("by hook", username="Robo", wait=True)
    await sent.edit(content="by hook 2")
    invite = await channel.create_invite(max_age=60, unique=True)
    assert next(i for i in await guild.invites() if i.code == invite.code).uses == 0
    emoji = await guild.create_custom_emoji(name="party", image=PNG)
    await message.add_reaction(emoji)
    await guild.create_sticker(
        name="wave",
        description="hello",
        emoji="x",
        file=discord.File(io.BytesIO(PNG), "w.png"),
    )
    forum = await guild.create_forum(
        "help", available_tags=[discord.ForumTag(name="bug")]
    )
    post = await forum.create_thread(
        name="Broken", content="why", applied_tags=[forum.available_tags[0]]
    )
    assert post.message.content == "why"
    await guild.create_scheduled_event(
        name="Party",
        start_time=now + datetime.timedelta(hours=1),
        end_time=now + datetime.timedelta(hours=2),
        entity_type=discord.EntityType.external,
        location="Park",
        privacy_level=discord.PrivacyLevel.guild_only,
    )
    await guild.create_automod_rule(
        name="Words",
        event_type=discord.AutoModRuleEventType.message_send,
        trigger=discord.AutoModTrigger(keyword_filter=["badword"]),
        actions=[discord.AutoModRuleAction()],
        enabled=True,
    )
    poll = discord.Poll("Best?", datetime.timedelta(hours=1))
    poll.add_answer(text="A").add_answer(text="B")
    await channel.send(poll=poll)


async def shop(message):
    vip = next(
        x
        for x in await client.fetch_skus()
        if x.name == "VIP" and x.type is discord.SKUType.subscription
    )
    await client.create_entitlement(
        vip, message.author, discord.EntitlementOwnerType.user
    )
    mine = [x async for x in client.entitlements(user=message.author)]
    assert [x.sku_id for x in mine] == [vip.id]
    await mine[0].delete()
    view = discord.ui.View()
    view.add_item(discord.ui.Button(style=discord.ButtonStyle.premium, sku_id=vip.id))
    await message.channel.send("shop ok", view=view)


@client.event
async def on_subscription_create(subscription):
    sku = next(x for x in await client.fetch_skus() if x.id == subscription.sku_ids[0])
    found = [x async for x in sku.subscriptions(user=subscription.user)]
    await client.guilds[0].system_channel.send(
        f"plan {sku.name} {len(found)} {subscription.status.name}"
    )


@client.event
async def on_message(message):
    if message.content == "!shop":
        try:
            await shop(message)
        except Exception:
            await message.channel.send(f"shop failed: {traceback.format_exc()[-1800:]}")
    if message.content == "!extras":
        try:
            await extras(message)
            await message.channel.send("extras ok")
        except Exception:
            await message.channel.send(
                f"extras failed: {traceback.format_exc()[-1800:]}"
            )
    if message.content == "!heard":
        await message.channel.send(f"heard {len(heard)} of 10: {heard}")
    if message.content == "!sound":
        try:
            line = await message.author.voice.channel.connect(
                timeout=8, reconnect=False
            )
            done = asyncio.Event()
            loop = asyncio.get_running_loop()
            line.play(
                OggFile(pathlib.Path(__file__).parent.parent / "beep.ogg"),
                after=lambda e: loop.call_soon_threadsafe(done.set),
            )
            await asyncio.wait_for(done.wait(), 8)
            await message.channel.send("played")
            await line.disconnect()
        except Exception:
            await message.channel.send(
                f"sound failed: {traceback.format_exc()[-1800:]}"
            )
    if message.content == "!gone":
        await message.delete()
    if message.content == "!ping":
        await message.reply("pong")
    if message.content == "!card":
        picture = await message.author.display_avatar.read()
        embed = discord.Embed(title="Card").set_image(url="attachment://card.png")
        await message.channel.send(
            file=discord.File(io.BytesIO(picture), "card.png"), embed=embed
        )
        await message.author.send("hello in private")
        await message.guild.create_text_channel("made by bot", topic="x")
        await message.pin()
    if message.content == "!kick alice":
        try:
            await discord.utils.get(message.guild.members, name="alice").kick()
        except discord.Forbidden as e:
            await message.reply(f"error {e.code}")


client.run(os.environ["TOKEN"], log_level=30)
