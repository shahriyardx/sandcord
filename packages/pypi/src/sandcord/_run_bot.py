"""Runs a Python bot with the address of sandcord: python -m sandcord._run_bot bot.py, or -m package."""

import os
import runpy
import sys

import sandcord

if __name__ == "__main__":
    sandcord.connect()
    module = sys.argv[1] == "-m"
    sys.argv = sys.argv[2:] if module else sys.argv[1:]
    # The bot must find its own files, as if Python started it directly.
    sys.path[0] = (
        os.getcwd() if module else os.path.dirname(os.path.abspath(sys.argv[0]))
    )
    if module:
        runpy.run_module(sys.argv[0], run_name="__main__", alter_sys=True)
    else:
        runpy.run_path(sys.argv[0], run_name="__main__")
