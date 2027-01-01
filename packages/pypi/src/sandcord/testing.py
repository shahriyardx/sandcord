"""Tests a Discord bot from the outside: people join, write, click and use commands, and you check what the bot does.

    def test_ping(sandbox):
        dave = sandbox.join("dave")
        dave.sees("Welcome dave!")
        assert dave.run("/ping").text == "pong"

It works for every library, because the bot runs as a program of its own. All names ignore upper and lower case.
"""

from __future__ import annotations

import atexit
import base64
import datetime
import json
import mimetypes
import os
import re
import shlex
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping

from . import SandcordError
from .__main__ import MISSING, find_bun

__tracebackhide__ = True  # pytest shows the line of the test, and not our code.
__all__ = [
    "Bot",
    "Channel",
    "Form",
    "Message",
    "NoAnswer",
    "Person",
    "Sandbox",
    "Server",
    "UnknownName",
]

_BOT_ID = "100000000000000777"
#: Not a real token: sandcord reads only the id in it.
_TOKEN = (
    base64.urlsafe_b64encode(_BOT_ID.encode()).decode().rstrip("=") + ".sandcord.test"
)
_TOKEN_NAMES = ("TOKEN", "BOT_TOKEN", "DISCORD_TOKEN", "DISCORD_BOT_TOKEN")
_CHANNEL_TYPES = {
    "text": 0,
    "voice": 2,
    "category": 4,
    "announcement": 5,
    "stage": 13,
    "forum": 15,
}
_BUTTON, _TEXT_INPUT, _TEXT = 2, 4, 10


class UnknownName(SandcordError, LookupError):
    """There is no person, channel, command or button with this name. The text lists the names that exist."""


class NoAnswer(AssertionError):
    """The bot did not answer a command, a button or a form."""


def _low(value: Any) -> str:
    return str(value if value is not None else "").strip().lower()


def _find(
    what: str, items: Iterable[Any], wanted: Any, names: Callable[[Any], Iterable[Any]]
) -> Any:
    items = list(items)
    for item in items:
        if wanted in names(item):
            return item
    for item in items:
        if any(_low(n) == _low(wanted) for n in names(item) if n is not None):
            return item
    known = [str(next(n for n in names(i) if n)) for i in items]
    raise UnknownName(
        f'There is no {what} "{wanted}".'
        + (f" There is: {', '.join(known[:20])}" if known else "")
    )


def _flat(components: Iterable[dict]) -> list[dict]:
    """All components at any depth."""
    out: list[dict] = []
    for c in components or []:
        inside = [
            *(c.get("components") or []),
            *(c.get(k) for k in ("accessory", "component") if c.get(k)),
        ]
        for group in [
            *(c.get("groups") or []),
            *((c.get("items") or []) if c.get("type") == 24 else []),
        ]:
            inside += group.get("components") or []
        out += [c, *_flat(inside)]
    return out


def _name_of(part: dict) -> str:
    return (
        part.get("label")
        or part.get("placeholder")
        or (part.get("emoji") or {}).get("name")
        or part.get("custom_id")
        or ""
    )


def _data_uri(path: str | os.PathLike) -> dict:
    kind = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
    return {
        "filename": Path(path).name,
        "data": f"data:{kind};base64,{base64.b64encode(Path(path).read_bytes()).decode()}",
    }


def _id(thing: Any) -> str:
    return thing.id if hasattr(thing, "id") else str(thing)


class Message:
    """A message, as the person who got it sees it. Each look reads its newest form."""

    def __init__(self, sandbox: Sandbox, raw: dict, person: Person | None):
        self._sandbox, self._raw, self.person, self.id = sandbox, raw, person, raw["id"]

    @property
    def raw(self) -> dict:
        """All data, in the form that Discord sends it."""
        self._raw = self._sandbox._as(
            self.person,
            "GET",
            f"/channels/{self._raw['channel_id']}/messages/{self.id}",
        )
        return self._raw

    @property
    def text(self) -> str:
        """The text, also the text in new style components."""
        raw = self.raw
        return "\n".join(
            t
            for t in [
                raw["content"],
                *(c["content"] for c in _flat(raw["components"]) if c["type"] == _TEXT),
            ]
            if t
        )

    @property
    def author(self) -> str:
        return self._raw["author"]["username"]

    @property
    def channel(self) -> str:
        """The name of the channel or thread. A private chat has the name "@person"."""
        return self._sandbox._channel_name(self._raw["channel_id"], self.person)

    @property
    def private(self) -> bool:
        """Only one person can see it ("Only you can see this")."""
        return bool(self._raw["flags"] & 64)

    @property
    def embeds(self) -> list[dict]:
        return self.raw["embeds"]

    @property
    def files(self) -> list[str]:
        return [a["filename"] for a in self.raw["attachments"]]

    @property
    def reactions(self) -> dict[str, int]:
        return {r["emoji"]["name"]: r["count"] for r in self.raw["reactions"]}

    @property
    def pinned(self) -> bool:
        return self.raw["pinned"]

    @property
    def votes(self) -> dict[str, int]:
        """The answers of a poll, with their votes."""
        poll = self.raw["poll"]
        counts = {c["id"]: c["count"] for c in poll["results"]["answer_counts"]}
        return {
            a["poll_media"]["text"]: counts.get(a["answer_id"], 0)
            for a in poll["answers"]
        }

    @property
    def buttons(self) -> list[str]:
        return [
            _name_of(c) for c in _flat(self.raw["components"]) if c["type"] == _BUTTON
        ]

    @property
    def menus(self) -> dict[str, list[str]]:
        """The menus, with their choices. A menu of people, roles or channels has an empty list."""
        return {
            _name_of(c): [o["label"] for o in c.get("options") or []]
            for c in _flat(self.raw["components"])
            if c["type"] in (3, 5, 6, 7, 8)
        }

    def _who(self, by: Person | str | None) -> Person:
        who = self._sandbox.person(by) if isinstance(by, str) else by or self.person
        if who is None:
            raise SandcordError("Say who does it, for example by=bob.")
        return who

    def click(
        self, button: str, by: Person | str | None = None
    ) -> Message | Form | None:
        """Presses a button of this message."""
        return self._who(by).click(button, self)

    def choose(
        self, menu: str, *values: Any, by: Person | str | None = None
    ) -> Message | Form | None:
        """Chooses in a menu of this message."""
        return self._who(by).choose(menu, *values, message=self)

    def edit(self, text: str, **more: Any) -> None:
        """The person who wrote it changes the text."""
        self._sandbox._act()
        self._sandbox._as(
            self.person,
            "PATCH",
            f"/channels/{self._raw['channel_id']}/messages/{self.id}",
            {"content": text, **more},
        )

    def delete(self) -> None:
        self._sandbox._act()
        self._sandbox._as(
            self.person,
            "DELETE",
            f"/channels/{self._raw['channel_id']}/messages/{self.id}",
        )

    def dismiss(self) -> None:
        """ "Dismiss message", for a private answer."""
        self._sandbox.control(
            "dismiss",
            user_id=self._who(None).id,
            channel_id=self._raw["channel_id"],
            message_id=self.id,
        )

    def __repr__(self) -> str:
        return f"<Message {self.author} in {self.channel}: {self._raw['content']!r}>"


