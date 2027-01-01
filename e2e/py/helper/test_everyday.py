"""The same tests for discord.py and hikari: the helper only sees Discord, so it does not matter which library the bot has."""

import time

import pytest
from sandcord.testing import NoAnswer


def test_welcome(sandbox):
    dave = sandbox.join("dave")
    message = dave.sees("Welcome dave!")
    assert (message.author, message.channel, message.private) == (
        sandbox.bot.name,
        "general",
        False,
    )
    sandbox.until(lambda: message.reactions == {"👋": 1})


def test_command_with_buttons_menu_and_form(sandbox):
    alice, bob = sandbox.person("alice"), sandbox.person("bob")
    assert alice.commands() == ["/fancy", "/panel", "Info"]
    assert alice.suggestions("/panel", "topic", "tea") == {"TEA": "tea"}
    panel = alice.run("/panel", topic="tea", who=bob)
    assert panel.text == "tea bob"
    assert (panel.buttons, panel.menus) == (["Open"], {"pick": ["A", "B"]})
    alice.sees("followed")

    form = panel.click("Open")
    assert form.title == "Form"
    assert form.fields[0] == "Name"
    answer = form.submit(
        name="Ann", **({"color": "Red"} if "Color" in form.fields else {})
    )  # The form of the hikari bot has no menu.
    assert answer.text.startswith("hi Ann")
    assert answer.private
    with pytest.raises(AssertionError):  # Nobody else sees it.
        bob.sees("hi Ann", timeout=0.3)
    assert panel.choose("pick", "B").text == "picked b"


def test_command_on_a_person(sandbox):
    assert sandbox.person("alice").run("Info", sandbox.person("bob")).text == "info bob"
    assert sandbox.person("alice").run("/fancy").text == "fancy text"


def test_the_next_test_starts_clean(sandbox):
    assert "dave" not in sandbox.server.members
    assert [
        m.text
        for m in sandbox.channel("general").messages()
        if m.author != sandbox.bot.name and m.text
    ] == []


def test_private_message_and_files(sandbox):
    bob = sandbox.person("bob")
    bob.send("!card")
    bob.sees("hello in private", channel=sandbox.bot)
    card = next(m for m in sandbox.channel("general").messages() if m.files)
    assert (card.files, card.embeds[0]["title"]) == (["card.png"], "Card")
    sandbox.until(lambda: "made-by-bot" in sandbox.server.channels)


def test_no_permission(sandbox):
    sandbox.person("bob").send("!kick alice")
    sandbox.person("bob").sees("error 50013")
    assert any("403" in e and "Missing Permissions" in e for e in sandbox.errors())
    assert "alice" in sandbox.server.members


def test_an_error_of_discord(sandbox):
    sandbox.fail(500, "POST", "/channels/*/messages")
    sandbox.join("anna").sees("Welcome anna!")  # The library tried again.
    with sandbox.fail(403, "POST", "/channels/*/messages", times=None):
        with pytest.raises(
            AssertionError, match="Missing Permissions"
        ):  # The text says what went wrong.
            sandbox.join("ben").sees("Welcome ben!", timeout=1)
    sandbox.join("carl").sees("Welcome carl!")


def test_slow_answer_and_outage(sandbox):
    sandbox.slow(0.5, "POST", "/channels/*/messages")
    start = time.monotonic()
    sandbox.join("dora").sees("Welcome dora!")
    assert time.monotonic() - start > 0.45
    with sandbox.outage():
        sandbox.join("ghost")
        sandbox.quiet(0.4)
    sandbox.quiet(0.4)
    sandbox.join("emil").sees("Welcome emil!")


def test_connection_drops(sandbox):
    sandbox.bot.disconnect()
    sandbox.until(lambda: sandbox.bot.online)
    sandbox.join("fred").sees("Welcome fred!")


def test_the_bot_stops(sandbox):
    sandbox.stop_bot()
    with pytest.raises(NoAnswer, match="offline"):
        sandbox.person("alice").run("/fancy")
    sandbox.restart_bot()
    assert sandbox.person("alice").run("/fancy").text == "fancy text"
