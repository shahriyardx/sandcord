"""All that people can do. Most of it needs no answer of a bot, so one library is enough."""

import pytest
from sandcord import SandcordError


def test_write(sandbox, tmp_path):
    alice, bob = sandbox.person("alice"), sandbox.person("Bob")
    note = tmp_path / "note.txt"
    note.write_text("hi")
    m = bob.send("hello @alice in #bot-commands", files=[note])
    assert (
        m.raw["content"]
        == f"hello <@{alice.id}> in <#{sandbox.channel('#bot-commands').id}>"
    )
    assert (m.author, m.files) == ("bob", ["note.txt"])
    answer = alice.send("yes?", reply_to=m)
    assert answer.raw["referenced_message"]["id"] == m.id
    answer.edit("yes!")
    assert [x.text for x in sandbox.channel("general").messages()][-1] == "yes!"
    answer.delete()
    assert "yes!" not in [x.text for x in sandbox.channel("general").messages()]
    assert bob.send("over here", "bot-commands").channel == "bot-commands"
    assert bob.send("psst", alice).channel == "@alice"
    bob.typing()


def test_react_vote_and_pin(sandbox):
    alice, bob = sandbox.person("alice"), sandbox.person("bob")
    m = alice.send("nice?")
    bob.react(m, "👍")
    alice.react(m, "👍")
    assert m.reactions == {"👍": 2}
    bob.unreact(m, "👍")
    assert m.reactions == {"👍": 1}
    alice.pin(m)
    assert m.pinned
    poll = alice.send(
        poll={
            "question": {"text": "Tea?"},
            "answers": [
                {"poll_media": {"text": "Yes"}},
                {"poll_media": {"text": "No"}},
            ],
        }
    )
    bob.vote(poll, "Yes")
    assert poll.votes == {"Yes": 1, "No": 0}
    bob.vote(poll)
    assert poll.votes == {"Yes": 0, "No": 0}


def test_threads(sandbox):
    alice, bob = sandbox.person("alice"), sandbox.person("bob")
    talk = alice.create_thread("talk", alice.send("start here"))
    assert bob.send("in the thread", talk).channel == "talk"
    assert [m.text for m in talk.messages()][-1] == "in the thread"
    assert talk.id == sandbox.channel("talk").id


def test_members(sandbox):
    owner, bob = sandbox.server.owner, sandbox.person("bob")
    owner.nick(bob, "Bobby")
    assert (bob.nickname, sandbox.person("Bobby").id) == ("Bobby", bob.id)
    owner.give_role(bob, "Moderator")
    assert bob.roles == ["Moderator"]
    owner.take_role(bob, "Moderator")
    assert bob.roles == []
    owner.timeout(bob, 10)
    assert bob.timed_out
    owner.timeout(bob, 0)
    assert not bob.timed_out
    owner.kick(bob, reason="spam")
    assert not bob.in_server
    bob.join()
    owner.ban(bob)
    assert sandbox.server.banned == ["bob"]
    owner.unban(bob)
    assert sandbox.server.banned == []
    bob.join()
    bob.leave()
    assert "bob" not in sandbox.server.members


def test_a_person_has_their_own_rights(sandbox):
    bob, alice = sandbox.person("bob"), sandbox.person("alice")
    with pytest.raises(SandcordError, match="50013"):
        bob.kick(alice)
    secret = sandbox.server.create_channel("secret", private=True)
    with pytest.raises(SandcordError, match="50001"):
        bob.send("let me in", secret)


def test_invites_and_a_second_server(sandbox):
    link = sandbox.server.owner.create_invite()
    dave = sandbox.join("dave", invite=link)
    assert dave.in_server
    club = sandbox.create_server("Club", owner=dave)
    assert (club.owner.name, club.members) == ("dave", ["dave"])
    bob = sandbox.join("bob", server=club)
    assert bob.send("hi", club.channel("general")).text == "hi"
    club.add_bot()
    assert sandbox.bot.name in club.members


def test_server(sandbox):
    server = sandbox.server
    role = server.create_role("Helper", permissions=8)
    assert "Helper" in server.roles and role["permissions"] == "8"
    room = server.create_channel("news", topic="All news")
    assert (room.topic, "news" in server.channels) == ("All news", True)
    room.delete()
    assert "news" not in server.channels
    server.fill(20)
    assert len(server.members) >= 24


def test_voice_and_status(sandbox):
    bob = sandbox.person("bob")
    assert bob.voice_channel is None
    bob.join_voice("General")
    assert bob.voice_channel == "General"
    bob.set_voice(self_mute=True)
    bob.leave_voice()
    assert bob.voice_channel is None
    bob.set_status("dnd", playing="Chess")
    assert bob.status == "dnd"
    bob.boost()


def test_time(sandbox):
    poll = sandbox.person("alice").send(
        poll={
            "question": {"text": "?"},
            "answers": [{"poll_media": {"text": "a"}}],
            "duration": 1,
        }
    )
    sandbox.jump(hours=2)
    assert poll.raw["poll"]["results"]["is_finalized"]


def test_everything_else(sandbox):
    bob = sandbox.person("bob")
    assert bob.api("GET", "/users/@me")["username"] == "bob"
    assert (
        sandbox.api("GET", f"/guilds/{sandbox.server.id}")["name"]
        == sandbox.server.name
    )
    assert sandbox.control("look", user_id=bob.id)["id"] == bob.id


def test_wrong_names_get_a_clear_text(sandbox):
    bob = sandbox.person("bob")
    for wrong, text in [
        (lambda: sandbox.person("nobody"), 'no person "nobody".*alice'),
        (lambda: bob.send("x", "nowhere"), 'no channel "nowhere".*general'),
        (lambda: bob.run("/nope"), 'no command "/nope".*/panel'),
        (lambda: bob.run("/panel", tpic="x"), 'no option "tpic".*topic'),
        (lambda: bob.click("Nope"), 'no button or menu "Nope"'),
        (lambda: bob.give_role(bob, "King"), 'no role "King".*Moderator'),
    ]:
        with pytest.raises(LookupError, match=text):
            wrong()
