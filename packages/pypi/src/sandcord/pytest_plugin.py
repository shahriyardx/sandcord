"""Gives pytest the fixture "sandbox". Say in pytest.ini or pyproject.toml how to start the bot: sandcord_bot = bot.py"""

import pytest

from .testing import Sandbox


def pytest_addoption(parser):
    about = "The bot to test: a file (bot.py), a package (-m mybot) or a command (node bot.js)"
    parser.getgroup("sandcord").addoption("--sandcord-bot", metavar="BOT", help=about)
    parser.addini("sandcord_bot", about)
    parser.addini(
        "sandcord_env",
        "Variables for the bot, one NAME=value on each line",
        type="linelist",
    )


@pytest.fixture(scope="session")
def _sandcord(request):
    config = request.config
    given, saved = config.getoption("--sandcord-bot"), config.getini("sandcord_bot")
    if not (given or saved):
        pytest.fail(
            'Say which bot to test. Put "sandcord_bot = bot.py" in pytest.ini, or use --sandcord-bot bot.py.',
            pytrace=False,
        )
    env = dict(line.split("=", 1) for line in config.getini("sandcord_env"))
    with Sandbox() as sandbox:
        sandbox.start_bot(
            given or saved,
            env=env,
            cwd=(
                config.invocation_params.dir
                if given
                else (config.inipath or config.rootpath / "x").parent
            ),
        )
        yield sandbox


@pytest.fixture
def sandbox(_sandcord):
    """A Discord with your bot in it. Each test starts with new, clean data. The bot itself keeps running."""
    if _sandcord.used:
        _sandcord.reset()
    _sandcord.used = True
    return _sandcord


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item):
    report = (yield).get_result()
    sandbox = getattr(item, "funcargs", {}).get("sandbox")
    if report.failed and isinstance(sandbox, Sandbox):
        report.sections.append(
            ("Output of the bot", sandbox.bot_output() or "(nothing)")
        )
