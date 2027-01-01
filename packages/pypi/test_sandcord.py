"""Run: python -m unittest discover -s packages/pypi"""

import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

SRC = str(pathlib.Path(__file__).parent / "src")


def run(code: str, **env: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-c", code],
        capture_output=True,
        text=True,
        timeout=20,
        env={**os.environ, "PYTHONPATH": SRC, **env},
    )


class ConnectTest(unittest.TestCase):
    def test_stops_when_the_server_is_not_running(self):
        r = run(
            "import sandcord; sandcord.connect('http://127.0.0.1:1'); print('went on')"
        )
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("sandcord is not running at http://127.0.0.1:1", r.stderr)
        self.assertNotIn("went on", r.stdout)

    def test_off_changes_nothing(self):
        r = run(
            "import socket, sandcord; a = socket.getaddrinfo; sandcord.connect('http://127.0.0.1:1'); print(a is socket.getaddrinfo)",
            SANDCORD="off",
        )
        self.assertEqual(r.stdout.strip(), "True", r.stderr)

    def test_blocks_real_discord(self):
        code = """
import socket, sandcord
sandcord._block_discord()
for host in ('discord.com', 'GATEWAY.discord.gg', b'cdn.discordapp.com.'):
    try: socket.getaddrinfo(host, 443); print('LEAK')
    except sandcord.SandcordError: print('blocked')
socket.getaddrinfo('127.0.0.1', 80); sandcord._check('notdiscord.com'); print('ok')
"""
        self.assertEqual(run(code).stdout.split(), ["blocked"] * 3 + ["ok"])


class StartTest(unittest.TestCase):
    def test_tells_how_to_get_bun_when_it_is_missing(self):
        with tempfile.TemporaryDirectory() as home:
            r = subprocess.run(
                [sys.executable, "-m", "sandcord", "start"],
                capture_output=True,
                text=True,
                timeout=20,
                env={
                    "PYTHONPATH": SRC,
                    "PATH": home,
                    "HOME": home,
                    "USERPROFILE": home,
                },
            )
        self.assertEqual(r.returncode, 1, r.stderr)
        self.assertIn("needs Bun", r.stderr)
        self.assertIn("/install", r.stderr)
        self.assertNotIn("Traceback", r.stderr)

    def test_does_not_run_a_bun_from_the_current_folder(self):
        with tempfile.TemporaryDirectory() as here:
            for name in ("bun", "bun.exe"):
                fake = pathlib.Path(here, name)
                fake.write_text("#!/bin/sh\necho BAD\n")
                fake.chmod(0o755)
            # An empty part of PATH also means "the current folder".
            r = subprocess.run(
                [sys.executable, "-m", "sandcord", "start"],
                capture_output=True,
                text=True,
                timeout=20,
                cwd=here,
                env={
                    "PYTHONPATH": SRC,
                    "PATH": os.pathsep + ".",
                    "HOME": here,
                    "USERPROFILE": here,
                },
            )
        self.assertNotIn("BAD", r.stdout)
        self.assertIn("needs Bun", r.stderr)


if __name__ == "__main__":
    unittest.main()
