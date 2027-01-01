"""Discord does what the bot asks, but the bot hears nothing."""


def test_lost_answer(sandbox):
    sandbox.lose("POST", "/channels/*/messages")
    sandbox.join("dave").sees(
        "Welcome dave!"
    )  # It is there, although the bot does not know it.
    sandbox.until(lambda: any("no answer" in e for e in sandbox.errors()))
    sandbox.join("erin").sees("Welcome erin!", timeout=10)
