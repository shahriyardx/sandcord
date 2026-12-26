"""Run: python -m unittest discover -s packages/sandcord-python"""

import os
import pathlib
import subprocess
import sys
import unittest

SRC = str(pathlib.Path(__file__).parent / "src")


def run(code: str, **env: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=20,
                          env={**os.environ, "PYTHONPATH": SRC, **env})


class ConnectTest(unittest.TestCase):
    def test_stops_when_the_server_is_not_running(self):
        r = run("import sandcord; sandcord.connect('http://127.0.0.1:1'); print('went on')")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("sandcord is not running at http://127.0.0.1:1", r.stderr)
        self.assertNotIn("went on", r.stdout)

    def test_off_changes_nothing(self):
        r = run("import socket, sandcord; a = socket.getaddrinfo; sandcord.connect('http://127.0.0.1:1'); print(a is socket.getaddrinfo)", SANDCORD="off")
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


if __name__ == "__main__":
    unittest.main()
