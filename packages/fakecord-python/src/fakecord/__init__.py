"""Points a bot (discord.py, py-cord, disnake, nextcord, hikari) to a local fakecord server.

    import fakecord
    fakecord.connect()
"""

import importlib.abc
import importlib.util
import json
import os
import socket
import sys
import urllib.request

DEFAULT_URL = "http://127.0.0.1:4500"
_BLOCKED = ("discord.com", "discord.gg", "discordapp.com", "discordapp.net", "discord.media")
_connected = False


class FakecordError(RuntimeError):
    pass


def connect(url: str | None = None) -> None:
    """Call this before you create the bot. It does nothing if FAKECORD=off."""
    global _connected
    if _connected or os.environ.get("FAKECORD", "").lower() == "off":
        return
    url = (url or os.environ.get("FAKECORD_URL") or DEFAULT_URL).rstrip("/")
    if not _is_running(url):
        raise FakecordError(f"fakecord is not running at {url}. Start it: run 'bun start' in the fakecord folder.")

    _block_discord()
    for name, patch in _PATCHES.items():
        if name in sys.modules:
            patch(sys.modules[name], url)
    sys.meta_path.insert(0, _PatchOnImport(url))
    _connected = True
    print(f"[fakecord] This bot uses the FAKE Discord at {url}", file=sys.stderr)


def _is_running(url: str) -> bool:
    try:
        # No proxy: the server is on this computer or on the local network.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(url + "/fakecord/health", timeout=3) as response:
            return json.load(response).get("fakecord") is True
    except (OSError, ValueError, AttributeError):
        return False


# ---- Safety: this process must not reach real Discord ----
def _check(host) -> None:
    name = (host.decode() if isinstance(host, bytes) else str(host or "")).rstrip(".").lower()
    if any(name == b or name.endswith("." + b) for b in _BLOCKED):
        raise FakecordError(f"fakecord blocked a connection to real Discord ({name})")


def _block_discord() -> None:
    real = socket.getaddrinfo

    def getaddrinfo(host, *args, **kwargs):
        _check(host)
        return real(host, *args, **kwargs)

    socket.getaddrinfo = getaddrinfo


# ---- What to change in each library ----
def _aiohttp(module, url: str) -> None:
    # aiohttp can use its own DNS code (aiodns), which does not call getaddrinfo.
    real = module.TCPConnector._resolve_host

    async def resolve(self, host, *args, **kwargs):
        _check(host)
        return await real(self, host, *args, **kwargs)

    module.TCPConnector._resolve_host = resolve


def _hikari(module, url: str) -> None:
    module.BASE_URL = url
    module.REST_API_URL = f"{url}/api/v{module.VERSION}"
    module.OAUTH2_API_URL = f"{module.REST_API_URL}/oauth2"
    module.CDN_URL = module.MEDIA_PROXY_URL = f"{url}/cdn"


def _discord_http(module, url: str) -> None:
    route = module.Route
    if hasattr(route, "API_BASE_URL"):  # py-cord
        route.API_BASE_URL = url + "/api/v{API_VERSION}"
    else:
        route.BASE = f"{url}/api/{route.BASE.rsplit('/', 1)[1]}"
    # discord.py and disnake have a function that sets the address again.
    for name in ("_set_api_version", "_workaround_set_api_version"):
        if hasattr(module, name):
            setattr(module, name, _keep_address(getattr(module, name), route, url))

    # Voice always uses wss://, and fakecord has no encryption.
    voice = url.split("/")[2] if url.startswith("http://") else None
    real_connect = module.HTTPClient.ws_connect

    async def ws_connect(self, address, **kwargs):
        if voice and address.startswith(f"wss://{voice}/voice"):
            address = "ws" + address[3:]
        return await real_connect(self, address, **kwargs)

    module.HTTPClient.ws_connect = ws_connect


def _keep_address(real, route, url: str):
    def set_api_version(value):
        real(value)
        route.BASE = f"{url}/api/v{value}"

    return set_api_version


def _discord_gateway(module, url: str) -> None:
    import yarl

    # Only discord.py has a fixed address. The others ask the API for it.
    module.DiscordWebSocket.DEFAULT_GATEWAY = yarl.URL(url.replace("http", "ws", 1) + "/gateway")


def _discord_asset(module, url: str) -> None:
    module.Asset.BASE = f"{url}/cdn"


_PATCHES = {
    "aiohttp.connector": _aiohttp,
    "hikari.urls": _hikari,
    # py-cord also has the name "discord".
    **{
        f"{library}.{part}": patch
        for library in ("discord", "disnake", "nextcord")
        for part, patch in (("http", _discord_http), ("gateway", _discord_gateway), ("asset", _discord_asset))
    },
}


class _PatchOnImport(importlib.abc.MetaPathFinder):
    """Runs a patch right after Python loads a library that was not loaded before."""

    def __init__(self, url: str) -> None:
        self._url = url
        self._busy: set[str] = set()

    def find_spec(self, name, path=None, target=None):
        if name not in _PATCHES or name in self._busy:
            return None
        self._busy.add(name)
        try:
            spec = importlib.util.find_spec(name)
        finally:
            self._busy.discard(name)
        if spec is None or spec.loader is None:
            return None
        real = spec.loader.exec_module

        def exec_module(module):
            real(module)
            _PATCHES[name](module, self._url)

        spec.loader.exec_module = exec_module
        return spec
