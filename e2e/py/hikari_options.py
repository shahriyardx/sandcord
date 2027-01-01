"""The second half of hikari_every.py: every option of every call, with a look at what it changed. A reason must come out in the audit log."""

import datetime as dt

import hikari
import hikari.applications as ap
import hikari.scheduled_events as se
import hikari_every as kit
from hikari_every import (
    OGG,
    PNG,
    asyncio,
    bot,
    came,
    control,
    now,
    person,
    refused,
    same,
    sp,
    step,
)

T = hikari.AuditLogEventType


async def options():  # noqa: C901
    rest = bot.rest
    async with kit.http.get(f"{kit.URL}/sandcord/state") as r:
        state = await r.json()
    ids = {u["username"]: hikari.Snowflake(u["id"]) for u in state["users"]}
    you, alice, bob, charlie, guild = (
        ids["you"],
        ids["alice"],
        ids["bob"],
        ids["charlie"],
        hikari.Snowflake(state["guilds"][0]["id"]),
    )
    me = await rest.fetch_my_user()
    boss = await person(
        you, "POST", f"/guilds/{guild}/roles", {"name": "Boss", "permissions": "8"}
    )
    await person(
        you, "PATCH", f"/guilds/{guild}/roles", [{"id": boss["id"], "position": 5}]
    )
    await control("role", guild_id=guild, user_id=me.id, role_id=boss["id"])
    await control("boost", guild_id=guild, user_id=bob, count=14)
    channels = {c.name: c for c in await rest.fetch_guild_channels(guild)}
    general, voice = channels["general"], channels["General"]
    n = 0

    async def because(call, action=None, **k):
        """Calls with a reason, and finds this reason in the audit log."""
        nonlocal n
        n += 1
        why = f"reason ünï {n}"
        result = await call(reason=why, **k)
        # Not with hikari: it leaves out some entries, for example those of a stage.
        for e in (await person(you, "GET", f"/guilds/{guild}/audit-logs?limit=30"))[
            "audit_log_entries"
        ]:
            if e.get("reason") == why:
                assert action is None or e["action_type"] == int(
                    action
                ), f"{e['action_type']} and not {action}"
                return result
        raise AssertionError(f"the reason of {call} is not in the audit log")

    from functools import partial as p

    see = hikari.Permissions.VIEW_CHANNEL
    rules = [
        hikari.PermissionOverwrite(
            id=bob,
            type=hikari.PermissionOverwriteType.MEMBER,
            allow=hikari.Permissions.ADD_REACTIONS,
            deny=hikari.Permissions.SEND_MESSAGES,
        )
    ]

    def ruled(c):
        same(
            (c.permission_overwrites[bob].allow, c.permission_overwrites[bob].deny),
            (hikari.Permissions.ADD_REACTIONS, hikari.Permissions.SEND_MESSAGES),
            "overwrites",
        )

    async with step("options: channels"):
        cat = await because(
            p(rest.create_guild_category, guild, "Cat"), T.CHANNEL_CREATE
        )
        day = dt.timedelta(days=1)
        t = await rest.create_guild_text_channel(
            guild, "t", position=3, permission_overwrites=rules
        )
        ruled(t)
        nw = await because(
            p(
                rest.create_guild_news_channel,
                guild,
                "nw",
                position=1,
                nsfw=True,
                rate_limit_per_user=5,
                permission_overwrites=rules,
                category=cat,
                default_auto_archive_duration=day,
            )
        )
        ruled(nw)
        same(
            (nw.is_nsfw, nw.parent_id, nw.default_auto_archive_duration),
            (True, cat.id, day),
        )
        st = await because(
            p(
                rest.create_guild_stage_channel,
                guild,
                "st",
                position=1,
                permission_overwrites=rules,
                region="japan",
                category=cat,
            )
        )
        ruled(st)
        same((st.region, st.parent_id), ("japan", cat.id))
        vc = await because(
            p(
                rest.create_guild_voice_channel,
                guild,
                "vc",
                position=1,
                permission_overwrites=rules,
                category=cat,
            )
        )
        ruled(vc)
        fo = await because(
            p(
                rest.create_guild_forum_channel,
                guild,
                "fo",
                position=1,
                category=cat,
                permission_overwrites=rules,
                nsfw=True,
                rate_limit_per_user=5,
                default_auto_archive_duration=day,
            )
        )
        ruled(fo)
        same(
            (
                fo.is_nsfw,
                fo.parent_id,
                fo.rate_limit_per_user,
                fo.default_auto_archive_duration,
            ),
            (True, cat.id, dt.timedelta(seconds=5), day),
        )
        md = await because(
            p(
                rest.create_guild_media_channel,
                guild,
                "md",
                position=1,
                category=cat,
                permission_overwrites=rules,
                topic="T",
                nsfw=True,
                rate_limit_per_user=5,
                default_auto_archive_duration=day,
                default_thread_rate_limit_per_user=7,
                default_forum_layout=0,
                default_sort_order=1,
                default_reaction_emoji="🔥",
            )
        )
        ruled(md)
        same(
            (
                md.topic,
                md.is_nsfw,
                md.default_thread_rate_limit_per_user,
                int(md.default_sort_order),
                md.default_reaction_emoji_name,
            ),
            ("T", True, dt.timedelta(seconds=7), 1, "🔥"),
        )
        e = await because(
            p(
                rest.edit_channel,
                vc,
                bitrate=96000,
                video_quality_mode=2,
                user_limit=9,
                region="us-west",
                permission_overwrites=[],
            ),
            T.CHANNEL_UPDATE,
        )
        same(
            (
                e.bitrate,
                int(e.video_quality_mode),
                e.user_limit,
                e.region,
                dict(e.permission_overwrites),
            ),
            (96000, 2, 9, "us-west", {}),
        )
        e = await rest.edit_channel(
            fo,
            default_auto_archive_duration=dt.timedelta(hours=1),
            default_thread_rate_limit_per_user=3,
            default_forum_layout=2,
            default_sort_order=0,
            default_reaction_emoji="👍",
            flags=hikari.ChannelFlag.REQUIRE_TAG,
        )
        same(
            (
                e.default_auto_archive_duration,
                e.default_thread_rate_limit_per_user,
                int(e.default_layout),
                int(e.default_sort_order),
                e.default_reaction_emoji_name,
                e.flags,
            ),
            (
                dt.timedelta(hours=1),
                dt.timedelta(seconds=3),
                2,
                0,
                "👍",
                hikari.ChannelFlag.REQUIRE_TAG,
            ),
        )
        await refused(40067, rest.create_forum_post(fo, "no tag", "x"))
        await rest.edit_channel(fo, flags=hikari.ChannelFlag.NONE)
        await because(
            p(rest.edit_permission_overwrite, t, alice, target_type=1, allow=see),
            T.CHANNEL_OVERWRITE_CREATE,
        )
        same((await rest.fetch_channel(t)).permission_overwrites[alice].allow, see)
        await because(
            p(rest.delete_permission_overwrite, t, alice), T.CHANNEL_OVERWRITE_DELETE
        )
        pt = await because(
            p(
                rest.create_thread,
                general,
                hikari.ChannelType.GUILD_PRIVATE_THREAD,
                "pt",
                auto_archive_duration=day,
                rate_limit_per_user=4,
            ),
            T.THREAD_CREATE,
        )
        same(
            (pt.auto_archive_duration, pt.rate_limit_per_user),
            (day, dt.timedelta(seconds=4)),
        )
        e = await rest.edit_channel(
            pt, invitable=False, auto_archive_duration=dt.timedelta(hours=1)
        )
        same((e.is_invitable, e.auto_archive_duration), (False, dt.timedelta(hours=1)))
        m = await rest.create_message(general, "start")
        await because(
            p(rest.create_message_thread, general, m, "from message"), T.THREAD_CREATE
        )
        await because(p(rest.follow_channel, nw, general), T.WEBHOOK_CREATE)
        await rest.reposition_channels(
            guild, positions={0: t, 1: general}, reason="order"
        )
        await rest.set_voice_channel_status(vc, "x", reason="why")
        await came(hikari.VoiceChannelStatusUpdateEvent)
    async with step("options: archived threads in pages"):
        own = await rest.create_guild_text_channel(guild, "pages")
        pub = [await rest.create_thread(own, 11, f"p{i}") for i in range(2)]
        priv = [await rest.create_thread(own, 12, f"q{i}") for i in range(2)]
        for x in (*pub, *priv):
            await rest.edit_channel(x, archived=True)
            await asyncio.sleep(0.01)
        last = (await rest.fetch_channel(pub[1])).archive_timestamp
        same(
            [x.id async for x in rest.fetch_public_archived_threads(own, before=last)],
            [pub[0].id],
        )
        last = (await rest.fetch_channel(priv[1])).archive_timestamp
        same(
            [x.id async for x in rest.fetch_private_archived_threads(own, before=last)],
            [priv[0].id],
        )
        same(
            [
                x.id
                async for x in rest.fetch_joined_private_archived_threads(
                    own, before=priv[1]
                )
            ],
            [priv[0].id],
        )
    async with step("options: messages"):
        many = [hikari.Embed(title="a"), hikari.Embed(title="b")]
        gone = await rest.create_message(general, "gone")
        await rest.delete_message(general, gone)
        m = await rest.create_message(
            general,
            "x",
            attachments=[hikari.Bytes(b"1", "1.txt"), hikari.Bytes(b"2", "2.txt")],
            embeds=many,
            reply=gone,
            reply_must_exist=False,
        )
        same(
            ([a.filename for a in m.attachments], [e.title for e in m.embeds]),
            (["1.txt", "2.txt"], ["a", "b"]),
        )
        await refused(
            50035, rest.create_message(general, "x", reply=gone, reply_must_exist=True)
        )
        row = lambda cid: sp.MessageActionRowBuilder().add_interactive_button(
            1, cid, label="x"
        )
        e = await rest.edit_message(
            general,
            m,
            "@everyone",
            embeds=many[:1],
            attachment=PNG,
            component=row("a"),
            mentions_everyone=False,
            user_mentions=[bob],
            role_mentions=[int(boss["id"])],
            mentions_reply=False,
        )
        same(
            (
                len(e.embeds),
                [a.filename for a in e.attachments],
                e.components[0].components[0].custom_id,
                e.mentions_everyone,
            ),
            (1, ["w.png"], "a", False),
        )
        same(
            len(
                (
                    await rest.edit_message(general, m, components=[row("b"), row("c")])
                ).components
            ),
            2,
        )
        v = await rest.create_voice_message(
            general,
            OGG,
            "AAAA",
            1.0,
            reply=m,
            reply_must_exist=True,
            mentions_reply=True,
            flags=hikari.MessageFlag.SUPPRESS_NOTIFICATIONS,
        )
        same(
            (
                v.referenced_message.id,
                hikari.MessageFlag.SUPPRESS_NOTIFICATIONS in v.flags,
            ),
            (m.id, True),
        )
        some = [await rest.create_message(general, str(i)) for i in range(3)]
        await because(
            p(rest.delete_messages, general, some[0], some[1], some[2]),
            T.MESSAGE_BULK_DELETE,
        )
        stick = await rest.create_sticker(guild, "wave", "👋", PNG)
        s2 = await rest.create_sticker(guild, "wave2", "👋", PNG)
        same(
            len((await rest.create_message(general, stickers=[stick, s2])).stickers), 2
        )
        em = await rest.create_emoji(guild, "own", PNG)
        for call in (rest.delete_my_reaction, rest.delete_all_reactions_for_emoji):
            await rest.add_reaction(general, m, "own", em.id)
            same(
                [
                    u.id
                    async for u in rest.fetch_reactions_for_emoji(
                        general, m, "own", em.id
                    )
                ],
                [me.id],
            )
            await call(general, m, "own", em.id)
        await control(
            "reaction",
            user_id=bob,
            channel_id=general.id,
            message_id=m.id,
            emoji=f"own:{em.id}",
        )
        await rest.delete_reaction(general, m, bob, "own", em.id)
        same(list((await rest.fetch_message(general, m)).reactions), [])
        pins = [await rest.create_message(general, f"pin {i}") for i in range(2)]
        for x in pins:
            await rest.pin_message(general, x)
            await asyncio.sleep(0.01)
        got = [x async for x in rest.fetch_pins(general)]
        same([x.message.id for x in got], [pins[1].id, pins[0].id])
        await refused(
            50035, anext(rest.fetch_pins(general, before=got[0].pinned_at))
        )  # hikari sends seconds, and Discord wants an ISO 8601 time.
        poll = await rest.create_message(
            general,
            poll=sp.PollBuilder(
                question_text="?",
                duration=1,
                allow_multiselect=False,
                answers=[
                    sp.PollAnswerBuilder(text="A"),
                    sp.PollAnswerBuilder(text="B"),
                ],
            ),
        )
        for u in (alice, bob, charlie):
            await control(
                "poll/vote",
                user_id=u,
                channel_id=general.id,
                message_id=poll.id,
                answer_ids=[1],
            )
        order = sorted([alice, bob, charlie])
        same(
            [
                u.id
                for u in await rest.fetch_poll_voters(
                    general, poll, 1, after=order[0], limit=1
                )
            ],
            [order[1]],
        )
    async with step("options: forum post"):
        fo = {c.name: c for c in await rest.fetch_guild_channels(guild)}["fo"]
        post = await rest.create_forum_post(
            fo,
            "full",
            "hi <@%d>" % bob,
            attachments=[PNG],
            component=sp.MessageActionRowBuilder().add_interactive_button(
                1, "a", label="x"
            ),
            embed=hikari.Embed(title="a"),
            sticker=stick,
            tts=False,
            mentions_everyone=False,
            mentions_reply=False,
            user_mentions=[bob],
            role_mentions=False,
            flags=hikari.MessageFlag.SUPPRESS_NOTIFICATIONS,
            rate_limit_per_user=3,
        )
        first = await rest.fetch_message(post, post.id)
        same(
            (
                len(first.attachments),
                len(first.components),
                first.embeds[0].title,
                len(first.stickers),
                post.rate_limit_per_user,
                list(first.user_mentions_ids),
            ),
            (1, 1, "a", 1, dt.timedelta(seconds=3), [bob]),
        )
        await because(
            p(
                rest.create_forum_post,
                fo,
                "two",
                "x",
                components=[
                    sp.MessageActionRowBuilder().add_interactive_button(
                        1, "a", label="x"
                    )
                ],
                embeds=many,
                stickers=[stick],
            ),
            T.THREAD_CREATE,
        )
        post = await rest.create_forum_post(
            fo,
            "poll",
            poll=sp.PollBuilder(
                question_text="?",
                duration=1,
                allow_multiselect=False,
                answers=[
                    sp.PollAnswerBuilder(text="A"),
                    sp.PollAnswerBuilder(text="B"),
                ],
            ),
        )
        same((await rest.fetch_message(post, post.id)).poll.question.text, "?")
    async with step("options: search"):

        async def hits(**k):
            r = await rest.search_messages(guild, **k)
            return {
                (x[0] if isinstance(x, (list, tuple)) else x).id for x in r.messages
            }

        sc = await rest.create_guild_text_channel(guild, "search")
        hid = await rest.create_guild_text_channel(guild, "adult", nsfw=True)
        a = await rest.create_message(
            sc,
            "alpha https://example.com/x",
            attachment=hikari.Bytes(b"x", "notes.txt"),
        )
        b = await rest.create_message(
            sc,
            f"beta <@{bob}> <@&{boss['id']}> @everyone",
            reply=a,
            user_mentions=True,
            role_mentions=True,
            mentions_everyone=True,
        )
        c = hikari.Snowflake(
            (
                await person(
                    bob,
                    "POST",
                    f"/channels/{sc.id}/messages",
                    {"content": "gamma alpha"},
                )
            )["id"]
        )
        d = await rest.create_message(hid, "alpha adult")
        await rest.pin_message(sc, b)
        H, A = hikari.MessageSearchHasType, hikari.MessageSearchAuthorType
        only = dict(channels=[sc])
        same(await hits(content="alpha", **only), {a.id, c})
        same(
            await hits(
                content="alpha",
                slop=2,
                limit=1,
                sort_by=hikari.MessageSearchSortMode.TIMESTAMP,
                sort_order=hikari.MessageSearchSortOrder.ASCENDING,
                **only,
            ),
            {a.id},
        )
        same(await hits(content="alpha", offset=1, limit=1, **only), {a.id})
        assert a.id not in await hits(min_id=a.id, **only) and b.id in await hits(
            min_id=a.id, **only
        )
        assert b.id not in await hits(max_id=b.id, **only)
        same(await hits(author_types=[A.USER], **only), {c})
        assert c not in await hits(author_types=[A.NOT_USER], **only)
        same(await hits(mentioned_users=[bob], **only), {b.id})
        same(await hits(mentioned_roles=[int(boss["id"])], **only), {b.id})
        same(await hits(mentions_everyone=True, **only), {b.id})
        same(await hits(replied_to_users=[me.id], **only), {b.id})
        same(await hits(replied_to_messages=[a.id], **only), {b.id})
        same(await hits(pinned=True, **only), {b.id})
        same(await hits(has=[H.FILE], **only), {a.id})
        assert a.id not in await hits(has=[H.NOT_FILE], **only)
        same(await hits(link_hostnames=["example.com"], **only), {a.id})
        same(await hits(attachment_filenames=["notes.txt"], **only), {a.id})
        same(await hits(attachment_extensions=["txt"], **only), {a.id})
        same(
            await hits(
                embed_types=[hikari.MessageSearchEmbedType.VIDEO],
                embed_providers=["YouTube"],
                **only,
            ),
            set(),
        )
        assert d.id not in await hits(
            content="alpha", include_nsfw=False
        ) and d.id in await hits(content="alpha", include_nsfw=True)
        assert d.id not in await hits(
            content="alpha", wait_for_index=True
        ), "adult channels must stay out if the bot does not ask for them"
    async with step("options: roles and members"):
        r1 = await because(
            p(rest.create_role, guild, name="R", colour=0x00FF00, unicode_emoji="🔥"),
            T.ROLE_CREATE,
        )
        same((int(r1.color), r1.unicode_emoji), (0x00FF00, "🔥"))
        r2 = await because(
            p(
                rest.edit_role,
                guild,
                r1,
                permissions=see,
                color=0x0000FF,
                icon=PNG,
                mentionable=True,
            ),
            T.ROLE_UPDATE,
        )
        assert r2.icon_hash and r2.is_mentionable
        same((r2.permissions, int(r2.color)), (see, 0x0000FF))
        same(int((await rest.edit_role(guild, r1, colour=0xFF)).color), 0xFF)
        await rest.reposition_roles(guild, {1: r1.id}, reason="order")
        await because(
            p(rest.edit_member, guild, alice, roles=[r1.id]), T.MEMBER_ROLE_UPDATE
        )
        same(list((await rest.fetch_member(guild, alice)).role_ids)[0], r1.id)
        await because(
            p(rest.remove_role_from_member, guild, alice, r1), T.MEMBER_ROLE_UPDATE
        )
        all_ = sorted([you, alice, bob, charlie, me.id])
        same(
            [x.id async for x in rest.fetch_members(guild, start_at=all_[2])], all_[3:]
        )
        extra = [
            hikari.Snowflake(
                (await control("join", guild_id=guild, username=f"x{i}"))["user"]["id"]
            )
            for i in range(5)
        ]
        same(
            await rest.estimate_guild_prune_count(guild, days=1, include_roles=[r1.id])
            >= 0,
            True,
        )
        await rest.begin_guild_prune(
            guild,
            days=30,
            compute_prune_count=False,
            include_roles=[r1.id],
            reason="clean",
        )
        await because(p(rest.kick_member, guild, extra[0]), T.MEMBER_KICK)
        await control(
            "message", user_id=extra[1], channel_id=general.id, content="bad words"
        )
        await because(
            p(rest.ban_member, guild, extra[1], delete_message_seconds=3600),
            T.MEMBER_BAN_ADD,
        )
        assert "bad words" not in [
            x.content async for x in rest.fetch_messages(general).limit(20)
        ]
        await rest.bulk_ban_users(guild, extra[2:4], delete_message_seconds=60)
        await rest.ban_user(guild, extra[4])
        out = sorted(extra[1:])
        same(
            [x.user.id async for x in rest.fetch_bans(guild, newest_first=True)],
            out[::-1],
        )
        same(
            [x.user.id async for x in rest.fetch_bans(guild, start_at=out[1])], out[2:]
        )
        await because(p(rest.unban_member, guild, extra[1]), T.MEMBER_BAN_REMOVE)
        await because(p(rest.delete_role, guild, r1), T.ROLE_DELETE)
    async with step("options: invites"):
        await control("voice", user_id=bob, guild_id=guild, channel_id=voice.id)
        i = await rest.create_invite(
            voice, target_type=hikari.TargetType.STREAM, target_user=bob
        )
        same((i.target_type, i.target_user.id), (hikari.TargetType.STREAM, bob))
        i = await rest.create_invite(
            voice,
            target_type=hikari.TargetType.EMBEDDED_APPLICATION,
            target_application=me.id,
        )
        same(i.target_application.id, me.id)
        gift = await rest.create_role(guild, name="gift")
        i = await rest.create_invite(general, role_ids=[gift.id], unique=True)
        new = await control("join", invite=i.code, username="gifted")
        assert str(gift.id) in new["roles"]
        ev = await rest.create_external_event(
            guild, "E", "x", now(hours=1), now(hours=2)
        )
        await rest.fetch_invite(i.code, scheduled_event=ev)
        await because(p(rest.delete_invite, i), T.INVITE_DELETE)
    async with step("options: emoji, stickers, webhooks"):
        await because(p(rest.edit_emoji, guild, em, name="own2"), T.EMOJI_UPDATE)
        await because(p(rest.delete_emoji, guild, em), T.EMOJI_DELETE)
        await because(p(rest.create_sticker, guild, "s3", "👋", PNG), T.STICKER_CREATE)
        e = await because(
            p(rest.edit_sticker, guild, stick, description="new", tag="🔥"),
            T.STICKER_UPDATE,
        )
        same((e.description, e.tag), ("new", "🔥"))
        await because(p(rest.delete_sticker, guild, stick), T.STICKER_DELETE)
        fo = {c.name: c for c in await rest.fetch_guild_channels(guild)}["fo"]
        h = await rest.create_webhook(fo, "h")
        h2 = await because(p(rest.edit_webhook, h, avatar=PNG), T.WEBHOOK_UPDATE)
        assert h2.avatar_hash
        th = await rest.create_forum_post(fo, "hook", "x")
        w = await rest.execute_webhook(h, h.token, "in thread", thread=th)
        same(w.channel_id, th.id)
        same(
            (await rest.fetch_webhook_message(h, h.token, w, thread=th)).content,
            "in thread",
        )
        same(
            (
                await rest.edit_webhook_message(h, h.token, w, "changed", thread=th)
            ).content,
            "changed",
        )
        await rest.delete_webhook_message(h, h.token, w, thread=th)
        w = await rest.execute_webhook_voice_message(
            h,
            h.token,
            OGG,
            "AAAA",
            1.0,
            thread=th,
            username="V",
            avatar_url="https://x.y/a.png",
            flags=hikari.MessageFlag.SUPPRESS_NOTIFICATIONS,
        )
        same(
            (w.author.username, hikari.MessageFlag.SUPPRESS_NOTIFICATIONS in w.flags),
            ("V", True),
        )
        await rest.delete_webhook(h, token=h.token)
        await because(
            p(rest.delete_webhook, await rest.create_webhook(general, "h2")),
            T.WEBHOOK_DELETE,
        )
    async with step("options: events that repeat"):
        W, F = se.ScheduledEventRecurrenceWeekday, se.ScheduledEventRecurrenceFrequency
        at = now(days=3).replace(microsecond=0)
        weekly = se.ScheduledEventRecurrenceRule(
            start=at, frequency=F.WEEKLY, by_weekday=[W(at.weekday())]
        )
        ev = await rest.create_external_event(
            guild,
            "Weekly",
            "Park",
            at,
            at + dt.timedelta(hours=1),
            privacy_level=2,
            recurrence_rule=weekly,
        )
        same(
            (ev.recurrence_rule.frequency, list(ev.recurrence_rule.by_weekday)),
            (F.WEEKLY, [at.weekday()]),
        )
        stage = {c.name: c for c in await rest.fetch_guild_channels(guild)}["st"]
        for call, where in (
            (rest.create_voice_event, voice),
            (rest.create_stage_event, stage),
        ):
            x = await because(
                p(
                    call,
                    guild,
                    where,
                    "V",
                    at,
                    description="d",
                    end_time=at + dt.timedelta(hours=1),
                    image=PNG,
                    privacy_level=2,
                    recurrence_rule=se.ScheduledEventRecurrenceRule(
                        start=at, frequency=F.DAILY, by_weekday=[0, 1, 2, 3, 4]
                    ),
                ),
                T.GUILD_SCHEDULED_EVENT_CREATE,
            )
            assert x.image_hash and x.description == "d" and x.end_time
        x = await because(
            p(
                rest.edit_scheduled_event,
                guild,
                ev,
                channel=voice,
                entity_type=hikari.ScheduledEventType.VOICE,
                description="n",
                image=PNG,
                privacy_level=2,
                start_time=at + dt.timedelta(hours=2),
                end_time=None,
                recurrence_rule=None,
            ),
            T.GUILD_SCHEDULED_EVENT_UPDATE,
        )
        same(
            (x.channel_id, x.description, x.start_time, x.end_time, x.recurrence_rule),
            (voice.id, "n", at + dt.timedelta(hours=2), None, None),
        )
        same(
            (
                await rest.edit_scheduled_event(
                    guild,
                    ev,
                    channel=None,
                    entity_type=hikari.ScheduledEventType.EXTERNAL,
                    location="Zoo",
                    end_time=at + dt.timedelta(hours=3),
                )
            ).location,
            "Zoo",
        )
        for u in (alice, bob, charlie):
            await control("event/interest", user_id=u, event_id=ev.id)
        order = sorted([alice, bob, charlie])
        same(
            [
                u.user.id
                async for u in rest.fetch_scheduled_event_users(
                    guild, ev, newest_first=True
                )
            ],
            order[::-1],
        )
        same(
            [
                u.user.id
                async for u in rest.fetch_scheduled_event_users(
                    guild, ev, start_at=order[0]
                )
            ],
            order[1:],
        )
        show = await rest.create_stage_event(guild, stage, "Show", now(hours=1))
        si = await because(
            p(rest.create_stage_instance, stage, topic="T", scheduled_event_id=show),
            T.STAGE_INSTANCE_CREATE,
        )
        same(si.scheduled_event_id, show.id)
        await because(
            p(rest.edit_stage_instance, stage, topic="T2", privacy_level=2),
            T.STAGE_INSTANCE_UPDATE,
        )
        await bot.update_voice_state(guild, stage)
        await came(
            hikari.VoiceStateUpdateEvent,
            lambda e: e.state.user_id == me.id and e.state.channel_id == stage.id,
        )
        await rest.edit_my_voice_state(guild, stage, request_to_speak=True)
        assert (await rest.fetch_my_voice_state(guild)).requested_to_speak_at
        await bot.update_voice_state(guild, None)
        await because(p(rest.delete_stage_instance, stage), T.STAGE_INSTANCE_DELETE)
    async with step("options: AutoMod"):
        rule = await rest.create_auto_mod_rule(
            guild,
            name="r",
            event_type=1,
            trigger=sp.AutoModKeywordTriggerBuilder(keyword_filter=["a"]),
            actions=[sp.AutoModBlockMessageActionBuilder()],
        )
        x = await because(
            p(
                rest.edit_auto_mod_rule,
                guild,
                rule,
                event_type=1,
                trigger=sp.AutoModKeywordTriggerBuilder(keyword_filter=["b"]),
                actions=[
                    sp.AutoModTimeoutActionBuilder(duration_seconds=60),
                    sp.AutoModBlockMessageActionBuilder(),
                ],
                exempt_roles=[int(boss["id"])],
                exempt_channels=[general.id],
            ),
            T.AUTO_MODERATION_RULE_UPDATE,
        )
        same(
            (
                x.trigger.keyword_filter,
                len(x.actions),
                list(x.exempt_role_ids),
                list(x.exempt_channel_ids),
            ),
            (["b"], 2, [int(boss["id"])], [general.id]),
        )
        await because(
            p(rest.delete_auto_mod_rule, guild, rule), T.AUTO_MODERATION_RULE_DELETE
        )
    async with step("options: the server"):
        await rest.edit_guild(
            guild,
            features=["COMMUNITY"],
            rules_channel=general,
            public_updates_channel=general,
            verification_level=1,
            explicit_content_filter_level=2,
        )
        await because(
            p(rest.edit_guild, guild, safety_alerts_channel=general), T.GUILD_UPDATE
        )
        same(
            (await person(you, "GET", f"/guilds/{guild}"))["safety_alerts_channel_id"],
            str(general.id),
        )
        await refused(50013, rest.edit_guild(guild, owner=bob))
        await rest.edit_widget(guild, enabled=True, reason="w")
        await rest.edit_guild_onboarding(guild, enabled=False, reason="o")
        ch = [x async for x in rest.fetch_audit_log(guild, before=now(minutes=-5))]
        same(sum(len(x.entries) for x in ch), 0)
        assert [x async for x in rest.fetch_audit_log(guild, after=now(minutes=-5))]
        g2 = await control("guild", name="Second", owner_id=str(alice))
        await control("join", guild_id=g2["id"], user_id=me.id)
        both = sorted([guild, hikari.Snowflake(g2["id"])])
        same([g.id async for g in rest.fetch_my_guilds(newest_first=True)], both[::-1])
        same([g.id async for g in rest.fetch_my_guilds(start_at=both[0])], both[1:])
        await rest.leave_guild(both[1])
    async with step("options: the app and its commands"):
        IT = ap.ApplicationIntegrationType
        conf = ap.ApplicationIntegrationConfiguration(
            oauth2_install_parameters=ap.OAuth2InstallParameters(
                scopes=["bot"], permissions=see
            )
        )
        a = await rest.edit_application(
            custom_install_url="https://x.y/in",
            integration_types_config={IT.GUILD_INSTALL: conf},
            flags=hikari.ApplicationFlags.GUILD_MEMBERS_INTENT
            | hikari.ApplicationFlags.MESSAGE_CONTENT_INTENT_LIMITED
            | hikari.ApplicationFlags.GUILD_PRESENCES_INTENT,
            role_connections_verification_url="https://x.y/v",
        )
        same(
            (a.custom_install_url, a.role_connections_verification_url),
            ("https://x.y/in", "https://x.y/v"),
        )
        cm = await rest.create_context_menu_command(
            me.id,
            2,
            "Ctx",
            guild=guild,
            name_localizations={"de": "K"},
            default_member_permissions=see,
            nsfw=True,
        )
        same(
            (cm.name_localizations["de"], cm.is_nsfw, cm.default_member_permissions),
            ("K", True, see),
        )
        same((await rest.fetch_application_command(me.id, cm, guild=guild)).name, "Ctx")
        sl = await rest.create_slash_command(me.id, "one", "x")
        e = await rest.edit_application_command(
            me.id,
            sl,
            name="two",
            options=[hikari.CommandOption(type=3, name="o", description="x")],
            default_member_permissions=see,
            nsfw=True,
        )
        same((e.name, e.options[0].name, e.is_nsfw), ("two", "o", True))
        same(
            [
                c.name
                for c in await rest.set_application_commands(
                    me.id, [rest.slash_command_builder("only", "x")], guild=guild
                )
            ],
            ["only"],
        )
        got = {}

        @bot.listen(hikari.InteractionCreateEvent)
        async def on(ev):
            i = ev.interaction
            if getattr(i, "command_name", "") == "only":
                await kit.bot.rest.create_interaction_voice_message_response(
                    i, i.token, OGG, "AAAA", 1.0, flags=hikari.MessageFlag.EPHEMERAL
                )
                row = sp.MessageActionRowBuilder()
                row.add_channel_menu(
                    "where",
                    channel_types=[hikari.ChannelType.GUILD_TEXT],
                    placeholder="p",
                    min_values=1,
                    max_values=2,
                )
                got["m"] = await kit.bot.rest.create_message(
                    general, "menu", component=row
                )
            elif getattr(i, "custom_id", "") == "where":
                got["c"] = [c.name for c in i.resolved.channels.values()]
                await i.create_initial_response(6)

        only = (await rest.fetch_application_commands(me.id, guild=guild))[0]
        await control(
            "interaction",
            type=2,
            user_id=bob,
            channel_id=general.id,
            app_id=me.id,
            command_id=only.id,
        )
        for _ in range(100):
            if "m" in got:
                break
            await asyncio.sleep(0.02)
        await control(
            "interaction",
            type=3,
            user_id=bob,
            channel_id=general.id,
            message_id=got["m"].id,
            custom_id="where",
            values=[str(general.id)],
        )
        await asyncio.sleep(0.05)
        same(got.get("c"), ["general"])
    async with step("options: shop pages"):
        sku = await control("sku", app_id=me.id, name="VIP", type=5, guild=False)
        sg = await control("sku", app_id=me.id, name="Srv", type=5, guild=True)
        E = hikari.EntitlementOwnerType
        own = [
            await rest.create_test_entitlement(
                me.id, sku=int(sku["id"]), owner_id=u, owner_type=E.USER
            )
            for u in (alice, bob)
        ]
        gd = await rest.create_test_entitlement(
            me.id, sku=int(sg["id"]), owner_id=guild, owner_type=E.GUILD
        )
        ids_ = lambda l: [x.id for x in l]
        same(ids_(await rest.fetch_entitlements(me.id, guild=guild)), [gd.id])
        same(
            sorted(ids_(await rest.fetch_entitlements(me.id, skus=[int(sku["id"])]))),
            sorted(ids_(own)),
        )
        same(ids_(await rest.fetch_entitlements(me.id, before=own[1].id)), [own[0].id])
        assert own[0].id not in ids_(
            await rest.fetch_entitlements(me.id, after=own[0].id)
        )
        same(len(await rest.fetch_entitlements(me.id, limit=1)), 1)
        await rest.delete_test_entitlement(me.id, own[0])
        assert own[0].id not in ids_(
            await rest.fetch_entitlements(
                me.id, exclude_ended=True, exclude_deleted=True
            )
        )
    async with step("options: login"):
        import base64
        import hashlib
        import re

        check = "v" * 50
        ch = (
            base64.urlsafe_b64encode(hashlib.sha256(check.encode()).digest())
            .rstrip(b"=")
            .decode()
        )
        third = int((await control("guild", name="Third", owner_id=str(alice)))["id"])
        await control("join", guild_id=third, user_id=me.id)
        big = await person(
            alice, "POST", f"/guilds/{third}/roles", {"name": "Big", "permissions": "8"}
        )
        await control("role", guild_id=third, user_id=me.id, role_id=big["id"])
        low = await rest.create_role(third, name="low")
        await control(
            "app/settings", app_id=me.id, redirect_uris=["http://localhost/cb"]
        )
        back = await control(
            "oauth2/authorize",
            user_id=bob,
            client_id=str(me.id),
            redirect_uri="http://localhost/cb",
            response_type="code",
            scope="identify guilds.join",
            code_challenge=ch,
            code_challenge_method="S256",
            authorize=True,
        )
        code = re.search(r"code=([^&]+)", back["location"])[1]
        tok = await rest.authorize_access_token(
            me.id, "s", code, "http://localhost/cb", code_verifier=check
        )
        tok = await rest.refresh_access_token(
            me.id, "s", tok.refresh_token, scopes=["identify", "guilds.join"]
        )
        x = await rest.add_user_to_guild(
            tok.access_token, third, bob, roles=[low.id], mute=True, deaf=True
        )
        same((low.id in x.role_ids, x.is_mute, x.is_deaf), (True, True, True))
    async with step("group chats"):
        toks = {}
        for u in (alice, bob, charlie):
            back = await control(
                "oauth2/authorize",
                user_id=u,
                client_id=str(me.id),
                redirect_uri="http://localhost/cb",
                response_type="token",
                scope="identify gdm.join",
                authorize=True,
            )
            toks[u] = re.search(r"access_token=([^&]+)", back["location"])[1]
        gd = await rest.create_group_dm_channel(
            [toks[alice], toks[bob]], nicknames={alice: "Al"}
        )
        same(
            (gd.owner_id, set(gd.recipients), gd.nicknames[alice]),
            (me.id, {alice, bob}, "Al"),
        )
        await rest.add_recipient_to_group_dm(
            gd, charlie, access_token=toks[charlie], nickname="C"
        )
        same(len((await rest.fetch_channel(gd)).recipients), 3)
        await rest.remove_recipient_from_group_dm(gd, charlie)
        e = await rest.edit_channel(gd, name="Friends", icon=PNG)
        same((e.name, bool(e.icon_hash)), ("Friends", True))
        assert await e.make_icon_url().read()
        await control("message", user_id=bob, channel_id=gd.id, content="hi all")
        await came(hikari.DMMessageCreateEvent, lambda x: x.content == "hi all")
        await rest.create_message(gd, "hi")
    async with step("apps that a person installs"):
        U, G = (
            ap.ApplicationIntegrationType.USER_INSTALL,
            ap.ApplicationIntegrationType.GUILD_INSTALL,
        )
        none = ap.ApplicationIntegrationConfiguration(
            oauth2_install_parameters=ap.OAuth2InstallParameters(
                scopes=["applications.commands"], permissions=hikari.Permissions.NONE
            )
        )
        await rest.edit_application(integration_types_config={U: none, G: conf})
        C = hikari.ApplicationContextType
        c = (
            await rest.set_application_commands(
                me.id,
                [
                    rest.slash_command_builder("everywhere", "x")
                    .set_integration_types([U])
                    .set_context_types([C.GUILD, C.BOT_DM, C.PRIVATE_CHANNEL])
                ],
            )
        )[0]
        same(set(c.integration_types), {U})
        await control(
            "oauth2/authorize",
            user_id=bob,
            client_id=str(me.id),
            integration_type="1",
            scope="applications.commands",
            authorize=True,
        )
        far = await control("guild", name="Far", owner_id=str(alice))
        await control("join", guild_id=far["id"], user_id=bob)
        seen = []

        @bot.listen(hikari.InteractionCreateEvent)
        async def everywhere(ev):
            if getattr(ev.interaction, "command_name", "") == "everywhere":
                seen.append(ev.interaction)
                await ev.interaction.create_initial_response(4, "from far")

        r = await control(
            "interaction",
            type=2,
            user_id=bob,
            channel_id=far["system_channel_id"],
            app_id=me.id,
            command_id=c.id,
        )
        same(r["result"], "message")
        same(
            (
                dict(seen[0].authorizing_integration_owners),
                seen[0].context,
                str(seen[0].guild_id),
            ),
            ({U: bob}, C.GUILD, far["id"]),
        )


asyncio.run(kit.main(options))
