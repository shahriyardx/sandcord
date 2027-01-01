"""A hikari bot that uses every REST call and waits for every event that hikari knows. It also plays the people.

It prints one JSON line: what failed, which calls it never used, and which events never came.
"""

import asyncio
import base64
import datetime as dt
import inspect
import json
import os
import traceback

import aiohttp
import hikari
from hikari.impl import special_endpoints as sp

URL, TOKEN = os.environ["SANDCORD_URL"], os.environ["TOKEN"]
bot = hikari.GatewayBot(
    TOKEN,
    rest_url=URL + "/api/v10",
    intents=hikari.Intents.ALL,
    banner=None,
    logs="ERROR",
    auto_chunk_members=True,
)
hikari.urls.CDN_URL = URL + "/cdn"
PNG = hikari.Bytes(
    base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    ),
    "w.png",
)
OGG = hikari.Bytes(b"OggS\x00\x02 not really a sound", "voice.ogg", "audio/ogg")
failed: dict[str, str] = {}
used: set[str] = set()
options: dict[str, set[str]] = {}
events: dict[str, list] = {}
http: aiohttp.ClientSession
now = lambda **k: dt.datetime.now(dt.timezone.utc) + dt.timedelta(**k)

# ---- Notes each call ----
CALLS = [
    n
    for n, f in inspect.getmembers(type(bot.rest))
    if not n.startswith("_") and callable(f) and n not in ("start", "close")
]
SHAPES = {
    n: [
        p
        for p in inspect.signature(getattr(type(bot.rest), n)).parameters
        if p != "self"
    ]
    for n in CALLS
}
for _name in CALLS:

    def _wrap(name, real):
        shape = inspect.signature(real)

        def call(self, *a, **k):
            used.add(name)
            options.setdefault(name, set()).update(shape.bind(self, *a, **k).arguments)
            return real(self, *a, **k)

        return call

    setattr(type(bot.rest), _name, _wrap(_name, getattr(type(bot.rest), _name)))
WAITED = [
    c
    for _, c in inspect.getmembers(hikari.events, inspect.isclass)
    if issubclass(c, hikari.Event) and not inspect.isabstract(c)
]


@bot.listen(hikari.Event)
async def note(e: hikari.Event) -> None:
    events.setdefault(type(e).__name__, []).append(e)
    if isinstance(e, hikari.ExceptionEvent):
        failed.setdefault(
            f"listener {type(e.failed_event).__name__}", repr(e.exception)
        )


async def came(kind, test=lambda e: True, wait=3.0):
    """Waits for an event."""
    for _ in range(int(wait / 0.02)):
        for e in events.get(kind.__name__, []):
            if test(e):
                return e
        await asyncio.sleep(0.02)
    raise AssertionError(f"{kind.__name__} did not come")


class step:
    """One feature. A fault here does not stop the others."""

    def __init__(self, name, limit=9):
        self.name, self.seconds = name, limit

    async def __aenter__(self):
        self.limit = asyncio.timeout(self.seconds)
        await self.limit.__aenter__()
        return self

    async def __aexit__(self, kind, e, tb):
        try:
            await self.limit.__aexit__(kind, e, tb)
        except TimeoutError as x:
            e = x
        if e is None or not isinstance(e, Exception):
            return False
        line = next(
            (
                f.lineno
                for f in reversed(traceback.extract_tb(tb))
                if f.filename.startswith(os.path.dirname(__file__) + "/hikari_")
                and f.name not in ("same", "refused", "came", "control", "person")
            ),
            0,
        )
        failed[self.name] = f"line {line}: {type(e).__name__}: {str(e)[:400]}"
        return True


def same(got, want, what=""):
    assert got == want, f"{what} got {got!r}, want {want!r}"


async def refused(code, coro):
    try:
        await coro
    except hikari.ClientHTTPResponseError as e:
        return same(int(e.code), code, "error code")
    raise AssertionError(f"no error {code}")


# ---- The people ----
async def control(path, **body):
    async with http.post(
        f"{URL}/sandcord/{path}",
        json={
            k: (
                str(v)
                if isinstance(v, hikari.Snowflakeish)
                and not isinstance(v, bool)
                and v > 10**9
                else v
            )
            for k, v in body.items()
        },
    ) as r:
        text = await r.text()
        assert r.status < 300, f"/sandcord/{path}: {r.status} {text[:200]}"
        return json.loads(text) if text else None


async def person(who, method, path, body=None):
    async with http.request(method, f"{URL}/sandcord/as/{who}{path}", json=body) as r:
        text = await r.text()
        assert r.status < 300, f"{method} {path} as {who}: {r.status} {text[:200]}"
        return json.loads(text) if text else None


