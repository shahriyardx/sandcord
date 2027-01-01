"""A bot with several connections (shards). Each one must get its own servers and nothing else."""

import hikari
import hikari_every as kit
from hikari_every import TOKEN, URL, aiohttp, asyncio, control, same, step

N = 3


async def main():
    kit.http = aiohttp.ClientSession()
    bot = hikari.GatewayBot(
        TOKEN,
        rest_url=URL + "/api/v10",
        intents=hikari.Intents.ALL,
        banner=None,
        logs="ERROR",
    )
    got = []

    @bot.listen(hikari.Event)
    async def note(e):
        got.append(e)

    async def came(kind, test=lambda e: True, wait=6):
        for _ in range(int(wait / 0.02)):
            for e in got:
                if isinstance(e, kind) and test(e):
                    return e
            await asyncio.sleep(0.02)
        raise AssertionError(f"{kind.__name__} did not come")

    async with kit.http.get(f"{URL}/sandcord/state") as r:
        state = await r.json()
    ids = {u["username"]: u["id"] for u in state["users"]}
    async with kit.http.get(
        f"{URL}/api/v10/users/@me", headers={"authorization": f"Bot {TOKEN}"}
    ) as r:
        me = (await r.json())["id"]
    # Servers until each shard has one.
    guilds = [state["guilds"][0]["id"]]
    while len({(int(g) >> 22) % N for g in guilds}) < N:
        g = (await control("guild", name=f"S{len(guilds)}", owner_id=ids["you"]))["id"]
        await control("join", guild_id=g, user_id=me)
        guilds.append(g)
    home = lambda g: (int(g) >> 22) % N
    text = {}
    async with step("shards: start, one after the other", 25):
        await bot.start(shard_count=N, check_for_updates=False)
        same((bot.shard_count, sorted(bot.shards)), (N, [0, 1, 2]))
        same(all(s.is_connected for s in bot.shards.values()), True)
        for g in guilds:
            e = await came(hikari.GuildAvailableEvent, lambda e: str(e.guild_id) == g)
            same(e.shard.id, home(g))
            text[g] = next(
                c.id for c in e.guild.get_channels().values() if c.name == "general"
            )
        for i in range(N):
            same(
                {
                    str(x)
                    for e in got
                    if isinstance(e, hikari.ShardReadyEvent) and e.shard.id == i
                    for x in e.unavailable_guilds
                },
                {g for g in guilds if home(g) == i},
            )
    async with step("shards: messages, private chats, members"):
        for g in guilds:
            await control(
                "message", user_id=ids["you"], channel_id=text[g], content=f"in {g}"
            )
            e = await came(
                hikari.GuildMessageCreateEvent, lambda e: e.content == f"in {g}"
            )
            same(e.shard.id, home(g))
        await asyncio.sleep(0.1)
        same(
            sum(isinstance(e, hikari.GuildMessageCreateEvent) for e in got), len(guilds)
        )
        dm = await bot.rest.create_dm_channel(int(ids["bob"]))
        await control("message", user_id=ids["bob"], channel_id=dm.id, content="psst")
        same((await came(hikari.DMMessageCreateEvent)).shard.id, 0)
        for g in guilds:
            await bot.request_guild_members(int(g))
            same(
                (
                    await came(hikari.MemberChunkEvent, lambda e: str(e.guild_id) == g)
                ).shard.id,
                home(g),
            )
        away = next(g for g in guilds if home(g) == 1)
        await bot.update_voice_state(
            int(away),
            next(
                c.id
                for c in await bot.rest.fetch_guild_channels(int(away))
                if c.name == "General"
            ),
        )
        same((await came(hikari.VoiceServerUpdateEvent)).shard.id, 1)
        await bot.update_presence(status=hikari.Status.IDLE)
    async with step("shards: a command goes to the shard of its server"):
        cmd = await bot.rest.create_slash_command(int(me), "hi", "x")

        @bot.listen(hikari.InteractionCreateEvent)
        async def answer(e):
            await e.interaction.create_initial_response(4, f"shard {e.shard.id}")

        for g in guilds:
            r = await control(
                "interaction",
                type=2,
                user_id=ids["you"],
                channel_id=text[g],
                app_id=me,
                command_id=cmd.id,
            )
            same(r["result"], "message")
            await came(
                hikari.GuildMessageCreateEvent,
                lambda e: e.content == f"shard {home(g)}" and str(e.guild_id) == g,
            )
    async with step("shards: a drop hits all, and all come back", 20):
        got.clear()
        await control("disconnect", app_id=me)
        for i in range(N):
            await came(hikari.ShardResumedEvent, lambda e: e.shard.id == i, 12)
        await control(
            "message", user_id=ids["you"], channel_id=text[guilds[-1]], content="after"
        )
        await came(hikari.GuildMessageCreateEvent, lambda e: e.content == "after")
    async with step("shards: new server and leave"):
        g = (await control("guild", name="New", owner_id=ids["you"]))["id"]
        await control("join", guild_id=g, user_id=me)
        same(
            (
                await came(hikari.GuildJoinEvent, lambda e: str(e.guild_id) == g)
            ).shard.id,
            home(g),
        )
        await bot.rest.leave_guild(int(g))
        same(
            (
                await came(hikari.GuildLeaveEvent, lambda e: str(e.guild_id) == g)
            ).shard.id,
            home(g),
        )
    await bot.close()
    async with step("shards: only some of them", 20):
        part = hikari.GatewayBot(
            TOKEN,
            rest_url=URL + "/api/v10",
            intents=hikari.Intents.ALL_UNPRIVILEGED,
            banner=None,
            logs="ERROR",
        )
        seen = []

        @part.listen(hikari.GuildAvailableEvent)
        async def one(e):
            seen.append(str(e.guild_id))

        await part.start(shard_ids=[2], shard_count=N, check_for_updates=False)
        await asyncio.sleep(0.3)
        same(set(seen), {g for g in guilds if home(g) == 2})
        await part.close()
    await kit.http.close()
    print("REPORT " + kit.json.dumps({"failed": kit.failed}), flush=True)


asyncio.run(main())
