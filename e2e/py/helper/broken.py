"""Not a normal test: the outer test runs it and reads what a person sees when a test fails."""


def test_wrong_text(sandbox):
    sandbox.fail(403, "PUT")
    sandbox.join("dave").sees("Hello dave!", timeout=1)
