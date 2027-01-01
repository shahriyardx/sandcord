"""hikari's web mode: Discord calls the bot at a web address (RESTBot). Also the events that Discord sends to a web address."""

import socket

import hikari
import hikari.applications as ap
import hikari_every as kit
from aiohttp import web
from hikari_every import (
    PNG,
    TOKEN,
    URL,
    aiohttp,
    asyncio,
    bot,
    control,
    person,
    refused,
    same,
    sp,
    step,
)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def everything():  # noqa: C901
    async with kit.http.get(f"{URL}/sandcord/state") as r:
        state = await r.json()
    ids = {u["username"]: hikari.Snowflake(u["id"]) for u in state["users"]}
    bob, alice, you, guild = (
        ids["bob"],
        ids["alice"],
        ids["you"],
        int(state["guilds"][0]["id"]),
    )
    app = await bot.rest.fetch_application()
    general = next(
        c for c in await bot.rest.fetch_guild_channels(guild) if c.name == "general"
    )
    web_bot, port, got = (
        hikari.RESTBot(
            TOKEN,
            "Bot",
            app.public_key,
            rest_url=URL + "/api/v10",
            banner=None,
            logs="ERROR",
        ),
        free_port(),
        {},
    )
    CI, AI, MI, CO = (
        hikari.CommandInteraction,
        hikari.AutocompleteInteraction,
        hikari.ModalInteraction,
        hikari.ComponentInteraction,
    )

    async def command(i: CI):
        got[i.command_name] = i
        if i.command_name == "now":
            row = (
                sp.MessageActionRowBuilder()
                .add_interactive_button(1, "press", label="P")
                .add_interactive_button(1, "change", label="C")
                .add_interactive_button(1, "quiet", label="Q")
            )
            return (
                i.build_response()
                .set_content("from the web")
                .add_embed(hikari.Embed(title="E").set_image(PNG))
                .add_attachment(hikari.Bytes(b"x", "x.txt"))
                .add_component(row)
                .set_flags(hikari.MessageFlag.SUPPRESS_NOTIFICATIONS)
            )
        if i.command_name == "later":

            async def after():
                await asyncio.sleep(0.05)
                await i.edit_initial_response("late")
                f = await i.execute("more", flags=hikari.MessageFlag.EPHEMERAL)
                await i.delete_message(f)
                got["after"] = True

            asyncio.get_running_loop().create_task(after())
            return i.build_deferred_response().set_flags(hikari.MessageFlag.EPHEMERAL)
        if i.command_name == "form":
            # Not "return i.build_modal_response(…)": hikari packs the parts of that form wrongly.
            await web_bot.rest.create_modal_response(
                i,
                i.token,
                title="Form",
                custom_id="form",
                component=sp.ModalActionRowBuilder().add_text_input("name", "Name"),
            )
            return (
                i.build_deferred_response()
            )  # This interaction has its answer, so nobody reads this one.
        raise RuntimeError("no answer")

    async def commands(i: CI):
        if i.command_name != "stream":
            yield await command(i)
            return
        yield i.build_response().set_content(
            "first"
        )  # Answers first, and works on after that.
        await asyncio.sleep(0.05)
        await i.edit_initial_response("second")
        got["stream"] = True

    async def auto(i: AI):
        return i.build_response([sp.AutocompleteChoiceBuilder(name="N", value="V")])

    async def modal(i: MI):
        return i.build_response().set_content(
            "hi " + i.components[0].components[0].value
        )

    async def button(i: CO):
        if i.custom_id == "change":
            return (
                i.build_response(hikari.ResponseType.MESSAGE_UPDATE)
                .set_content("changed")
                .clear_components()
            )
        if i.custom_id == "quiet":
            return i.build_deferred_response(
                hikari.ResponseType.DEFERRED_MESSAGE_UPDATE
            )
        return i.build_response(hikari.ResponseType.MESSAGE_CREATE).set_content(
            "pressed"
        )

    for kind, f in ((CI, commands), (AI, auto), (MI, modal), (CO, button)):
        web_bot.set_listener(kind, f)

    async def say(kind, **k):
        return await control(
            "interaction", type=kind, user_id=bob, channel_id=general.id, **k
        )

    async def said(text):
        for _ in range(150):
            for m in await person(
                bob, "GET", f"/channels/{general.id}/messages?limit=20"
            ):
                if m["content"] == text:
                    return m
            await asyncio.sleep(0.02)
        raise AssertionError(f"nobody said {text}")

    async with step("web mode: the address must answer, and it must check who asks"):
        await refused(
            50035,
            bot.rest.edit_application(
                interactions_endpoint_url=f"http://127.0.0.1:{port}"
            ),
        )  # Nobody is there yet.
        await web_bot.start(port=port, host="127.0.0.1", check_for_updates=False)
        same(
            (
                await bot.rest.edit_application(
                    interactions_endpoint_url=f"http://127.0.0.1:{port}"
                )
            ).id,
            app.id,
        )
        async with kit.http.post(
            f"http://127.0.0.1:{port}",
            json={"type": 1},
            headers={"x-signature-ed25519": "00" * 64, "x-signature-timestamp": "1"},
        ) as r:
            same(r.status, 400 if r.status == 400 else 401)
        # A web bot that believes everybody is refused.
        trusting = web.Application()
        trusting.router.add_post(
            "/", lambda _: asyncio.sleep(0, web.json_response({"type": 1}))
        )
        run = web.AppRunner(trusting)
        await run.setup()
        p2 = free_port()
        await web.TCPSite(run, "127.0.0.1", p2).start()
        await refused(
            50035,
            bot.rest.edit_application(
                interactions_endpoint_url=f"http://127.0.0.1:{p2}/"
            ),
        )
        await run.cleanup()
    async with step("web mode: commands"):
        made = await web_bot.rest.set_application_commands(
            app.id,
            [
                web_bot.rest.slash_command_builder(n, "x")
                for n in ("now", "later", "form", "stream", "fault")
            ]
            + [
                web_bot.rest.slash_command_builder("auto", "x").add_option(
                    hikari.CommandOption(
                        type=3, name="o", description="x", autocomplete=True
                    )
                )
            ],
        )
        cmd = {c.name: c.id for c in made}
        await say(2, app_id=app.id, command_id=cmd["now"])
        m = await said("from the web")
        same(
            (
                len(m["embeds"]),
                sorted(a["filename"] for a in m["attachments"])[-1],
                m["flags"] & 4096,
                m["interaction_metadata"]["user"]["id"],
            ),
            (1, "x.txt", 4096, str(bob)),
        )
        same((got["now"].user.id, got["now"].guild_id), (bob, guild))
        await say(2, app_id=app.id, command_id=cmd["later"])
        for _ in range(100):
            if got.get("after"):
                break
            await asyncio.sleep(0.02)
        assert got.get("after"), "the late answer failed"
        await say(2, app_id=app.id, command_id=cmd["stream"])
        await said("second")
        assert got.get("stream")
        r = await say(
            4,
            app_id=app.id,
            command_id=cmd["auto"],
            options=[{"name": "o", "value": "V", "focused": True}],
        )
        same(r["choices"][0]["name"], "N")
        r = await say(2, app_id=app.id, command_id=cmd["form"])
        await say(5, parent_id=r["id"], values={"name": "Ann"})
        await said("hi Ann")
        r = await say(2, app_id=app.id, command_id=cmd["fault"])
        same(r["result"], "failed")
    async with step("web mode: buttons"):
        m = await said("from the web")
        await say(3, message_id=m["id"], custom_id="press")
        await said("pressed")
        same(
            (await say(3, message_id=m["id"], custom_id="quiet"))["result"] != "failed",
            True,
        )
        await say(3, message_id=m["id"], custom_id="change")
        same((await said("changed"))["id"], m["id"])
    async with step("web mode: stop"):
        await web_bot.close()
        same((await say(2, app_id=app.id, command_id=cmd["now"]))["result"], "failed")
        await person(
            app.id, "PATCH", "/applications/@me", {"interactions_endpoint_url": None}
        )
    async with step("events at a web address"):
        heard = []

        async def hear(q):
            heard.append(await q.json())
            return web.Response(status=204)

        site = web.Application()
        site.router.add_post("/", hear)
        run = web.AppRunner(site)
        await run.setup()
        port = free_port()
        await web.TCPSite(run, "127.0.0.1", port).start()
        a = await bot.rest.edit_application(
            event_webhooks_url=f"http://127.0.0.1:{port}/",
            event_webhooks_status=ap.ApplicationEventWebhookStatus.ENABLED,
            event_webhooks_types=["ENTITLEMENT_CREATE", "APPLICATION_AUTHORIZED"],
        )
        sku = await control("sku", app_id=app.id, name="VIP", type=5, guild=False)
        await control("buy", user_id=bob, sku_id=sku["id"])
        for _ in range(100):
            if any(
                h.get("event", {}).get("type") == "ENTITLEMENT_CREATE" for h in heard
            ):
                break
            await asyncio.sleep(0.02)
        same([h["type"] for h in heard][:2], [0, 1])
        await run.cleanup()


if __name__ == "__main__":
    asyncio.run(kit.main(everything))
