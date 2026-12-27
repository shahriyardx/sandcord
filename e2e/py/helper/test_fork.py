"""py-cord, disnake and nextcord."""


def test_fork(sandbox):
    dave = sandbox.join("dave")
    dave.sees("Welcome dave!")
    dave.send("!ping")
    dave.sees("pong True")
    assert dave.run("/hi").text == "hi from slash"