class Form:
    """A form (modal) that the bot opened."""

    def __init__(self, person: Person, id: str, channel_id: str, modal: dict):
        self.person, self.title, self._id, self._channel_id = (
            person,
            modal["title"],
            id,
            channel_id,
        )
        self._parts: list[tuple[str, dict]] = []
        for c in modal["components"]:
            for part in (
                [c["component"]] if c["type"] == 18 else c.get("components") or []
            ):
                if part.get("custom_id"):
                    self._parts.append(
                        (c.get("label") or part.get("label") or part["custom_id"], part)
                    )

    @property
    def fields(self) -> list[str]:
        return [name for name, _ in self._parts]

    def submit(
        self, values: Mapping[str, Any] | None = None, /, **more: Any
    ) -> Message | Form | None:
        """Sends the form: form.submit(name="Ann"), or form.submit({"Your name": "Ann"}). Files are paths."""
        filled: dict[str, Any] = {}
        files: dict[str, Any] = {}
        for _, p in self._parts:
            first = [o["value"] for o in p.get("options") or [] if o.get("default")]
            filled[p["custom_id"]] = {
                4: p.get("value") or "",
                23: bool(p.get("default")),
                28: p.get("default"),
                21: first[0] if first else None,
            }.get(p["type"], first)
        for name, value in {**(values or {}), **more}.items():
            _, p = _find(
                "field",
                self._parts,
                name,
                lambda x: (x[0], x[1]["custom_id"], x[0].replace(" ", "_")),
            )
            several = value if isinstance(value, (list, tuple)) else [value]
            if p["type"] == 19:
                files[p["custom_id"]] = [_data_uri(f) for f in several]
            elif p["type"] in (_TEXT_INPUT, 23, 28):
                filled[p["custom_id"]] = (
                    str(value) if p["type"] == _TEXT_INPUT else value
                )
            else:
                chosen = [self.person._choice(p, v) for v in several]
                filled[p["custom_id"]] = chosen[0] if p["type"] == 21 else chosen
        return self.person._interact(
            f'the form "{self.title}"',
            type=5,
            channel_id=self._channel_id,
            parent_id=self._id,
            values=filled,
            files=files,
        )

    def __repr__(self) -> str:
        return f"<Form {self.title!r}: {', '.join(self.fields)}>"


class Channel:
    def __init__(self, sandbox: Sandbox, id: str):
        self._sandbox, self.id = sandbox, id

    @property
    def raw(self) -> dict:
        return self._sandbox.api("GET", f"/channels/{self.id}")

    @property
    def name(self) -> str:
        return self.raw["name"]

    @property
    def topic(self) -> str | None:
        return self.raw.get("topic")

    def messages(self, limit: int = 100) -> list[Message]:
        """The last messages, oldest first."""
        return [
            Message(self._sandbox, m, None)
            for m in reversed(
                self._sandbox.api("GET", f"/channels/{self.id}/messages?limit={limit}")
            )
        ]

    def edit(self, **fields: Any) -> None:
        self._sandbox._act()
        self._sandbox.api("PATCH", f"/channels/{self.id}", fields)

    def delete(self) -> None:
        self._sandbox._act()
        self._sandbox.api("DELETE", f"/channels/{self.id}")

    def __repr__(self) -> str:
        return f"<Channel {self.id}>"


class Server:
    def __init__(self, sandbox: Sandbox, id: str):
        self._sandbox, self.id = sandbox, id

    @property
    def raw(self) -> dict:
        return _find(
            "server", self._sandbox.state()["guilds"], self.id, lambda g: (g["id"],)
        )

    @property
    def name(self) -> str:
        return self.raw["name"]

    @property
    def owner(self) -> Person:
        return Person(self._sandbox, self.raw["owner_id"], self)

    @property
    def members(self) -> list[str]:
        return [m["user"]["username"] for m in self.raw["members"]]

    @property
    def channels(self) -> list[str]:
        return [c["name"] for c in self.raw["channels"] if c["type"] != 4]

    @property
    def roles(self) -> list[str]:
        return [r["name"] for r in self.raw["roles"] if r["id"] != self.id]

    @property
    def banned(self) -> list[str]:
        return [
            b["user"]["username"]
            for b in self._sandbox.api("GET", f"/guilds/{self.id}/bans")
        ]

    def channel(self, name: str | Channel | None = None) -> Channel:
        """A channel or a thread. With no name: the first text channel."""
        if isinstance(name, Channel):
            return name
        g = self.raw
        rooms = [c for c in g["channels"] if c["type"] != 4]
        if name is None:
            return Channel(
                self._sandbox,
                g.get("system_channel_id")
                or next(c["id"] for c in rooms if c["type"] == 0),
            )
        wanted = str(name).lstrip("#")
        if not any(wanted == c["id"] or _low(wanted) == _low(c["name"]) for c in rooms):
            rooms += self._sandbox.api("GET", f"/guilds/{self.id}/threads/active")[
                "threads"
            ]
        return Channel(
            self._sandbox,
            _find("channel", rooms, wanted, lambda c: (c["name"], c["id"]))["id"],
        )

    def _role(self, name: Any) -> dict:
        return _find(
            "role",
            self.raw["roles"],
            _id(name["id"]) if isinstance(name, dict) else str(name).lstrip("@"),
            lambda r: (r["name"], r["id"]),
        )

    def create_role(self, name: str, permissions: int = 0, **fields: Any) -> dict:
        self._sandbox._act()
        return self._sandbox.api(
            "POST",
            f"/guilds/{self.id}/roles",
            {"name": name, "permissions": str(permissions), **fields},
        )

    def create_channel(
        self, name: str, type: str = "text", private: bool = False, **fields: Any
    ) -> Channel:
        """`type` is text, voice, category, announcement, stage or forum. Only admins see a private channel."""
        self._sandbox._act()
        if private:
            fields.setdefault(
                "permission_overwrites",
                [{"id": self.id, "type": 0, "deny": "1024", "allow": "0"}],
            )
        return Channel(
            self._sandbox,
            self._sandbox.api(
                "POST",
                f"/guilds/{self.id}/channels",
                {"name": name, "type": _CHANNEL_TYPES[type], **fields},
            )["id"],
        )

    def add_bot(self) -> None:
        """Invites your bot to this server."""
        self._sandbox._act()
        self._sandbox.control("join", guild_id=self.id, user_id=self._sandbox.bot.id)

    def fill(self, count: int) -> None:
        """Many new members at one time. Bots connect again to read the new list."""
        self._sandbox._act()
        self._sandbox.control("populate", guild_id=self.id, count=count)
        if self._sandbox._process:
            self._sandbox.until(lambda: self._sandbox.bot.online, timeout=30)

    def __repr__(self) -> str:
        return f"<Server {self.id}>"