async def everything():
    rest = bot.rest
    async with http.get(f"{URL}/sandcord/state") as r:
        state = await r.json()
    ids = {u["username"]: hikari.Snowflake(u["id"]) for u in state["users"]}
    you, alice, bob, charlie = ids["you"], ids["alice"], ids["bob"], ids["charlie"]
    guild = hikari.Snowflake(state["guilds"][0]["id"])
    me = await rest.fetch_my_user()
    app = await rest.fetch_application()
    channels = await rest.fetch_guild_channels(guild)
    general = next(c for c in channels if c.name == "general")
    voice = next(c for c in channels if isinstance(c, hikari.GuildVoiceChannel))
    # Only the owner can give a bot the rights of an administrator.
    boss = await person(
        you, "POST", f"/guilds/{guild}/roles", {"name": "Boss", "permissions": "8"}
    )
    await person(
        you, "PATCH", f"/guilds/{guild}/roles", [{"id": boss["id"], "position": 4}]
    )
    boss = await rest.fetch_role(guild, int(boss["id"]))
    await control("role", guild_id=guild, user_id=me.id, role_id=boss.id)

    async with step("start: gateway address and bot info"):
        assert (await rest.fetch_gateway_url()).startswith("ws")
        info = await rest.fetch_gateway_bot_info()
        same(info.shard_count, 1)
        assert info.session_start_limit.remaining > 0
    async with step("application: read and change"):
        same(app.id, me.id)
        new = await rest.edit_application(
            description="All of it",
            tags=["test", "all"],
            icon=PNG,
            cover_image=PNG,
            install_params=hikari.applications.ApplicationInstallParameters(
                scopes=["bot"], permissions=hikari.Permissions.SEND_MESSAGES
            ),
        )
        same((new.description, sorted(new.tags)), ("All of it", ["all", "test"]))
        assert new.icon_hash and new.cover_image_hash
        assert await new.make_icon_url().read()
    async with step("my user: name and pictures"):
        mine = await rest.edit_my_user(username="every", avatar=PNG, banner=PNG)
        same(mine.username, "every")
        assert mine.avatar_hash and mine.banner_hash
        await came(hikari.OwnUserUpdateEvent)
        assert await mine.make_avatar_url().read()
        assert await mine.make_banner_url().read()
        assert await mine.default_avatar_url.read()
        same((await rest.fetch_user(bob)).username, "bob")
        assert [g.id async for g in rest.fetch_my_guilds()] == [guild]
        mm = await rest.edit_my_member(
            guild, nickname="Every", avatar=PNG, banner=PNG, bio="hi", reason="look"
        )
        same(mm.nickname, "Every")
        assert mm.guild_avatar_hash and mm.guild_banner_hash
        await refused(
            20001, rest.fetch_my_member(guild)
        )  # Only for the token of a person.

    # ---- Messages ----
    async with step("messages: send, edit, reply, read, pin, delete"):
        m = await rest.create_message(
            general,
            "one",
            tts=True,
            nonce="n1",
            flags=hikari.MessageFlag.SUPPRESS_NOTIFICATIONS,
        )
        assert m.is_tts and hikari.MessageFlag.SUPPRESS_NOTIFICATIONS in m.flags
        same(m.nonce, "n1")
        await came(hikari.GuildMessageCreateEvent, lambda e: e.message_id == m.id)
        e = (
            hikari.Embed(
                title="T",
                description="D",
                url="https://x.y/z",
                color=0x123456,
                timestamp=now(),
            )
            .add_field("a", "b", inline=True)
            .set_author(name="A", url="https://a.b", icon=PNG)
            .set_footer("F", icon=PNG)
            .set_image(PNG)
            .set_thumbnail(PNG)
        )
        r2 = await rest.create_message(
            general,
            "two @everyone",
            embed=e,
            attachment=hikari.Bytes(b"text", "a.txt"),
            reply=m,
            mentions_reply=True,
            mentions_everyone=True,
        )
        same(
            (r2.type, r2.referenced_message.id, r2.mentions_everyone),
            (hikari.MessageType.REPLY, m.id, True),
        )
        same(
            (
                r2.embeds[0].title,
                r2.embeds[0].fields[0].is_inline,
                int(r2.embeds[0].color),
            ),
            ("T", True, 0x123456),
        )
        same(await r2.attachments[0].read(), b"text")
        same((r2.attachments[0].media_type or "").split(";")[0], "text/plain")
        assert await r2.embeds[0].image.read()
        ed = await rest.edit_message(general, r2, "three", embed=None, attachments=None)
        same((ed.content, list(ed.embeds), list(ed.attachments)), ("three", [], []))
        assert ed.edited_timestamp
        await came(hikari.GuildMessageUpdateEvent, lambda x: x.message_id == r2.id)
        ed = await rest.edit_message(
            general, r2, flags=hikari.MessageFlag.SUPPRESS_EMBEDS
        )
        assert hikari.MessageFlag.SUPPRESS_EMBEDS in ed.flags
        same((await rest.fetch_message(general, r2)).content, "three")
        same([x.id async for x in rest.fetch_messages(general, after=m)][:1], [r2.id])
        assert [x.id async for x in rest.fetch_messages(general, before=r2)][0] == m.id
        assert m.id in [
            x.id async for x in rest.fetch_messages(general, around=m).limit(50)
        ]  # Without a limit hikari asks for ever.
        await rest.pin_message(general, m)
        await came(hikari.GuildPinsUpdateEvent)
        pins = [p async for p in rest.fetch_pins(general)]
        same(pins[0].message.id, m.id)
        await rest.unpin_message(general, m)
        await rest.delete_message(general, r2, reason="bye")
        await came(hikari.GuildMessageDeleteEvent, lambda x: x.message_id == r2.id)
        await refused(10008, rest.fetch_message(general, r2))
        many = [await rest.create_message(general, f"n{i}") for i in range(3)]
        await rest.delete_messages(general, many)
        await came(hikari.GuildBulkMessageDeleteEvent)
        await rest.trigger_typing(general)
        await came(hikari.GuildTypingEvent, lambda x: x.user_id == me.id)
        await control("typing", user_id=bob, channel_id=general.id)
        await came(hikari.GuildTypingEvent, lambda x: x.user_id == bob)
    async with step("messages: who is mentioned"):
        x = await rest.create_message(
            general,
            f"<@{bob}> <@&{boss.id}> <#{general.id}>",
            user_mentions=[bob],
            role_mentions=False,
        )
        same((list(x.user_mentions_ids), list(x.role_mention_ids)), ([bob], []))
        x = await rest.create_message(general, f"<@{bob}>", user_mentions=False)
        same(list(x.user_mentions_ids), [])
    async with step("messages: forward"):
        src = await rest.create_message(general, "to forward", attachment=PNG)
        fw = await rest.forward_message(general, src, channel_from=general)
        same(
            (
                int(fw.message_reference.type),
                fw.message_snapshots[0].content,
                len(fw.message_snapshots[0].attachments),
            ),
            (1, "to forward", 1),
        )
    async with step("messages: voice message"):
        v = await rest.create_voice_message(general, OGG, "AAAA", 1.5)
        assert hikari.MessageFlag.IS_VOICE_MESSAGE in v.flags
        same((v.attachments[0].waveform, v.attachments[0].duration), ("AAAA", 1.5))
    async with step("messages: search"):
        await rest.create_message(general, "a needle in hay")
        found = rest.search_messages(
            guild, content="needle", authors=[me.id], channels=[general.id]
        )
        found = await found if inspect.isawaitable(found) else [y async for y in found]
        assert found.total_results == 1 and "needle" in str(
            [
                y.content
                for x in found.messages
                for y in (x if isinstance(x, (list, tuple)) else [x])
            ]
        ), found
    async with step("reactions"):
        m = await rest.create_message(general, "react")
        for y in ("👍", "🎉"):
            await rest.add_reaction(general, m, y)
        await control(
            "reaction", user_id=bob, channel_id=general.id, message_id=m.id, emoji="👍"
        )
        ev = await came(hikari.GuildReactionAddEvent, lambda x: x.user_id == bob)
        same((ev.emoji_name, ev.member.username), ("👍", "bob"))
        same(
            sorted(
                [
                    u.username
                    async for u in rest.fetch_reactions_for_emoji(general, m, "👍")
                ]
            ),
            ["bob", "every"],
        )
        same(
            [
                u
                async for u in rest.fetch_reactions_for_emoji(
                    general, m, "👍", reaction_type=hikari.ReactionType.BURST
                )
            ],
            [],
            "super reactions",
        )
        await rest.delete_reaction(general, m, bob, "👍")
        await came(hikari.GuildReactionDeleteEvent, lambda x: x.user_id == bob)
        await rest.delete_my_reaction(general, m, "👍")
        await rest.delete_all_reactions_for_emoji(general, m, "🎉")
        await came(hikari.GuildReactionDeleteEmojiEvent)
        await rest.delete_all_reactions(general, m)
        await came(hikari.GuildReactionDeleteAllEvent)
        same(list((await rest.fetch_message(general, m)).reactions), [])
    async with step("polls"):
        poll = await rest.create_message(
            general,
            poll=sp.PollBuilder(
                question_text="Best?",
                duration=1,
                allow_multiselect=True,
                answers=[
                    sp.PollAnswerBuilder(text="A", emoji="🅰️"),
                    sp.PollAnswerBuilder(text="B"),
                ],
            ),
        )
        same(
            (
                poll.poll.question.text,
                len(poll.poll.answers),
                poll.poll.allow_multiselect,
            ),
            ("Best?", 2, True),
        )
        await control(
            "poll/vote",
            user_id=bob,
            channel_id=general.id,
            message_id=poll.id,
            answer_ids=[1],
        )
        await came(hikari.PollVoteCreateEvent)
        voters = await rest.fetch_poll_voters(general, poll, 1)
        same([u.username for u in voters], ["bob"])
        await control(
            "poll/vote",
            user_id=bob,
            channel_id=general.id,
            message_id=poll.id,
            answer_ids=[],
        )
        await came(hikari.PollVoteDeleteEvent)
        # As on real Discord, the first answer still says that the votes are not final.
        assert not (await rest.end_poll(general, poll)).poll.results.is_finalized
        assert (await rest.fetch_message(general, poll)).poll.results.is_finalized
        await came(
            hikari.GuildMessageCreateEvent,
            lambda x: x.message.type == hikari.MessageType.POLL_RESULT,
        )
    async with step("direct messages"):
        dm = await rest.create_dm_channel(bob)
        d = await rest.create_message(dm, "psst")
        await control("message", user_id=bob, channel_id=dm.id, content="what?")
        got = await came(hikari.DMMessageCreateEvent, lambda x: x.content == "what?")
        await rest.add_reaction(dm, got.message_id, "👍")
        await came(hikari.DMReactionAddEvent)
        await rest.delete_my_reaction(dm, got.message_id, "👍")
        await came(hikari.DMReactionDeleteEvent)
        await rest.edit_message(dm, d, "psst!")
        await came(hikari.DMMessageUpdateEvent)
        await rest.pin_message(dm, d)
        await came(hikari.DMPinsUpdateEvent)
        await control("typing", user_id=bob, channel_id=dm.id)
        await came(hikari.DMTypingEvent, lambda x: x.user_id == bob)
        await rest.delete_message(dm, d)
        await came(hikari.DMMessageDeleteEvent)
        await control("user", user_id=charlie, dms_open=False)
        await refused(
            50007, rest.create_message(await rest.create_dm_channel(charlie), "hi")
        )
        await control("user", user_id=charlie, dms_open=True)

    # ---- Components ----
    async with step("components: all parts of a message (V2)"):
        row = sp.MessageActionRowBuilder()
        for st in (
            hikari.ButtonStyle.PRIMARY,
            hikari.ButtonStyle.SECONDARY,
            hikari.ButtonStyle.SUCCESS,
            hikari.ButtonStyle.DANGER,
        ):
            row.add_interactive_button(
                st,
                f"b{int(st)}",
                label=st.name,
                emoji="👍",
                is_disabled=st == hikari.ButtonStyle.DANGER,
            )
        row.add_link_button("https://x.y", label="link")
        section = sp.SectionComponentBuilder(
            accessory=sp.ThumbnailComponentBuilder(
                media=PNG, description="d", spoiler=True
            )
        ).add_text_display("in section")
        box = sp.ContainerComponentBuilder(accent_color=hikari.Color(255), spoiler=True)
        box.add_text_display("in box")
        box.add_separator(divider=True, spacing=hikari.SpacingType.LARGE)
        box.add_component(section)
        gallery = sp.MediaGalleryComponentBuilder().add_media_gallery_item(
            PNG, description="g"
        )
        m = await rest.create_message(
            general,
            components=[
                sp.TextDisplayComponentBuilder(content="top"),
                box,
                gallery,
                sp.FileComponentBuilder(file=hikari.Bytes(b"x", "f.txt")),
                row,
            ],
        )
        same([int(c.type) for c in m.components], [10, 17, 12, 13, 1])
        same([int(c.type) for c in m.components[1].components], [10, 14, 9])
        same(
            (
                m.components[4].components[3].is_disabled,
                m.components[4].components[4].url,
            ),
            (True, "https://x.y"),
        )
        assert await m.components[2].items[0].media.resource.read()
    # ---- Commands and interactions ----
    answers: dict[str, object] = {}

    @bot.listen(hikari.InteractionCreateEvent)
    async def interaction(ev):
        i = ev.interaction
        key = getattr(i, "custom_id", None) or getattr(i, "command_name", None)
        do = answers.get(
            ("auto " if isinstance(i, hikari.AutocompleteInteraction) else "")
            + str(key)
        )
        if do:
            async with step(f"interaction {key} ({type(i).__name__})"):
                await do(i)

    async def use(kind, user=bob, channel=None, **body):
        return await control(
            "interaction",
            type=kind,
            user_id=user,
            channel_id=channel or general.id,
            **body,
        )

    T = hikari.OptionType
    async with step("commands: make, read, change, delete"):
        opt = lambda type_, name, **k: hikari.CommandOption(
            type=type_, name=name, description="x", **k
        )
        full = await rest.create_slash_command(
            app.id,
            "full",
            "All options",
            name_localizations={"de": "voll"},
            description_localizations={"de": "Alles"},
            default_member_permissions=hikari.Permissions.SEND_MESSAGES,
            nsfw=False,
            options=[
                opt(T.STRING, "text", is_required=True, min_length=1, max_length=20),
                opt(
                    T.INTEGER,
                    "num",
                    choices=[hikari.CommandChoice(name="one", value=1)],
                ),
                opt(T.FLOAT, "dec", min_value=0.5, max_value=9.5),
                opt(T.BOOLEAN, "yes"),
                opt(T.USER, "who"),
                opt(T.CHANNEL, "where", channel_types=[hikari.ChannelType.GUILD_TEXT]),
                opt(T.ROLE, "role"),
                opt(T.MENTIONABLE, "any"),
                opt(T.ATTACHMENT, "file"),
                opt(T.STRING, "auto", autocomplete=True),
            ],
        )
        same(
            (
                full.name_localizations["de"],
                full.options[1].choices[0].value,
                full.options[2].max_value,
                full.options[0].max_length,
            ),
            ("voll", 1, 9.5, 20),
        )
        g = await rest.create_slash_command(app.id, "here", "Guild only", guild=guild)
        same(g.guild_id, guild)
        ctx = await rest.create_context_menu_command(
            app.id, hikari.CommandType.MESSAGE, "Look at it"
        )
        same(
            (await rest.fetch_application_command(app.id, ctx)).type,
            hikari.CommandType.MESSAGE,
        )
        same(
            (
                await rest.edit_application_command(
                    app.id, g, guild=guild, description="New text"
                )
            ).description,
            "New text",
        )
        same(
            sorted(c.name for c in await rest.fetch_application_commands(app.id)),
            ["Look at it", "full"],
        )
        same(
            [
                c.name
                for c in await rest.fetch_application_commands(app.id, guild=guild)
            ],
            ["here"],
        )
        await rest.delete_application_command(app.id, g, guild=guild)
        same(list(await rest.fetch_application_commands(app.id, guild=guild)), [])
        group = rest.slash_command_builder("tree", "Groups").add_option(
            hikari.CommandOption(
                type=T.SUB_COMMAND_GROUP,
                name="branch",
                description="x",
                options=[
                    hikari.CommandOption(
                        type=T.SUB_COMMAND,
                        name="leaf",
                        description="x",
                        options=[opt(T.STRING, "t")],
                    )
                ],
            )
        )
        both = (
            rest.slash_command_builder("anywhere", "In all places")
            .set_context_types(
                [
                    hikari.ApplicationContextType.GUILD,
                    hikari.ApplicationContextType.BOT_DM,
                ]
            )
            .set_integration_types([hikari.ApplicationIntegrationType.GUILD_INSTALL])
        )
        made = await rest.set_application_commands(
            app.id,
            [
                group,
                both,
                rest.slash_command_builder("full", "All options")
                .add_option(opt(T.STRING, "text", is_required=True))
                .add_option(opt(T.USER, "who"))
                .add_option(opt(T.CHANNEL, "where"))
                .add_option(opt(T.ROLE, "role"))
                .add_option(opt(T.ATTACHMENT, "file"))
                .add_option(opt(T.STRING, "auto", autocomplete=True)),
                rest.context_menu_command_builder(hikari.CommandType.USER, "Info"),
                rest.context_menu_command_builder(hikari.CommandType.MESSAGE, "Quote"),
                rest.slash_command_builder("later", "x"),
                rest.slash_command_builder("form", "x"),
                rest.slash_command_builder("sound", "x"),
                rest.slash_command_builder("menus", "x"),
                rest.slash_command_builder("silent", "x"),
            ],
        )
        same(len(made), 10)
        cmd = {c.name: c for c in made}
        same(
            set(cmd["anywhere"].context_types),
            {hikari.ApplicationContextType.GUILD, hikari.ApplicationContextType.BOT_DM},
        )
    cmd = {c.name: c for c in await rest.fetch_application_commands(app.id)}
    run = lambda name, **k: use(2, app_id=app.id, command_id=cmd[name].id, **k)
    async with step("command permissions"):
        await rest.fetch_application_guild_commands_permissions(app.id, guild)

    async with step(
        "slash command: all option types, answer, edit, more answers, delete"
    ):
        got = {}

        async def full_(i):
            got["i"] = i
            await i.create_initial_response(
                hikari.ResponseType.MESSAGE_CREATE,
                "first",
                embed=hikari.Embed(title="E"),
                attachment=PNG,
            )
            r = await i.fetch_initial_response()
            same((r.content, len(r.attachments)), ("first", 1))
            await i.edit_initial_response("second", attachments=None)
            f = await i.execute("follow", flags=hikari.MessageFlag.EPHEMERAL)
            await i.edit_message(f, "follow 2")
            same((await i.fetch_message(f)).content, "follow 2")
            await i.delete_message(f)
            await i.delete_initial_response()
            got["done"] = True

        answers["full"] = full_
        await run(
            "full",
            options=[
                {"name": "text", "value": "hello"},
                {"name": "who", "value": str(alice)},
                {"name": "where", "value": str(voice.id)},
                {"name": "role", "value": str(boss.id)},
            ],
            files={
                "file": {"filename": "a.txt", "data": "data:text/plain;base64,aGk="}
            },
        )
        ev = await came(
            hikari.CommandInteractionCreateEvent,
            lambda x: x.interaction.command_name == "full",
        )
        i = ev.interaction
        for _ in range(100):
            if got.get("done"):
                break
            await asyncio.sleep(0.02)
        assert got.get("done"), "the answers did not end"
        same(
            (
                i.resolved.users[alice].username,
                i.resolved.channels[voice.id].name,
                i.resolved.roles[boss.id].name,
            ),
            ("alice", voice.name, "Boss"),
        )
        same(await next(iter(i.resolved.attachments.values())).read(), b"hi")
        same(
            (i.user.id, i.guild_id, str(i.locale), i.context),
            (bob, guild, "en-US", hikari.ApplicationContextType.GUILD),
        )
        assert i.app_permissions and i.member.permissions
    async with step("slash command: groups and autocomplete"):

        async def tree(i):
            await i.create_initial_response(
                hikari.ResponseType.MESSAGE_CREATE,
                i.options[0].options[0].options[0].value,
            )

        async def auto(i):
            await i.create_response([sp.AutocompleteChoiceBuilder(name="N", value="V")])

        answers["tree"], answers["auto full"] = tree, auto
        await run(
            "tree",
            options=[
                {
                    "name": "branch",
                    "options": [
                        {"name": "leaf", "options": [{"name": "t", "value": "deep"}]}
                    ],
                }
            ],
        )
        await came(
            hikari.GuildMessageCreateEvent, lambda x: x.message.content == "deep"
        )
        r = await use(
            4,
            app_id=app.id,
            command_id=cmd["full"].id,
            options=[{"name": "auto", "value": "V", "focused": True}],
        )
        assert "N" in json.dumps(r), r
        await came(hikari.AutocompleteInteractionCreateEvent)
    async with step("commands on a person and on a message"):

        async def info_(i):
            await i.create_initial_response(
                hikari.ResponseType.MESSAGE_CREATE,
                "info " + i.resolved.users[i.target_id].username,
            )

        async def quote(i):
            await i.create_initial_response(
                hikari.ResponseType.MESSAGE_CREATE,
                "quote " + i.resolved.messages[i.target_id].content,
            )

        answers["Info"], answers["Quote"] = info_, quote
        t = await rest.create_message(general, "words")
        await run("Info", target_id=alice)
        await run("Quote", target_id=t.id)
        await came(
            hikari.GuildMessageCreateEvent, lambda x: x.message.content == "info alice"
        )
        m = await came(
            hikari.GuildMessageCreateEvent, lambda x: x.message.content == "quote words"
        )
        same(
            (
                m.message.interaction_metadata.user.id,
                m.message.interaction_metadata.target_message_id,
            ),
            (bob, t.id),
        )
    async with step("answer later, and a voice message as answer"):

        async def later(i):
            await i.create_initial_response(
                hikari.ResponseType.DEFERRED_MESSAGE_CREATE,
                flags=hikari.MessageFlag.EPHEMERAL,
            )
            await i.edit_initial_response("late")

        async def sound(i):
            await rest.create_interaction_voice_message_response(
                i, i.token, OGG, "AAAA", 1.0
            )

        async def silent(i):
            await i.create_initial_response(hikari.ResponseType.DEFERRED_MESSAGE_CREATE)
            await rest.edit_interaction_voice_message_response(
                app.id, i.token, OGG, "AAAA", 1.0
            )

        answers.update(later=later, sound=sound, silent=silent)
        await run("later")
        await run("sound")
        await run("silent")
        await came(
            hikari.GuildMessageCreateEvent,
            lambda x: x.message.flags & hikari.MessageFlag.IS_VOICE_MESSAGE
            and x.message.interaction_metadata,
        )
    async with step("buttons, menus and a form"):

        async def menus(i):
            btn = sp.MessageActionRowBuilder().add_interactive_button(
                hikari.ButtonStyle.PRIMARY, "press", label="P"
            )
            rows = [btn]
            r = sp.MessageActionRowBuilder()
            r.add_text_menu(
                "text", placeholder="p", min_values=1, max_values=2
            ).add_option(
                "A", "a", description="d", emoji="👍", is_default=True
            ).add_option(
                "B", "b"
            )
            rows.append(r)
            for kind, cid in (
                (hikari.ComponentType.USER_SELECT_MENU, "users"),
                (hikari.ComponentType.ROLE_SELECT_MENU, "roles"),
                (hikari.ComponentType.MENTIONABLE_SELECT_MENU, "both"),
            ):
                rows.append(sp.MessageActionRowBuilder().add_select_menu(kind, cid))
            await i.create_initial_response(
                hikari.ResponseType.MESSAGE_CREATE, "menus", components=rows
            )

        async def press(i):
            await i.create_modal_response(
                "Form",
                "form",
                component=sp.ModalActionRowBuilder().add_text_input(
                    "name",
                    "Name",
                    style=hikari.TextInputStyle.PARAGRAPH,
                    placeholder="p",
                    value="v",
                    min_length=1,
                    max_length=9,
                    required=True,
                ),
            )

        async def form(i):
            await i.create_initial_response(
                hikari.ResponseType.MESSAGE_UPDATE,
                "form " + i.components[0].components[0].value,
            )

        async def text(i):
            await i.create_initial_response(
                hikari.ResponseType.MESSAGE_UPDATE, "picked " + ",".join(i.values)
            )

        async def picked(i):
            await i.create_initial_response(hikari.ResponseType.DEFERRED_MESSAGE_UPDATE)
            await i.execute(
                "got "
                + ",".join(
                    x.username if hasattr(x, "username") else x.name
                    for x in [*i.resolved.users.values(), *i.resolved.roles.values()]
                )
            )

        answers.update(
            menus=menus,
            press=press,
            form=form,
            text=text,
            users=picked,
            roles=picked,
            both=picked,
        )
        await run("menus")
        m = (
            await came(
                hikari.GuildMessageCreateEvent, lambda x: x.message.content == "menus"
            )
        ).message
        await use(3, message_id=m.id, custom_id="users", values=[str(alice)])
        await use(3, message_id=m.id, custom_id="roles", values=[str(boss.id)])
        await use(
            3,
            message_id=m.id,
            custom_id="both",
            values=[
                str(alice),
            ],
        )
        await came(
            hikari.GuildMessageCreateEvent, lambda x: x.message.content == "got alice"
        )
        await came(
            hikari.GuildMessageCreateEvent, lambda x: x.message.content == "got Boss"
        )
        await use(3, message_id=m.id, custom_id="text", values=["a", "b"])
        await came(
            hikari.GuildMessageUpdateEvent, lambda x: x.message.content == "picked a,b"
        )
        r = await use(3, message_id=m.id, custom_id="press")
        await use(5, parent_id=r["id"], values={"name": "Ann"})
        await came(hikari.ModalInteractionCreateEvent)
        await came(
            hikari.GuildMessageUpdateEvent, lambda x: x.message.content == "form Ann"
        )
        await came(hikari.ComponentInteractionCreateEvent)
        for f in ("interaction_deferred_builder", "interaction_message_builder"):
            getattr(rest, f)(
                hikari.ResponseType.DEFERRED_MESSAGE_CREATE
                if "deferred" in f
                else hikari.ResponseType.MESSAGE_CREATE
            )
        rest.interaction_modal_builder("a", "b")
        rest.interaction_autocomplete_builder([])
        rest.build_message_action_row()
        rest.build_modal_action_row()

    # ---- Channels ----
    async with step("channels: every kind"):
        cat = await rest.create_guild_category(
            guild,
            "Cat",
            position=5,
            permission_overwrites=[
                hikari.PermissionOverwrite(
                    id=guild,
                    type=hikari.PermissionOverwriteType.ROLE,
                    deny=hikari.Permissions.ADD_REACTIONS,
                )
            ],
        )
        text_ = await rest.create_guild_text_channel(
            guild,
            "text",
            topic="T",
            nsfw=True,
            rate_limit_per_user=5,
            category=cat,
            default_auto_archive_duration=1440,
            reason="why",
        )
        same(
            (text_.topic, text_.is_nsfw, text_.rate_limit_per_user, text_.parent_id),
            ("T", True, dt.timedelta(seconds=5), cat.id),
        )
        news = await rest.create_guild_news_channel(guild, "news", topic="N")
        vc = await rest.create_guild_voice_channel(
            guild,
            "vc",
            user_limit=3,
            bitrate=64000,
            video_quality_mode=hikari.VideoQualityMode.FULL,
            region="us-east",
        )
        same(
            (vc.user_limit, vc.bitrate, vc.video_quality_mode, vc.region),
            (3, 64000, hikari.VideoQualityMode.FULL, "us-east"),
        )
        stage = await rest.create_guild_stage_channel(
            guild, "stage", user_limit=50, bitrate=64000
        )
        forum = await rest.create_guild_forum_channel(
            guild,
            "forum",
            topic="rules",
            default_forum_layout=hikari.ForumLayoutType.LIST_VIEW,
            default_sort_order=hikari.ForumSortOrderType.CREATION_DATE,
            available_tags=[
                hikari.ForumTag(name="bug", moderated=True, emoji="🐛"),
                hikari.ForumTag(name="idea"),
            ],
            default_reaction_emoji="👍",
            default_thread_rate_limit_per_user=3,
        )
        same(
            (
                [t.name for t in forum.available_tags],
                forum.default_reaction_emoji_name,
                forum.default_layout,
            ),
            (["bug", "idea"], "👍", hikari.ForumLayoutType.LIST_VIEW),
        )
        media = await rest.create_guild_media_channel(
            guild, "media", available_tags=[hikari.ForumTag(name="pic")]
        )
        await came(hikari.GuildChannelCreateEvent, lambda x: x.channel_id == media.id)
        ed = await rest.edit_channel(
            text_,
            name="text2",
            topic="T2",
            nsfw=False,
            rate_limit_per_user=0,
            position=1,
            parent_category=cat,
            reason="r",
        )
        same((ed.name, ed.topic, ed.is_nsfw), ("text2", "T2", False))
        await came(hikari.GuildChannelUpdateEvent, lambda x: x.channel_id == text_.id)
        same((await rest.fetch_channel(text_)).name, "text2")
        await rest.edit_permission_overwrite(
            text_,
            bob,
            target_type=hikari.PermissionOverwriteType.MEMBER,
            deny=hikari.Permissions.VIEW_CHANNEL,
        )
        same(
            (await rest.fetch_channel(text_)).permission_overwrites[bob].deny,
            hikari.Permissions.VIEW_CHANNEL,
        )
        await rest.delete_permission_overwrite(text_, bob)
        hook = await rest.follow_channel(news, general)
        same(hook.channel_id, news.id)
        n = await rest.create_message(news, "big news")
        assert (
            hikari.MessageFlag.CROSSPOSTED
            in (await rest.crosspost_message(news, n)).flags
        )
        await came(
            hikari.GuildMessageCreateEvent,
            lambda x: x.channel_id == general.id and x.message.content == "big news",
        )
        await came(hikari.WebhookUpdateEvent)
    chans = {c.name: c for c in await rest.fetch_guild_channels(guild)}
    async with step("threads and posts"):
        m = await rest.create_message(general, "talk here")
        t = await rest.create_message_thread(
            general,
            m,
            "talk",
            auto_archive_duration=dt.timedelta(hours=1),
            rate_limit_per_user=2,
        )
        same(
            (t.id, t.name, t.auto_archive_duration),
            (m.id, "talk", dt.timedelta(hours=1)),
        )
        await came(hikari.GuildThreadCreateEvent, lambda x: x.thread_id == t.id)
        pt = await rest.create_thread(
            general, hikari.ChannelType.GUILD_PRIVATE_THREAD, "secret", invitable=False
        )
        await rest.add_thread_member(t, bob)
        await came(hikari.ThreadMembersUpdateEvent)
        same((await rest.fetch_thread_member(t, bob)).user_id, bob)
        assert bob in [x.user_id async for x in rest.fetch_thread_members(t)]
        lo, hi = sorted([bob, me.id])
        same([x.user_id async for x in rest.fetch_thread_members(t, after=lo)], [hi])
        await rest.remove_thread_member(t, bob)
        await rest.leave_thread(t)
        await rest.join_thread(t)
        assert {t.id, pt.id} <= {x.id for x in await rest.fetch_active_threads(guild)}
        ed = await rest.edit_channel(t, name="talk 2", archived=True, locked=True)
        same((ed.name, ed.is_archived, ed.is_locked), ("talk 2", True, True))
        await came(hikari.GuildThreadUpdateEvent, lambda x: x.thread_id == t.id)
        await rest.edit_channel(pt, archived=True)
        same([x.id async for x in rest.fetch_public_archived_threads(general)], [t.id])
        same(
            [x.id async for x in rest.fetch_private_archived_threads(general)], [pt.id]
        )
        same(
            [x.id async for x in rest.fetch_joined_private_archived_threads(general)],
            [pt.id],
        )
        await rest.delete_channel(pt)
        await came(hikari.GuildThreadDeleteEvent, lambda x: x.thread_id == pt.id)
        fo = chans["forum"]
        p = await rest.create_forum_post(
            fo,
            "Broken",
            "why",
            tags=[fo.available_tags[0].id],
            attachment=PNG,
            auto_archive_duration=1440,
        )
        same((p.parent_id, list(p.applied_tag_ids)), (fo.id, [fo.available_tags[0].id]))
        ed = await rest.edit_channel(
            p, applied_tags=[fo.available_tags[1].id], flags=hikari.ChannelFlag.PINNED
        )
        same(
            (list(ed.applied_tag_ids), ed.flags),
            ([fo.available_tags[1].id], hikari.ChannelFlag.PINNED),
        )
        await rest.create_forum_post(chans["media"], "Pic", "look", attachment=PNG)
        await rest.edit_channel(
            fo, available_tags=[*fo.available_tags, hikari.ForumTag(name="more")]
        )
        # Someone puts the bot into a hidden thread.
        hidden = await person(
            alice,
            "POST",
            f"/channels/{general.id}/threads",
            {"name": "hidden", "type": 12},
        )
        await person(alice, "PUT", f"/channels/{hidden['id']}/thread-members/{me.id}")
        await came(hikari.GuildThreadAccessEvent)

    # ---- Members and roles ----
    async with step("roles"):
        r1 = await rest.create_role(
            guild,
            name="R1",
            color=0xFF0000,
            hoist=True,
            mentionable=True,
            permissions=hikari.Permissions.KICK_MEMBERS,
        )
        same(
            (int(r1.color), r1.is_hoisted, r1.is_mentionable, r1.permissions),
            (0xFF0000, True, True, hikari.Permissions.KICK_MEMBERS),
        )
        await came(hikari.RoleCreateEvent, lambda x: x.role_id == r1.id)
        same((await rest.edit_role(guild, r1, name="R2", hoist=False)).name, "R2")
        await came(hikari.RoleUpdateEvent, lambda x: x.role_id == r1.id)
        same((await rest.fetch_role(guild, r1)).name, "R2")
        await rest.reposition_roles(guild, {1: r1.id})
        await rest.add_role_to_member(guild, bob, r1, reason="gift")
        await came(
            hikari.MemberUpdateEvent,
            lambda x: x.user_id == bob and r1.id in x.member.role_ids,
        )
        counts = await rest.fetch_role_member_counts(guild)
        same({int(k): v for k, v in counts.items()}[int(r1.id)], 1)
        await rest.remove_role_from_member(guild, bob, r1)
        await rest.delete_role(guild, r1)
        await came(hikari.RoleDeleteEvent, lambda x: x.role_id == r1.id)
        assert r1.id not in [r.id for r in await rest.fetch_roles(guild)]
    async with step("members: join, change, time out, kick, ban"):
        new = await control("join", guild_id=guild, username="dora")
        dora = hikari.Snowflake(new["user"]["id"])
        await came(hikari.MemberCreateEvent, lambda x: x.user_id == dora)
        md = await rest.edit_member(
            guild, dora, nickname="D", communication_disabled_until=now(hours=1)
        )
        assert md.nickname == "D" and md.communication_disabled_until()
        await rest.edit_member(
            guild, dora, communication_disabled_until=None, nickname=None
        )
        same((await rest.fetch_member(guild, dora)).nickname, None)
        assert dora in [x.id async for x in rest.fetch_members(guild)]
        same([x.id for x in await rest.search_members(guild, "dor")], [dora])
        await rest.kick_user(guild, dora, reason="out")
        await came(hikari.MemberDeleteEvent, lambda x: x.user_id == dora)
        for u in ("eve", "finn", "gus"):
            ids[u] = hikari.Snowflake(
                (await control("join", guild_id=guild, username=u))["user"]["id"]
            )
        await rest.kick_member(guild, ids["gus"])
        await rest.ban_user(guild, ids["eve"], delete_message_seconds=60, reason="bad")
        await came(hikari.BanCreateEvent, lambda x: x.user_id == ids["eve"])
        same((await rest.fetch_ban(guild, ids["eve"])).reason, "bad")
        same([b.user.id async for b in rest.fetch_bans(guild)], [ids["eve"]])
        await rest.unban_user(guild, ids["eve"])
        await came(hikari.BanDeleteEvent)
        await refused(10026, rest.fetch_ban(guild, ids["eve"]))
        await rest.ban_member(guild, ids["eve"])
        await rest.unban_member(guild, ids["eve"])
        res = await rest.bulk_ban_users(guild, [ids["finn"], ids["eve"]], reason="all")
        same(len(res.banned_users), 2)
        await refused(50013, rest.kick_user(guild, you))
        assert await rest.estimate_guild_prune_count(guild, days=7) >= 0
        assert await rest.begin_guild_prune(guild, days=30) is not None
    async with step("members: chunk and presence"):
        await bot.request_guild_members(guild, include_presences=True)
        await came(hikari.MemberChunkEvent)
        await control(
            "presence",
            user_id=bob,
            status="dnd",
            activities=[{"name": "Chess", "type": 0}],
        )
        p = await came(
            hikari.PresenceUpdateEvent,
            lambda x: x.user_id == bob
            and x.presence.visible_status == hikari.Status.DO_NOT_DISTURB,
        )
        same(p.presence.activities[0].name, "Chess")
        await bot.update_presence(
            status=hikari.Status.IDLE,
            activity=hikari.Activity(name="tests", type=hikari.ActivityType.WATCHING),
        )
        for _ in range(9):
            await bot.request_guild_members(guild, query="b", limit=1)

    # ---- The server ----
    async with step("server: read and change"):
        g = await rest.fetch_guild(guild)
        same((g.id, g.approximate_member_count is not None), (guild, True))
        ed = await rest.edit_guild(
            guild,
            name="New name",
            description="about",
            verification_level=hikari.GuildVerificationLevel.HIGH,
            default_message_notifications=hikari.GuildMessageNotificationsLevel.ONLY_MENTIONS,
            explicit_content_filter_level=hikari.GuildExplicitContentFilterLevel.ALL_MEMBERS,
            afk_channel=voice,
            afk_timeout=300,
            icon=PNG,
            system_channel=general,
            system_channel_flags=hikari.GuildSystemChannelFlag.SUPPRESS_PREMIUM_SUBSCRIPTION,
            preferred_locale="de",
            premium_progress_bar_enabled=True,
            reason="r",
        )
        same(
            (
                ed.name,
                ed.verification_level,
                ed.afk_timeout,
                ed.afk_channel_id,
                str(ed.preferred_locale),
            ),
            (
                "New name",
                hikari.GuildVerificationLevel.HIGH,
                dt.timedelta(minutes=5),
                voice.id,
                "de",
            ),
        )
        await came(hikari.GuildUpdateEvent)
        assert await ed.make_icon_url().read()
        await rest.edit_guild(guild, name="Test Server")
        same((await rest.fetch_guild_preview(guild)).id, guild)
        assert (
            await rest.fetch_guild_voice_regions(guild)
            and await rest.fetch_voice_regions()
        )
        async for page in rest.fetch_audit_log(guild):
            assert page.entries
            break
        await came(hikari.AuditLogEntryCreateEvent)
        lg = [
            x
            async for x in rest.fetch_audit_log(
                guild, user=me.id, event_type=hikari.AuditLogEventType.CHANNEL_CREATE
            )
        ]
        assert any(
            en.reason == "why" for pg in lg for en in pg.entries.values()
        ), "no reason in the audit log"
        await rest.set_guild_incident_actions(
            guild, invites_disabled_until=now(hours=1), dms_disabled_until=None
        )
        await rest.set_guild_incident_actions(guild, invites_disabled_until=None)
    async with step("server: widget, welcome screen, onboarding, vanity"):
        w = await rest.edit_widget(guild, channel=general, enabled=True)
        same(
            w.is_enabled, True
        )  # hikari sends "channel" and not "channel_id", so Discord does not hear the channel.
        same((await rest.fetch_widget(guild)).is_enabled, True)
        await rest.edit_guild(
            guild,
            features=["COMMUNITY"],
            rules_channel=general,
            public_updates_channel=general,
            verification_level=1,
            explicit_content_filter_level=2,
        )
        ws = await rest.edit_welcome_screen(
            guild,
            description="hey",
            enabled=True,
            channels=[
                hikari.WelcomeChannel(
                    channel_id=general.id, description="talk", emoji_name="👋"
                )
            ],
        )
        same((ws.description, ws.channels[0].description), ("hey", "talk"))
        same((await rest.fetch_welcome_screen(guild)).description, "hey")
        prompt = sp.GuildOnboardingPromptBuilder(
            title="Pick",
            single_select=False,
            required=False,
            in_onboarding=True,
            options=[
                sp.GuildOnboardingPromptOptionBuilder(
                    title="A",
                    channel_ids=[general.id],
                    role_ids=[],
                    description="d",
                    emoji="👍",
                )
            ],
        )
        ob = await rest.edit_guild_onboarding(
            guild,
            default_channel_ids=[general.id],
            enabled=True,
            mode=hikari.guilds.GuildOnboardingMode.ONBOARDING_DEFAULT,
            prompts=[prompt],
        )
        same(ob.prompts[0].options[0].title, "A")
        same((await rest.fetch_guild_onboarding(guild)).prompts[0].title, "Pick")
        await control("boost", guild_id=guild, user_id=bob, count=14)
        await control("vanity", guild_id=guild, code="every")
        same((await rest.fetch_vanity_url(guild)).code, "every")
    await control("boost", guild_id=guild, user_id=bob, count=14)
    async with step("server: role and channel pictures that need boosts"):
        ri = await rest.create_role(guild, name="Icon", icon=PNG)
        assert ri.icon_hash and await ri.make_icon_url().read()
        same((await rest.edit_role(guild, ri, unicode_emoji="🔥")).unicode_emoji, "🔥")
        g2 = await rest.edit_guild(guild, splash=PNG, banner=PNG, discovery_splash=PNG)
        assert await g2.make_splash_url().read() and await g2.make_banner_url().read()
    async with step("invites"):
        inv = await rest.create_invite(
            general, max_age=60, max_uses=2, temporary=True, unique=True, reason="i"
        )
        same((inv.max_uses, inv.is_temporary, inv.inviter.id), (2, True, me.id))
        await came(hikari.InviteCreateEvent)
        same((await rest.fetch_invite(inv, with_counts=True)).guild_id, guild)
        assert inv.code in [
            x.code for x in await rest.fetch_channel_invites(general)
        ] and inv.code in [x.code for x in await rest.fetch_guild_invites(guild)]
        await control("join", invite=inv.code, username="hana")
        same(
            next(
                x.uses
                for x in await rest.fetch_guild_invites(guild)
                if x.code == inv.code
            ),
            1,
        )
        await rest.delete_invite(inv)
        await came(hikari.InviteDeleteEvent)
    async with step("emoji and stickers"):
        em = await rest.create_emoji(guild, "party", PNG, roles=[boss.id], reason="e")
        same((em.name, list(em.role_ids), em.user.id), ("party", [boss.id], me.id))
        await came(hikari.EmojisUpdateEvent)
        same((await rest.edit_emoji(guild, em, name="party2", roles=[])).name, "party2")
        same((await rest.fetch_emoji(guild, em)).name, "party2")
        assert await em.read()
        same(len(await rest.fetch_guild_emojis(guild)), 1)
        m = await rest.create_message(general, f"{em.mention}")
        await rest.add_reaction(general, m, em)
        await rest.delete_emoji(guild, em)
        st = await rest.create_sticker(guild, "wave", "👋", PNG, description="a wave")
        await came(hikari.StickersUpdateEvent)
        same((await rest.edit_sticker(guild, st, name="wave2")).name, "wave2")
        same(
            (
                (await rest.fetch_guild_sticker(guild, st)).name,
                (await rest.fetch_sticker(st)).name,
                len(await rest.fetch_guild_stickers(guild)),
            ),
            ("wave2", "wave2", 1),
        )
        m = await rest.create_message(general, sticker=st)
        same(m.stickers[0].id, st.id)
        packs = await rest.fetch_available_sticker_packs()
        assert packs
        await rest.fetch_sticker_pack(packs[0].id)
        await rest.delete_sticker(guild, st)
        ae = await rest.create_application_emoji(app.id, "mine", PNG)
        same((await rest.edit_application_emoji(app.id, ae, "mine2")).name, "mine2")
        same(
            (
                (await rest.fetch_application_emoji(app.id, ae)).name,
                len(await rest.fetch_application_emojis(app.id)),
            ),
            ("mine2", 1),
        )
        await rest.delete_application_emoji(app.id, ae)
    async with step("webhooks"):
        h = await rest.create_webhook(general, "hook", avatar=PNG, reason="w")
        same((await rest.fetch_webhook(h)).name, "hook")
        same((await rest.fetch_webhook(h, token=h.token)).name, "hook")
        same(
            (await rest.edit_webhook(h, name="hook2", channel=chans["text2"])).name,
            "hook2",
        )  # hikari sends "channel" and not "channel_id", so the hook stays.
        await rest.edit_webhook(h, token=h.token, name="hook3")
        assert h.id in [
            x.id for x in await rest.fetch_guild_webhooks(guild)
        ] and h.id in [x.id for x in await rest.fetch_channel_webhooks(general)]
        s = await rest.execute_webhook(
            h,
            h.token,
            "by hook",
            username="Robo",
            avatar_url="https://x.y/a.png",
            embed=hikari.Embed(title="x"),
            attachment=PNG,
        )
        same((s.author.username, s.webhook_id), ("Robo", h.id))
        same(
            (await rest.edit_webhook_message(h, h.token, s, "by hook 2")).content,
            "by hook 2",
        )
        same((await rest.fetch_webhook_message(h, h.token, s)).content, "by hook 2")
        await rest.delete_webhook_message(h, h.token, s)
        await rest.execute_webhook_voice_message(h, h.token, OGG, "AAAA", 1.0)
        await rest.delete_webhook(h)
        await refused(10015, rest.fetch_webhook(h))
    async with step("auto moderation"):
        A = hikari.AutoModEventType
        made = []
        for name, trig, acts, kind in (
            (
                "words",
                sp.AutoModKeywordTriggerBuilder(
                    keyword_filter=["badword"],
                    regex_patterns=["b+d"],
                    allow_list=["good"],
                ),
                [
                    sp.AutoModBlockMessageActionBuilder(custom_message="No"),
                    sp.AutoModSendAlertMessageActionBuilder(channel_id=general.id),
                    sp.AutoModTimeoutActionBuilder(duration_seconds=60),
                ],
                A.MESSAGE_SEND,
            ),
            (
                "spam",
                sp.AutoModSpamTriggerBuilder(),
                [sp.AutoModBlockMessageActionBuilder()],
                A.MESSAGE_SEND,
            ),
            (
                "preset",
                sp.AutoModKeywordPresetTriggerBuilder(presets=[1, 2, 3], allow_list=[]),
                [sp.AutoModBlockMessageActionBuilder()],
                A.MESSAGE_SEND,
            ),
            (
                "mentions",
                sp.AutoModMentionSpamTriggerBuilder(
                    mention_total_limit=3, mention_raid_protection_enabled=True
                ),
                [sp.AutoModBlockMessageActionBuilder()],
                A.MESSAGE_SEND,
            ),
        ):  # hikari cannot read an answer with the action "block member interaction".
            made.append(
                await rest.create_auto_mod_rule(
                    guild,
                    name=name,
                    event_type=kind,
                    trigger=trig,
                    actions=acts,
                    enabled=True,
                    exempt_roles=[boss.id],
                    exempt_channels=[],
                    reason="a",
                )
            )
        await came(hikari.events.AutoModRuleCreateEvent)
        same(made[0].trigger.keyword_filter, ["badword"])
        try:
            await person(
                bob, "POST", f"/channels/{general.id}/messages", {"content": "badword"}
            )
        except AssertionError as x:
            assert "200000" in str(x), x
        await came(hikari.events.AutoModActionExecutionEvent)
        same(
            (
                await rest.edit_auto_mod_rule(
                    guild, made[0], name="words2", enabled=False
                )
            ).name,
            "words2",
        )
        await came(hikari.events.AutoModRuleUpdateEvent)
        same((await rest.fetch_auto_mod_rule(guild, made[0])).name, "words2")
        same(len(await rest.fetch_auto_mod_rules(guild)), 4)
        for x in made:
            await rest.delete_auto_mod_rule(guild, x)
        await came(hikari.events.AutoModRuleDeleteEvent)
        await rest.edit_member(guild, bob, communication_disabled_until=None)
    async with step("scheduled events"):
        rule = None
        ev = await rest.create_external_event(
            guild,
            "Party",
            "Park",
            now(hours=1),
            now(hours=2),
            description="d",
            image=PNG,
            reason="e",
        )
        same((ev.location, ev.status), ("Park", hikari.ScheduledEventStatus.SCHEDULED))
        await came(hikari.ScheduledEventCreateEvent)
        await rest.create_voice_event(guild, voice, "Talk", now(hours=1))
        await rest.create_stage_event(guild, chans["stage"], "Show", now(hours=1))
        same(len(await rest.fetch_scheduled_events(guild)), 3)
        same((await rest.fetch_scheduled_event(guild, ev)).name, "Party")
        await control("event/interest", user_id=bob, event_id=ev.id)
        await came(hikari.ScheduledEventUserAddEvent)
        same(
            [u.user.id async for u in rest.fetch_scheduled_event_users(guild, ev)],
            [bob],
        )
        await control("event/interest", user_id=bob, event_id=ev.id, on=False)
        await came(hikari.ScheduledEventUserRemoveEvent)
        same(
            (
                await rest.edit_scheduled_event(
                    guild, ev, name="Party 2", status=hikari.ScheduledEventStatus.ACTIVE
                )
            ).status,
            hikari.ScheduledEventStatus.ACTIVE,
        )
        await came(hikari.ScheduledEventUpdateEvent)
        await rest.delete_scheduled_event(guild, ev)
        await came(hikari.ScheduledEventDeleteEvent)
    async with step("templates"):
        # hikari cannot read a voice channel or an empty archive time here, and Discord sends both. So: a server with text channels only.
        tg = int((await control("guild", name="Plain", owner_id=str(alice)))["id"])
        await control("join", guild_id=tg, user_id=me.id)
        big = await person(
            alice, "POST", f"/guilds/{tg}/roles", {"name": "Big", "permissions": "8"}
        )
        await control("role", guild_id=tg, user_id=me.id, role_id=big["id"])
        for c in await rest.fetch_guild_channels(tg):
            if c.type == hikari.ChannelType.GUILD_TEXT:
                await person(
                    alice,
                    "PATCH",
                    f"/channels/{c.id}",
                    {"default_auto_archive_duration": 1440},
                )
            else:
                await rest.delete_channel(c)
        t = await rest.create_template(tg, "Tmpl", description="d")
        same(
            (
                (await rest.fetch_template(t)).name,
                len(await rest.fetch_guild_templates(tg)),
            ),
            ("Tmpl", 1),
        )
        e = await rest.edit_template(tg, t, name="T2", description="new")
        same((e.name, e.description), ("T2", "new"))
        await rest.sync_guild_template(tg, t)
        await rest.delete_template(tg, t)
    async with step("integrations"):
        assert await rest.fetch_integrations(guild) is not None

    # ---- Voice and stage ----
    async with step("voice: people, the bot, and the channel text"):
        await control("voice", user_id=bob, guild_id=guild, channel_id=voice.id)
        await came(
            hikari.VoiceStateUpdateEvent,
            lambda x: x.state.user_id == bob and x.state.channel_id == voice.id,
        )
        await came(hikari.VoiceChannelStartTimeUpdateEvent)
        same((await rest.fetch_voice_state(guild, bob)).channel_id, voice.id)
        mv = await rest.edit_member(
            guild, bob, mute=True, deaf=True, voice_channel=chans["vc"]
        )
        assert mv
        same((await rest.fetch_voice_state(guild, bob)).channel_id, chans["vc"].id)
        await rest.set_voice_channel_status(chans["vc"], "playing")
        await came(hikari.VoiceChannelStatusUpdateEvent)
        await bot.update_voice_state(guild, voice, self_deaf=True)
        await came(hikari.VoiceServerUpdateEvent)
        same((await rest.fetch_my_voice_state(guild)).channel_id, voice.id)
        await rest.edit_member(guild, bob, voice_channel=None)
        from hikari.api.shard import ChannelInfoField

        await bot.request_channel_info(guild, fields=list(ChannelInfoField))
        await came(hikari.ChannelInfoEvent)
    async with step("stage"):
        sc = chans["stage"]
        si = await rest.create_stage_instance(
            sc, topic="Topic", privacy_level=2, send_start_notification=False
        )
        same(si.topic, "Topic")
        await came(hikari.events.StageInstanceCreateEvent)
        same((await rest.edit_stage_instance(sc, topic="T2")).topic, "T2")
        await came(hikari.events.StageInstanceUpdateEvent)
        same((await rest.fetch_stage_instance(sc)).topic, "T2")
        await bot.update_voice_state(guild, sc)
        await came(
            hikari.VoiceStateUpdateEvent,
            lambda x: x.state.user_id == me.id and x.state.channel_id == sc.id,
        )
        await rest.edit_my_voice_state(guild, sc, suppress=False)
        await control("voice", user_id=alice, guild_id=guild, channel_id=sc.id)
        await rest.edit_voice_state(guild, sc, alice, suppress=False)
        await rest.delete_stage_instance(sc)
        await came(hikari.events.StageInstanceDeleteEvent)
        await bot.update_voice_state(guild, None)

    # ---- Shop, linked roles, login ----
    async with step("shop"):
        sku = await control("sku", app_id=app.id, name="VIP", type=5, guild=False)
        assert sku["id"] in [str(x.id) for x in await rest.fetch_skus(app.id)]
        en = await rest.create_test_entitlement(
            app.id,
            sku=int(sku["id"]),
            owner_id=bob,
            owner_type=hikari.EntitlementOwnerType.USER,
        )
        await came(hikari.EntitlementCreateEvent)
        same([x.id for x in await rest.fetch_entitlements(app.id, user=bob)], [en.id])
        same((await rest.fetch_entitlement(app.id, en)).id, en.id)
        await rest.delete_test_entitlement(app.id, en)
        await came(hikari.EntitlementDeleteEvent)
        one = await control("sku", app_id=app.id, name="Potion", type=3, guild=False)
        en = await rest.create_test_entitlement(
            app.id,
            sku=int(one["id"]),
            owner_id=bob,
            owner_type=hikari.EntitlementOwnerType.USER,
        )
        await rest.consume_entitlement(app.id, en)
        await came(hikari.EntitlementUpdateEvent)
        m = await rest.create_message(
            general,
            "buy",
            component=sp.MessageActionRowBuilder().add_component(
                sp.PremiumButtonBuilder(sku_id=int(sku["id"]))
            ),
        )
        same(int(m.components[0].components[0].style), 6)
    async with step("linked roles"):
        rec = [
            hikari.ApplicationRoleConnectionMetadataRecord(
                type=hikari.ApplicationRoleConnectionMetadataRecordType.INTEGER_GREATER_THAN_OR_EQUAL,
                key="level",
                name="Level",
                description="L",
            )
        ]
        same(
            (await rest.set_application_role_connection_metadata_records(app.id, rec))[
                0
            ].key,
            "level",
        )
        same(
            len(await rest.fetch_application_role_connection_metadata_records(app.id)),
            1,
        )
    async with step("login with Discord"):
        secret = await control(
            "app/settings",
            app_id=app.id,
            redirect_uris=["http://localhost/cb"],
            secret=True,
        )
        back = await control(
            "oauth2/authorize",
            user_id=you,
            client_id=str(app.id),
            redirect_uri="http://localhost/cb",
            response_type="code",
            scope="identify guilds guilds.join guilds.members.read gdm.join connections role_connections.write applications.commands.permissions.update",
            authorize=True,
        )
        answers["login"] = (secret, back)
        import urllib.parse as up

        code = up.parse_qs(
            up.urlparse(back.get("location") or back.get("url") or "").query
        )["code"][0]
        sec = secret.get("client_secret") or secret.get("secret")
        tok = await rest.authorize_access_token(
            app.id, sec, code, "http://localhost/cb"
        )
        tok = await rest.refresh_access_token(app.id, sec, tok.refresh_token)
        third = await control("guild", name="Third", owner_id=str(alice))
        await control("join", guild_id=third["id"], user_id=me.id)
        big = await person(
            alice,
            "POST",
            f"/guilds/{third['id']}/roles",
            {"name": "Big", "permissions": "8"},
        )
        await control("role", guild_id=third["id"], user_id=me.id, role_id=big["id"])
        same(
            (
                await rest.add_user_to_guild(
                    tok.access_token, int(third["id"]), you, nickname="back"
                )
            ).nickname,
            "back",
        )
        cc = await rest.authorize_client_credentials_token(app.id, sec, ["identify"])
        assert cc.access_token
        user_rest = hikari.RESTApp(url=URL + "/api/v10")
        await user_rest.start()
        async with user_rest.acquire(tok.access_token, "Bearer") as u:
            same((await u.fetch_my_user()).id, you)
            await u.fetch_my_connections()
            same((await u.fetch_authorization()).user.id, you)
            assert guild in [x.id async for x in u.fetch_my_guilds()]
            await u.set_my_user_application_role_connection(
                app.id,
                platform_name="Game",
                platform_username="b",
                metadata={"level": "5"},
            )
            same(
                (
                    await u.fetch_my_user_application_role_connection(app.id)
                ).platform_name,
                "Game",
            )
            await u.set_application_command_permissions(
                app.id,
                guild,
                cmd["full"],
                [
                    hikari.CommandPermission(
                        id=bob, type=hikari.CommandPermissionType.USER, has_access=True
                    )
                ],
            )
        await came(hikari.events.ApplicationCommandPermissionsUpdateEvent)
        same(
            len(
                (
                    await rest.fetch_application_command_permissions(
                        app.id, guild, cmd["full"]
                    )
                ).permissions
            ),
            1,
        )
        await rest.revoke_access_token(app.id, sec, tok.access_token)
        await user_rest.close()
    async with step("activity"):

        async def play(i):
            answers["instance"] = await rest._request(
                hikari.internal.routes.POST_INTERACTION_RESPONSE.compile(
                    interaction=i.id, token=i.token
                ),
                json={"type": 12},
                query={"with_response": "true"},
                auth=None,
            )

        answers["later"] = play
        await run("later")
        await asyncio.sleep(0.1)
        inst = answers["instance"]["interaction"]["activity_instance_id"]
        same((await rest.fetch_activity_instance(app.id, inst)).instance_id, inst)
    async with step("order of channels"):
        order = rest.reposition_channels(guild)
        order.add_reposition_channel(0, chans["news"])
        await order
        await came(
            hikari.GuildChannelUpdateEvent, lambda x: x.channel_id == chans["news"].id
        )
    async with step("another app comes and goes"):
        o = await control("app", name="other bot")
        await came(hikari.IntegrationCreateEvent)
        await control("kick", guild_id=guild, user_id=o["id"])
        await came(hikari.IntegrationDeleteEvent)
    async with step("the bot loses a channel and gets it back: its threads come too"):
        nt = await rest.create_guild_text_channel(guild, "hide")
        await rest.create_thread(nt, hikari.ChannelType.GUILD_PUBLIC_THREAD, "inside")
        await control("role", guild_id=guild, user_id=me.id, role_id=boss.id, on=False)
        await person(
            you,
            "PUT",
            f"/channels/{nt.id}/permissions/{guild}",
            {"type": 0, "deny": "1024"},
        )
        same(
            (
                await came(
                    hikari.GuildChannelUpdateEvent, lambda x: x.channel_id == nt.id
                )
            ).channel.name,
            "___hidden___",
        )
        await person(you, "DELETE", f"/channels/{nt.id}/permissions/{guild}")
        await came(hikari.ThreadListSyncEvent)
        await control("role", guild_id=guild, user_id=me.id, role_id=boss.id)
    async with step("rate limits", 20):
        await control("rate-limits", on=True)
        for _ in range(6):
            await rest.create_message(general, "fast")
        for _ in range(3):
            await bot.request_guild_members(guild, query="", limit=0)
        await came(hikari.RequestGuildMembersRateLimitedEvent)
        await control("rate-limits", on=False)
    async with step("permission errors"):
        await control("role", guild_id=guild, user_id=me.id, role_id=boss.id, on=False)
        own = next(x for x in await rest.fetch_roles(guild) if x.bot_id == me.id)
        await person(
            you, "PATCH", f"/guilds/{guild}/roles/{own.id}", {"permissions": "1024"}
        )
        await refused(50013, rest.create_role(guild, name="no"))
        await refused(50013, rest.ban_user(guild, alice))
        await refused(50013, rest.edit_guild(guild, name="no"))
        await control("role", guild_id=guild, user_id=me.id, role_id=boss.id)
    async with step("two servers: join, leave"):
        g2 = await control("guild", name="Second", owner_id=str(alice))
        await control("join", guild_id=g2["id"], user_id=me.id)
        await came(hikari.GuildJoinEvent, lambda x: str(x.guild_id) == g2["id"])
        await rest.leave_guild(int(g2["id"]))
        await came(hikari.GuildLeaveEvent, lambda x: str(x.guild_id) == g2["id"])
    async with step("gateway: drop and resume"):
        await control("disconnect", app_id=app.id)
        await came(hikari.ShardDisconnectedEvent)
        await came(hikari.ShardResumedEvent, wait=8)
    async with step("channel delete"):
        await rest.delete_channel(chans["text2"], reason="end")
        await came(
            hikari.GuildChannelDeleteEvent, lambda x: x.channel_id == chans["text2"].id
        )


async def main(everything=everything):
    global http
    http = aiohttp.ClientSession()
    await bot.start(check_for_updates=False)
    await came(hikari.GuildAvailableEvent, wait=10)
    try:
        await asyncio.wait_for(everything(), 85)
    except BaseException:
        failed["the whole run"] = traceback.format_exc()[-900:]
    await http.close()
    await bot.close()
    print(
        "REPORT "
        + json.dumps(
            {
                "failed": failed,
                "calls": len(CALLS),
                "never used": sorted(set(CALLS) - used),
                "options never used": {
                    n: left
                    for n in CALLS
                    if n in used
                    and (left := [o for o in SHAPES[n] if o not in options[n]])
                },
                "events never came": sorted(
                    c.__name__ for c in WAITED if c.__name__ not in events
                ),
            }
        ),
        flush=True,
    )


if __name__ == "__main__":
    asyncio.run(main())
