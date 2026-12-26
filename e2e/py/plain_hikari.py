"""A bot with no helper: hikari itself gets the address of fakecord."""
import os

import hikari

url = os.environ["FAKECORD_URL"]
bot = hikari.GatewayBot(os.environ["TOKEN"], intents=hikari.Intents.ALL, rest_url=f"{url}/api/v10", banner=None)


@bot.listen()
async def on_message(event: hikari.GuildMessageCreateEvent) -> None:
    if event.content == "!ping":
        await event.message.respond("pong 200")


bot.run(check_for_updates=False)