class Person:
    """Somebody in Discord. They have only their own rights, as on real Discord."""

    def __init__(self, sandbox: Sandbox, id: str, server: Server):
        self._sandbox, self.id, self.server = sandbox, id, server

    # ---- Who it is ----
    @property
    def raw(self) -> dict:
        return _find(
            "person", self._sandbox.state()["users"], self.id, lambda u: (u["id"],)
        )

    @property
    def name(self) -> str:
        return self.raw["username"]

    @property
    def mention(self) -> str:
        return f"<@{self.id}>"

    @property
    def _member(self) -> dict | None:
        return next(
            (m for m in self.server.raw["members"] if m["user"]["id"] == self.id), None
        )

    @property
    def in_server(self) -> bool:
        return self._member is not None

    @property
    def nickname(self) -> str | None:
        return (self._member or {}).get("nick")

    @property
    def roles(self) -> list[str]:
        names = {r["id"]: r["name"] for r in self.server.raw["roles"]}
        return [names[r] for r in (self._member or {"roles": []})["roles"]]

    @property
    def timed_out(self) -> bool:
        until = (self._member or {}).get("communication_disabled_until")
        return bool(until) and datetime.datetime.fromisoformat(
            until.replace("Z", "+00:00")
        ) > datetime.datetime.now(datetime.timezone.utc)

    def _seen(self) -> dict:
        """The server, as this person sees it. It has the voice channels and who is online."""
        return _find(
            "server",
            self._sandbox._request("GET", f"/sandcord/view/{self.server.owner.id}")[
                "guilds"
            ],
            self.server.id,
            lambda g: (g["id"],),
        )

    @property
    def status(self) -> str:
        return next(
            (
                m["status"]
                for m in self._seen()["members"]
                if m["user"]["id"] == self.id
            ),
            "offline",
        )

    @property
    def voice_channel(self) -> str | None:
        seen = self._seen()
        here = next(
            (v["channel_id"] for v in seen["voice_states"] if v["user_id"] == self.id),
            None,
        )
        return next((c["name"] for c in seen["channels"] if c["id"] == here), None)

    # ---- Write and read ----
    def _place(self, where: Any) -> str:
        """The id of a channel, a thread, or the private chat with a person."""
        if isinstance(where, Person):
            return self.api("POST", "/users/@me/channels", {"recipient_id": where.id})[
                "id"
            ]
        return self.server.channel(where).id

    def _marked(self, text: str) -> str:
        """Writes @names, #channels and :emoji: as Discord does."""
        g = self.server.raw
        people = {
            _low(n): f"<@{m['user']['id']}>"
            for m in g["members"]
            for n in (
                m["user"].get("global_name"),
                m.get("nick"),
                m["user"]["username"],
            )
            if n
        }
        people = {
            **{
                _low(r["name"]): f"<@&{r['id']}>"
                for r in g["roles"]
                if r["id"] != g["id"]
            },
            **people,
        }
        rooms = {
            _low(c["name"]): f"<#{c['id']}>" for c in g["channels"] if c["type"] != 4
        }
        emojis = {
            e["name"]: f"<{'a' if e.get('animated') else ''}:{e['name']}:{e['id']}>"
            for e in g["emojis"]
        }
        text = re.sub(
            r"(?<![\w<])@([\w.-]+)", lambda m: people.get(_low(m[1]), m[0]), text
        )
        text = re.sub(
            r"(?<![\w<])#([\w-]+)", lambda m: rooms.get(_low(m[1]), m[0]), text
        )
        return re.sub(
            r"(?<!<)(?<!<a):(\w{2,32}):(?!\d)", lambda m: emojis.get(m[1], m[0]), text
        )

    def send(
        self,
        text: str = "",
        to: Channel | Person | str | None = None,
        *,
        reply_to: Message | None = None,
        files: Iterable[str | os.PathLike] = (),
        **more: Any,
    ) -> Message:
        """Writes a message. `to` is a channel or a thread, or a person or the bot for a private message."""
        self._sandbox._act()
        if reply_to is not None:
            more["message_reference"] = {"message_id": reply_to.id}
            to = to or Channel(self._sandbox, reply_to._raw["channel_id"])
        raw = self._sandbox._as(
            self,
            "POST",
            f"/channels/{self._place(to)}/messages",
            {"content": self._marked(text), **more},
            files,
        )
        return Message(self._sandbox, raw, self)

    def sees(
        self,
        text: str = "",
        channel: Channel | Person | str | None = None,
        *,
        timeout: float | None = None,
    ) -> Message:
        """Waits until this person sees a message of a bot with `text` in it. Only messages after the last action count."""
        place = None if channel is None else self._place(channel)

        def look() -> Message | None:
            for raw in reversed(self._sandbox._news(self)):
                shown = json.dumps(
                    [raw["embeds"], [c.get("label") for c in _flat(raw["components"])]],
                    ensure_ascii=False,
                )
                words = "\n".join(
                    [
                        raw["content"],
                        *(
                            c["content"]
                            for c in _flat(raw["components"])
                            if c["type"] == _TEXT
                        ),
                        shown,
                    ]
                )
                if (
                    (place is None or raw["channel_id"] == place)
                    and text in words
                    and not raw["flags"] & 128
                ):
                    return Message(self._sandbox, raw, self)
            return None

        return self._sandbox._wait(
            look, timeout, lambda: f'{self.name} does not see "{text}"'
        )

    def typing(self, channel: Channel | str | None = None) -> None:
        self._sandbox._act()
        self.api("POST", f"/channels/{self._place(channel)}/typing")

    def _emoji(self, emoji: str) -> str:
        name = emoji.strip(":")
        own = next(
            (
                e
                for g in self._sandbox.state()["guilds"]
                for e in g["emojis"]
                if e["name"] == name
            ),
            None,
        )
        return urllib.parse.quote(
            f"{own['name']}:{own['id']}" if own else emoji, safe=""
        )

    def react(self, message: Message, emoji: str) -> None:
        self._sandbox._act()
        self.api(
            "PUT",
            f"/channels/{message._raw['channel_id']}/messages/{message.id}/reactions/{self._emoji(emoji)}/@me",
        )

    def unreact(self, message: Message, emoji: str) -> None:
        self._sandbox._act()
        self.api(
            "DELETE",
            f"/channels/{message._raw['channel_id']}/messages/{message.id}/reactions/{self._emoji(emoji)}/@me",
        )

    def pin(self, message: Message) -> None:
        self._sandbox._act()
        # The owner always may pin. Others need the right for it.
        self.api(
            "PUT", f"/channels/{message._raw['channel_id']}/messages/pins/{message.id}"
        )

    def vote(self, poll: Message, *answers: str) -> None:
        """Votes in a poll. With no answer, the person takes the vote back."""
        known = poll.raw["poll"]["answers"]
        ids = [
            _find("answer", known, a, lambda x: (x["poll_media"]["text"],))["answer_id"]
            for a in answers
        ]
        self._sandbox._act()
        self._sandbox.control(
            "poll/vote",
            user_id=self.id,
            channel_id=poll._raw["channel_id"],
            message_id=poll.id,
            answer_ids=ids,
        )

    def create_thread(
        self,
        name: str,
        message: Message | None = None,
        channel: Channel | str | None = None,
        **fields: Any,
    ) -> Channel:
        """A thread on a message, or a new one in a channel. In a forum, give message={"content": "..."} in `fields`."""
        self._sandbox._act()
        if message is not None:
            raw = self.api(
                "POST",
                f"/channels/{message._raw['channel_id']}/messages/{message.id}/threads",
                {"name": name, **fields},
            )
        else:
            raw = self.api(
                "POST",
                f"/channels/{self._place(channel)}/threads",
                {"name": name, "type": 11, **fields},
            )
        return Channel(self._sandbox, raw["id"])

    # ---- Commands, buttons, menus and forms ----
    def _commands(self, channel_id: str) -> list[dict]:
        return self._sandbox._request(
            "GET", f"/sandcord/commands/{channel_id}?user={self.id}"
        )

    def commands(self, channel: Channel | Person | str | None = None) -> list[str]:
        """The names of all commands that this person can use here. A command on a person or a message has no "/"."""

        def names(c: dict, path: str) -> list[str]:
            inside = [o for o in c.get("options") or [] if o["type"] <= 2]
            return [n for o in inside for n in names(o, f"{path} {o['name']}")] or [
                path
            ]

        # A bot can register its commands some seconds after it is online.
        place, end = self._place(channel), time.monotonic() + self._sandbox.timeout
        while not (known := self._commands(place)) and time.monotonic() < end:
            time.sleep(0.1)
        return sorted(
            n
            for c in known
            for n in (names(c, f"/{c['name']}") if c["type"] == 1 else [c["name"]])
        )

    def _command(self, name: str, channel_id: str) -> tuple[dict, list[str]]:
        head, *rest = name.split() if name.startswith("/") else [name]
        # A bot can register its commands a moment after it is online.
        end = time.monotonic() + self._sandbox.timeout
        while True:
            known = [
                ((f"/{c['name']}" if c["type"] == 1 else c["name"]), c)
                for c in self._commands(channel_id)
            ]
            try:
                return _find("command", known, head, lambda x: (x[0],))[1], rest
            except UnknownName:
                if (
                    known
                    and any(k.startswith("/") for k, _ in known)
                    or time.monotonic() > end
                ):
                    raise
            time.sleep(0.1)

    def _value(self, option: dict, value: Any) -> Any:
        kind = option["type"]
        for choice in option.get("choices") or []:
            if value == choice["value"] or _low(value) == _low(choice["name"]):
                return choice["value"]
        if kind in (6, 7, 8, 9):
            return self._entity(kind, value)
        return value

    def _entity(self, kind: int, value: Any) -> str:
        """The id of a person (6), a channel (7), a role (8), or a person or role (9)."""
        if hasattr(value, "id"):
            return value.id
        if isinstance(value, dict):
            return value["id"]
        if kind == 7:
            return self.server.channel(value).id
        if kind != 6:
            try:
                return self.server._role(value)["id"]
            except UnknownName:
                if kind == 8:
                    raise
        return self._sandbox.person(value).id

    def _choice(self, part: dict, value: Any) -> str:
        if part.get("options"):
            return _find(
                "choice", part["options"], value, lambda o: (o["label"], o["value"])
            )["value"]
        return self._entity({5: 6, 6: 8, 7: 9, 8: 7}[part["type"]], value)

    def _filled(
        self, command: dict, words: list[str], options: Mapping[str, Any]
    ) -> tuple[list[dict], dict]:
        """The options in the form of Discord. Sub-commands hold the options inside."""
        defs, body, files = command.get("options") or [], [], {}
        inside = body
        while any(d["type"] <= 2 for d in defs):
            d = _find(
                "sub-command",
                defs,
                words.pop(0) if words else "",
                lambda x: (x["name"],),
            )
            inside.append({"name": d["name"], "options": []})
            inside, defs = inside[0]["options"], d.get("options") or []
        for name, value in options.items():
            d = _find(
                "option", defs, name, lambda x: (x["name"], x["name"].replace("-", "_"))
            )
            if d["type"] == 11:
                files[d["name"]] = _data_uri(value)
            elif value is not None:
                inside.append({"name": d["name"], "value": self._value(d, value)})
        return body, files

    def run(
        self,
        command: str,
        target: Person | Message | None = None,
        /,
        *,
        in_: Channel | Person | str | None = None,
        options: Mapping[str, Any] | None = None,
        **more: Any,
    ) -> Message | Form | None:
        """Uses a command and gives the answer: run("/ban", user=bob), run("/role add", role="Helper").

        For a command on a person or a message, give it: run("Info", bob). `in_` is the channel.
        A file is a path. `options` is for names that Python does not allow.
        """
        place = (
            Channel(self._sandbox, target._raw["channel_id"]).id
            if isinstance(target, Message) and in_ is None
            else self._place(in_)
        )
        c, words = self._command(command, place)
        body: dict[str, Any] = {
            "type": 2,
            "channel_id": place,
            "app_id": c["application_id"],
            "command_id": c["id"],
        }
        if c["type"] == 1:
            body["options"], body["files"] = self._filled(
                c, words, {**(options or {}), **more}
            )
        elif target is None:
            raise SandcordError(
                f'"{command}" needs a {"person" if c["type"] == 2 else "message"}: run("{command}", ...).'
            )
        else:
            body["target_id"] = target.id
        return self._interact(command, **body)

    def suggestions(
        self,
        command: str,
        option: str,
        text: str = "",
        /,
        *,
        in_: Channel | Person | str | None = None,
        **more: Any,
    ) -> dict[str, Any]:
        """Types `text` in an option and gives what the bot suggests: {name: value}."""
        place = self._place(in_)
        c, words = self._command(command, place)
        body, _ = self._filled(c, words, {**more, option: text})
        inside = body
        while inside and "options" in inside[0]:
            inside = inside[0]["options"]
        next(
            o
            for o in inside
            if _low(o["name"]) == _low(option).replace("_", "-")
            or _low(o["name"]) == _low(option)
        )["focused"] = True
        r = self._sandbox.control(
            "interaction",
            user_id=self.id,
            type=4,
            channel_id=place,
            app_id=c["application_id"],
            command_id=c["id"],
            options=body,
        )
        if r["result"] == "failed":
            raise NoAnswer(f"{command}: {r['text']}{self._sandbox._why()}")
        return {x["name"]: x["value"] for x in r["choices"]}

    def _part(
        self, name: str, message: Message | None, channel: Any, menu: bool
    ) -> tuple[Message, dict]:
        known = (
            [message]
            if message is not None
            else [
                Message(self._sandbox, m, self)
                for m in self.api(
                    "GET", f"/channels/{self._place(channel)}/messages?limit=100"
                )
            ]
        )
        parts = [
            (m, c)
            for m in known
            for c in _flat(
                m.raw["components"] if message is not None else m._raw["components"]
            )
            if c["type"] in (3, 5, 6, 7, 8) or c["type"] in (_BUTTON, 26)
        ]
        m, part = _find(
            "button or menu",
            parts,
            name,
            lambda x: (_name_of(x[1]), x[1].get("custom_id")),
        )
        if part.get("url"):
            raise SandcordError(
                f'"{name}" opens {part["url"]}. The bot does not hear about it.'
            )
        if part.get("disabled"):
            raise SandcordError(f'"{name}" is disabled.')
        if (part["type"] not in (_BUTTON, 26)) != menu:
            raise SandcordError(
                f'"{name}" is a {"button. Use click" if menu else "menu. Use choose"}.'
            )
        return m, part

    def click(
        self,
        button: str,
        message: Message | None = None,
        *,
        channel: Channel | str | None = None,
    ) -> Message | Form | None:
        """Presses a button. With no message, it is the newest button with this name."""
        m, part = self._part(button, message, channel, False)
        return self._interact(
            f'the button "{button}"',
            type=3,
            channel_id=m._raw["channel_id"],
            message_id=m.id,
            custom_id=part["custom_id"],
        )

    def choose(
        self,
        menu: str,
        *values: Any,
        message: Message | None = None,
        channel: Channel | str | None = None,
    ) -> Message | Form | None:
        """Chooses one or more values in a menu. A menu can also take people, roles and channels."""
        m, part = self._part(menu, message, channel, True)
        return self._interact(
            f'the menu "{menu}"',
            type=3,
            channel_id=m._raw["channel_id"],
            message_id=m.id,
            custom_id=part["custom_id"],
            values=[self._choice(part, v) for v in values],
        )

    def _interact(self, what: str, **body: Any) -> Message | Form | None:
        self._sandbox._act()
        r = self._sandbox.control("interaction", user_id=self.id, **body)
        if r["result"] == "failed":
            raise NoAnswer(
                f"The bot did not answer {what}: {r['text']}{self._sandbox._why()}"
            )
        if r["result"] == "modal":
            return Form(self, r["id"], body["channel_id"], r["modal"])
        if not r.get("message_id"):
            return None
        message = Message(
            self._sandbox,
            {"id": r["message_id"], "channel_id": body["channel_id"]},
            self,
        )
        # "Bot is thinking" is not the answer yet.
        self._sandbox._wait(
            lambda: not message.raw["flags"] & 128,
            None,
            lambda: f"The bot still thinks about {what}",
            NoAnswer,
        )
        return message

    # ---- Come, go, and act on others ----
    def join(self, server: Server | None = None, invite: str | None = None) -> None:
        """Joins (again)."""
        self._sandbox.join(self, server=server or self.server, invite=invite)

    def leave(self) -> None:
        self._sandbox._act()
        self._sandbox.control("leave", guild_id=self.server.id, user_id=self.id)

    def _on(
        self, method: str, path: str, body: Any = None, reason: str | None = None
    ) -> Any:
        self._sandbox._act()
        return self._sandbox._as(
            self, method, f"/guilds/{self.server.id}/{path}", body, reason=reason
        )

    def kick(self, who: Person, reason: str | None = None) -> None:
        self._on("DELETE", f"members/{who.id}", reason=reason)

    def ban(
        self, who: Person, reason: str | None = None, delete_message_seconds: int = 0
    ) -> None:
        self._on(
            "PUT",
            f"bans/{who.id}",
            {"delete_message_seconds": delete_message_seconds},
            reason,
        )

    def unban(self, who: Person) -> None:
        self._on("DELETE", f"bans/{who.id}")

    def timeout(self, who: Person, minutes: float, reason: str | None = None) -> None:
        """0 minutes ends the timeout."""
        until = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(
            minutes=minutes
        )
        self._on(
            "PATCH",
            f"members/{who.id}",
            {"communication_disabled_until": until.isoformat() if minutes else None},
            reason,
        )

    def nick(self, who: Person, nickname: str | None) -> None:
        self._on(
            "PATCH",
            f"members/{'@me' if who.id == self.id else who.id}",
            {"nick": nickname},
        )

    def give_role(self, who: Person, role: str | dict) -> None:
        self._on("PUT", f"members/{who.id}/roles/{self.server._role(role)['id']}")

    def take_role(self, who: Person, role: str | dict) -> None:
        self._on("DELETE", f"members/{who.id}/roles/{self.server._role(role)['id']}")

    def create_invite(self, channel: Channel | str | None = None, **fields: Any) -> str:
        """Gives the code of a new invite."""
        self._sandbox._act()
        return self.api(
            "POST",
            f"/channels/{self._place(channel)}/invites",
            {"unique": True, **fields},
        )["code"]

    # ---- Voice and status ----
    def join_voice(self, channel: Channel | str) -> None:
        self.set_voice(channel_id=self.server.channel(channel).id)

    def leave_voice(self) -> None:
        self.set_voice(channel_id=None)

    def set_voice(self, **fields: Any) -> None:
        """For example self_mute=True, self_deaf=True, self_stream=True or self_video=True."""
        self._sandbox._act()
        self._sandbox.control(
            "voice", user_id=self.id, guild_id=self.server.id, **fields
        )

    def set_status(
        self,
        status: str = "online",
        playing: str | None = None,
        activities: list[dict] | None = None,
    ) -> None:
        """online, idle, dnd or offline."""
        self._sandbox._act()
        self._sandbox.control(
            "presence",
            user_id=self.id,
            status=status,
            activities=activities
            or ([{"name": playing, "type": 0}] if playing else []),
        )

    def boost(self, count: int = 1) -> None:
        self._sandbox._act()
        self._sandbox.control(
            "boost", guild_id=self.server.id, user_id=self.id, count=count
        )

    def api(self, method: str, path: str, body: Any = None) -> Any:
        """Discord's own API as this person, for all that has no function here: api("PATCH", "/channels/123", {...})."""
        return self._sandbox._as(self, method, path, body)

    def __repr__(self) -> str:
        return f"<{type(self).__name__} {self.id}>"


