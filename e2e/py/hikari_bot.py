import fakecord
fakecord.connect()

import os
import hikari

bot = hikari.GatewayBot(token=os.environ["TOKEN"], intents=hikari.Intents.ALL, banner=None)


@bot.listen()
async def ready(event: hikari.ShardReadyEvent) -> None:
    app = await bot.rest.fetch_application()
    panel = (
        bot.rest.slash_command_builder("panel", "Shows a panel")
        .add_option(hikari.CommandOption(type=hikari.OptionType.STRING, name="topic", description="x", is_required=True, autocomplete=True))
        .add_option(hikari.CommandOption(type=hikari.OptionType.USER, name="who", description="x", is_required=True))
    )
    await bot.rest.set_application_commands(app.id, [
        panel, bot.rest.slash_command_builder("fancy", "New style components"), bot.rest.context_menu_command_builder(hikari.CommandType.USER, "Info"),
    ])
    print("READY", flush=True)


@bot.listen()
async def joined(event: hikari.MemberCreateEvent) -> None:
    guild = event.get_guild()
    message = await bot.rest.create_message(guild.system_channel_id, f"Welcome {event.member.username}!")
    await message.add_reaction("👋")
    await event.member.add_role(next(r for r in guild.get_roles().values() if r.name == "Newbie"))


@bot.listen()
async def said(event: hikari.GuildMessageCreateEvent) -> None:
    if event.content == "!ping":
        await event.message.respond("pong", reply=True)
    if event.content == "!card":
        picture = await event.author.display_avatar_url.read()
        embed = hikari.Embed(title="Card").set_image(hikari.Bytes(picture, "card.png"))
        await event.message.respond(embed)
        await event.author.send("hello in private")
        await event.get_guild().create_text_channel("made by bot", topic="x")
        await bot.rest.pin_message(event.channel_id, event.message_id)
    if event.content == "!kick alice":
        alice = next(m for m in event.get_guild().get_members().values() if m.username == "alice")
        try:
            await alice.kick()
        except hikari.ForbiddenError as e:
            await event.message.respond(f"error {int(e.code)}", reply=True)


def panel_rows():
    buttons = bot.rest.build_message_action_row()
    buttons.add_interactive_button(hikari.ButtonStyle.PRIMARY, "open", label="Open")
    menu = bot.rest.build_message_action_row()
    menu.add_text_menu("pick").add_option("A", "a").add_option("B", "b")
    return [buttons, menu]


@bot.listen()
async def used(event: hikari.InteractionCreateEvent) -> None:
    i = event.interaction
    now, later = hikari.ResponseType.MESSAGE_CREATE, hikari.ResponseType.DEFERRED_MESSAGE_CREATE
    if isinstance(i, hikari.AutocompleteInteraction):
        await i.create_response([hikari.impl.AutocompleteChoiceBuilder(name=i.options[0].value.upper(), value=i.options[0].value)])
    elif isinstance(i, hikari.CommandInteraction) and i.command_name == "panel":
        await i.create_initial_response(later)
        who = i.resolved.members[next(o.value for o in i.options if o.name == "who")]
        await i.edit_initial_response(f"{i.options[0].value} {who.username}", components=panel_rows())
        await i.execute("followed")
    elif isinstance(i, hikari.CommandInteraction) and i.command_name == "fancy":
        box = hikari.impl.ContainerComponentBuilder(accent_color=hikari.Color(255))
        box.add_text_display("fancy text")
        await i.create_initial_response(now, component=box)
    elif isinstance(i, hikari.CommandInteraction):
        await i.create_initial_response(now, f"info {i.resolved.users[i.target_id].username}")
    elif isinstance(i, hikari.ComponentInteraction) and i.custom_id == "open":
        row = bot.rest.build_modal_action_row().add_text_input("name", "Name")
        await i.create_modal_response("Form", "form", component=row)
    elif isinstance(i, hikari.ComponentInteraction):
        await i.create_initial_response(hikari.ResponseType.MESSAGE_UPDATE, f"picked {i.values[0]}")
    elif isinstance(i, hikari.ModalInteraction):
        await i.create_initial_response(now, f"hi {i.components[0][0].value}", flags=hikari.MessageFlag.EPHEMERAL)


bot.run(check_for_updates=False)
