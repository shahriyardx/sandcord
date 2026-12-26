import fakecord
fakecord.connect()

import os
import hikari

bot = hikari.GatewayBot(token=os.environ["TOKEN"], intents=hikari.Intents.ALL, banner=None)


@bot.listen()
async def ready(event: hikari.ShardReadyEvent) -> None:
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


bot.run(check_for_updates=False)