class Bot(Person):
    """Your bot, as others see it."""

    @property
    def online(self) -> bool:
        return any(
            b["id"] == self.id and b["online"] for b in self._sandbox.state()["bots"]
        )

    def disconnect(self, resume: bool = True) -> None:
        """Drops the connection. With resume=False the bot needs a new session."""
        self._sandbox._act()
        self._sandbox.control("disconnect", app_id=self.id, resumable=resume)


class _Trouble:
    """Something that goes wrong on purpose. With "with", it ends at the end of the block."""

    def __init__(self, stop: Callable[[], None]):
        self.stop = stop

    def __enter__(self) -> _Trouble:
        return self

    def __exit__(self, *_: Any) -> None:
        self.stop()


class Sandbox:
    """A Discord of its own, empty and only for this test. Use it with "with", or call close()."""

    def __init__(self, timeout: float = 5):
        #: How many seconds to wait for the bot.
        self.timeout = timeout
        self.used = False
        self._process: subprocess.Popen | None = None
        self._output: Any = None
        self._command: tuple[str | list[str], dict[str, str], str] | None = None
        self._bot_id = _BOT_ID
        self._http = urllib.request.build_opener(
            urllib.request.ProxyHandler({})
        )  # It is on this computer, so no proxy.
        self._since = self._start = int(time.time() * 1000)
        self.url, self._app, self._app_output = self._start_app()
        atexit.register(self.close)

    # ---- Start and stop ----
    @staticmethod
    def _start_app() -> tuple[str, subprocess.Popen, Any]:
        bun = find_bun()
        if not bun:
            raise SandcordError(MISSING)
        here = Path(__file__).resolve()
        cli = here.parent / "app" / "cli.js"
        if not cli.exists():  # In the sandcord project itself.
            cli = here.parents[4] / "apps" / "server" / "src" / "cli.ts"
        output = tempfile.TemporaryFile("w+", encoding="utf-8")
        env = {k: v for k, v in os.environ.items() if not k.startswith("SANDCORD_")}
        app = subprocess.Popen(
            [bun, str(cli), "start", "--temp"],
            stdin=subprocess.DEVNULL,
            stdout=output,
            stderr=output,
            env=env,
        )
        end = time.monotonic() + 20
        while True:
            output.seek(0)
            text = output.read()
            address = re.search(r"http://127\.0\.0\.1:\d+", text)
            if address:
                return address[0], app, output
            if app.poll() is not None or time.monotonic() > end:
                app.kill()
                raise SandcordError(f"sandcord did not start.\n{text}")
            time.sleep(0.03)

    def start_bot(
        self,
        command: str | list[str],
        env: Mapping[str, str] | None = None,
        cwd: str | os.PathLike | None = None,
    ) -> Bot:
        """Starts your bot and waits until it is online.

        `command` is a file (bot.py), a package (-m mybot) or any other command (node bot.js). A Python bot needs no
        change. The other programs find the address in SANDCORD_URL. The bot gets a token that is not real.
        """
        self.stop_bot()
        self._command = (command, dict(env or {}), str(cwd or os.getcwd()))
        if isinstance(command, str):  # A path can have spaces in it.
            words = (
                [command]
                if Path(self._command[2], command).is_file()
                else shlex.split(command, posix=os.name != "nt")
            )
        else:
            words = list(command)
        if re.fullmatch(r"(py|python[\d.]*)(\.exe)?", words[0]) and len(words) > 1:
            words = words[1:]
        if words[0] == "-m" or words[0].endswith(".py"):
            words = [sys.executable, "-m", "sandcord._run_bot", *words]
        paths = [
            str(Path(__file__).resolve().parents[1]),
            *filter(None, [os.environ.get("PYTHONPATH")]),
        ]
        # A real token in the environment must not reach the bot, so the usual names get the other one.
        full = {
            **os.environ,
            **dict.fromkeys(_TOKEN_NAMES, _TOKEN),
            "PYTHONUNBUFFERED": "1",
            "PYTHONPATH": os.pathsep.join(paths),
            **(env or {}),
            "SANDCORD_URL": self.url,
        }
        full.pop("SANDCORD", None)
        before = {b["id"] for b in self.state()["bots"] if b["online"]}
        self._output = tempfile.TemporaryFile("w+", encoding="utf-8", errors="replace")
        self._process = subprocess.Popen(
            words,
            stdin=subprocess.DEVNULL,
            stdout=self._output,
            stderr=self._output,
            env=full,
            cwd=self._command[2],
        )
        end = time.monotonic() + max(30, self.timeout)
        while True:
            new = [
                b["id"]
                for b in self.state()["bots"]
                if b["online"] and b["id"] not in before
            ]
            if new:
                self._bot_id = new[0]
                break
            if self._process.poll() is not None or time.monotonic() > end:
                why = (
                    "The bot stopped"
                    if self._process.poll() is not None
                    else "The bot did not come online"
                )
                text = self.bot_output()
                self.stop_bot()
                raise SandcordError(f"{why}. Its output:\n{text or '(nothing)'}")
            time.sleep(0.05)
        self._settle()
        return self.bot

    def _settle(self) -> None:
        """Waits until the bot sends no requests for a moment: many bots register commands after they are online."""
        end, count, quiet = time.monotonic() + self.timeout, -1, time.monotonic()
        while time.monotonic() - quiet < 0.25 and time.monotonic() < end:
            now = len(self._log())
            if now != count:
                count, quiet = now, time.monotonic()
            time.sleep(0.05)

    def stop_bot(self) -> None:
        if not self._process:
            return
        process, self._process = self._process, None
        process.terminate()
        try:
            process.wait(5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        if self._app.poll() is None:
            self._wait(
                lambda: not self.bot.online,
                None,
                lambda: "The bot stopped, but it is still online",
            )

    def restart_bot(self) -> Bot:
        if not self._command:
            raise SandcordError("No bot was started here.")
        command, env, cwd = self._command
        return self.start_bot(command, env, cwd)

    def bot_output(self) -> str:
        """The last lines that the bot printed."""
        if not self._output:
            return ""
        self._output.seek(0)
        return "\n".join(self._output.read().splitlines()[-60:])

    def reset(self) -> None:
        """New, clean data: one server with a few people and your bot. The bot keeps running."""
        self.control("reset")
        self.control("rate-limits", on=False)
        self._act()
        self._start = self._since
        if self._command and (not self._process or self._process.poll() is not None):
            self.restart_bot()
        else:
            self._settle()

    def close(self) -> None:
        try:
            self.stop_bot()
        finally:
            self._app.terminate()
            try:
                self._app.wait(5)
            except subprocess.TimeoutExpired:
                self._app.kill()
            atexit.unregister(self.close)

    def __enter__(self) -> Sandbox:
        return self

    def __exit__(self, *_: Any) -> None:
        self.close()

    # ---- Requests ----
    def _request(
        self,
        method: str,
        path: str,
        body: Any = None,
        files: Iterable[str | os.PathLike] = (),
        reason: str | None = None,
    ) -> Any:
        data, headers = None if body is None else json.dumps(body).encode(), {
            "content-type": "application/json"
        }
        files = list(files)
        if files:
            mark = uuid.uuid4().hex
            parts = [
                ("payload_json", None, data or b"{}"),
                *(
                    (f"files[{i}]", Path(f).name, Path(f).read_bytes())
                    for i, f in enumerate(files)
                ),
            ]
            data = b""
            for name, filename, content in parts:
                kind = (
                    (mimetypes.guess_type(filename)[0] or "application/octet-stream")
                    if filename
                    else "application/json"
                )
                extra = (
                    f'; filename="{urllib.parse.quote(filename, safe=" ")}"'
                    if filename
                    else ""
                )
                data += (
                    f'--{mark}\r\ncontent-disposition: form-data; name="{name}"{extra}\r\ncontent-type: {kind}\r\n\r\n'.encode()
                    + content
                    + b"\r\n"
                )
            data += f"--{mark}--\r\n".encode()
            headers["content-type"] = f"multipart/form-data; boundary={mark}"
        if reason:
            headers["x-audit-log-reason"] = urllib.parse.quote(reason)
        try:
            with self._http.open(
                urllib.request.Request(self.url + path, data, headers, method=method),
                timeout=70,
            ) as r:
                text = r.read()
        except urllib.error.HTTPError as e:
            text = e.read()
            try:
                error = json.loads(text)
            except ValueError:
                error = {"message": text.decode(errors="replace")}
            details = f" {json.dumps(error['errors'])}" if error.get("errors") else ""
            raise SandcordError(
                f"{error.get('message')} ({e.code}, code {error.get('code')}){details}"
            ) from None
        return json.loads(text) if text else None

    def _as(
        self,
        person: Person | None,
        method: str,
        path: str,
        body: Any = None,
        files: Iterable[str | os.PathLike] = (),
        reason: str | None = None,
    ) -> Any:
        if body is None and method == "POST":
            body = {}
        return self._request(
            method,
            f"/sandcord/as/{person.id if person else 'system'}{path}",
            body,
            files,
            reason,
        )

    def api(self, method: str, path: str, body: Any = None) -> Any:
        """Discord's own API as an admin who may do everything."""
        return self._as(None, method, path, body)

    def control(self, action: str, **body: Any) -> Any:
        """An action of sandcord that has no function here: control("typing", user_id=..., channel_id=...)."""
        return self._request("POST", f"/sandcord/{action}", body)

    def state(self) -> dict:
        """All servers, people and bots."""
        return self._request("GET", "/sandcord/state")

    # ---- Wait and look ----
    def _act(self) -> None:
        """From now on, only new messages count."""
        self._since = int(time.time() * 1000)

    def _news(self, person: Person | None, since: int | None = None) -> list[dict]:
        return self._request(
            "GET",
            f"/sandcord/news/{person.id if person else 'system'}?after={self._since if since is None else since}",
        )

    def _log(self) -> list[dict]:
        return [e for e in self._request("GET", "/sandcord/log") if e["kind"] == "rest"]

    def errors(self) -> list[str]:
        """The requests of the bot that failed in this test."""
        start = datetime.datetime.fromtimestamp(
            self._start / 1000, datetime.timezone.utc
        )
        out = []
        for e in self._log():
            if (
                not e["status"] or e["status"] >= 400
            ) and datetime.datetime.fromisoformat(
                e["at"].replace("Z", "+00:00")
            ) >= start:
                why = (
                    (e.get("response") or {}).get("message", "")
                    if isinstance(e.get("response"), dict)
                    else ""
                )
                out.append(
                    f"{e['method']} {e['path']}: {e['status'] or 'no answer'} {why}{' (on purpose)' if e.get('made_up') else ''}".strip()
                )
        return out

    def _why(self) -> str:
        """What the bot did in place of what the test wants."""
        wrote = [
            f"  {self._channel_name(m['channel_id'], None)}: {m['content'] or '(no text)'}"
            for m in self._news(None)
        ]
        errors = [f"  {e}" for e in self.errors()]
        gone = self._process is not None and self._process.poll() is not None
        return "".join(
            [
                "\nThe bot is not running any more." if gone else "",
                (
                    "\nThe bot wrote:\n" + "\n".join(wrote)
                    if wrote
                    else "\nThe bot wrote nothing."
                ),
                "\nErrors of Discord:\n" + "\n".join(errors) if errors else "",
            ]
        )

    def _wait(
        self,
        look: Callable[[], Any],
        timeout: float | None,
        what: Callable[[], str],
        error: type[AssertionError] = AssertionError,
    ) -> Any:
        seconds = self.timeout if timeout is None else timeout
        end = time.monotonic() + seconds
        while True:
            found = look()
            if found:
                return found
            if time.monotonic() > end:
                raise error(f"{what()} after {seconds} seconds.{self._why()}")
            time.sleep(0.03)

    def until(self, check: Callable[[], Any], timeout: float | None = None) -> Any:
        """Waits until `check` gives something true: until(lambda: "Helper" in dave.roles)."""
        return self._wait(check, timeout, lambda: "This did not become true")

    def quiet(self, seconds: float = 0.5) -> None:
        """Checks that the bot writes nothing after the last action."""
        time.sleep(seconds)
        news = self._news(None)
        if news:
            raise AssertionError(
                f"The bot must be quiet, but it wrote: {', '.join(repr(m['content']) for m in news)}"
            )

    # ---- People and places ----
    @property
    def server(self) -> Server:
        """The first server."""
        return Server(self, self.state()["guilds"][0]["id"])

    @property
    def bot(self) -> Bot:
        return Bot(self, self._bot_id, self.server)

    def channel(self, name: str | Channel | None = None) -> Channel:
        """A channel or a thread of the first server. With no name: the first text channel."""
        return self.server.channel(name)

    def person(self, name: str | Person) -> Person:
        """Somebody who exists. A new server has alice, bob and charlie."""
        if isinstance(name, Person):
            return name
        state = self.state()
        nicks = {m["user"]["id"]: m.get("nick") for m in state["guilds"][0]["members"]}
        wanted = str(name).lstrip("@")
        user = _find(
            "person",
            state["users"],
            wanted,
            lambda u: (
                u["username"],
                u.get("global_name"),
                nicks.get(u["id"]),
                u["id"],
            ),
        )
        return Person(self, user["id"], Server(self, state["guilds"][0]["id"]))

    def join(
        self,
        name: str | Person | None = None,
        *,
        server: Server | None = None,
        invite: str | None = None,
    ) -> Person:
        """Somebody joins a server. A name that does not exist is a new person."""
        server = server or self.server
        known: Person | None = name if isinstance(name, Person) else None
        if known is None and name is not None:
            try:
                known = self.person(name)
            except UnknownName:
                pass
        self._act()
        who = {"user_id": known.id} if known else {"username": name} if name else {}
        member = self.control(
            "join", guild_id=server.id, **who, **({"invite": invite} if invite else {})
        )
        return Person(self, member["user"]["id"], server)

    def create_server(self, name: str, owner: Person | str | None = None) -> Server:
        """A second server. Your bot is not in it: see add_bot()."""
        return Server(
            self,
            self.control(
                "guild",
                name=name,
                owner_id=(self.person(owner) if owner else self.server.owner).id,
            )["id"],
        )

    def _channel_name(self, id: str, person: Person | None) -> str:
        c = self._as(person, "GET", f"/channels/{id}")
        others = [
            r["username"]
            for r in c.get("recipients") or []
            if not person or r["id"] != person.id
        ]
        return c.get("name") or f"@{', '.join(others)}"

    # ---- Trouble and time ----
    def _fail(self, **body: Any) -> _Trouble:
        self._act()
        made = self.control(
            "fault", **{k: v for k, v in body.items() if v is not None or k == "times"}
        )
        return _Trouble(lambda: self.control("fault/clear", id=made["id"]))

    def fail(
        self,
        status: int,
        method: str | None = None,
        path: str | None = None,
        *,
        times: int | None = 1,
        seconds: float | None = None,
        retry_after: float | None = None,
        code: int | None = None,
        message: str | None = None,
    ) -> _Trouble:
        """The next request of the bot gets this error: fail(500, "POST", "/channels/*/messages"). times=None is for all requests."""
        return self._fail(
            status=status,
            method=method,
            path=path,
            times=times,
            seconds=seconds,
            retry_after=retry_after,
            code=code,
            message=message,
        )

    def slow(
        self,
        delay: float,
        method: str | None = None,
        path: str | None = None,
        *,
        times: int | None = 1,
    ) -> _Trouble:
        """The next answer comes `delay` seconds late."""
        return self._fail(delay=delay, method=method, path=path, times=times)

    def lose(
        self,
        method: str | None = None,
        path: str | None = None,
        *,
        times: int | None = 1,
    ) -> _Trouble:
        """Discord does what the bot asks, but the bot gets no answer."""
        return self._fail(lost=True, method=method, path=path, times=times)

    def outage(
        self, seconds: float | None = None, server: Server | None = None
    ) -> _Trouble:
        """The server is not available, as in an outage of Discord."""
        id = (server or self.server).id
        self._act()
        self.control("outage", guild_id=id, seconds=seconds)

        def stop() -> None:
            self._act()
            self.control("outage", guild_id=id, on=False)

        return _Trouble(stop)

    def real_rate_limits(self, on: bool = True) -> None:
        """Gives error 429 to a bot that is too fast. A new test starts with this off."""
        self.control("rate-limits", on=on)

    def jump(self, *, minutes: float = 0, hours: float = 0, days: float = 0) -> None:
        """Lets the clock of Discord jump: polls, invites, events and threads that end in this time end now."""
        self._act()
        self.control("tick", minutes=minutes + hours * 60 + days * 1440)
