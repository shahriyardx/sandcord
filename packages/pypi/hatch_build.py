"""Puts the sandcord program for one system into the package. "bun run package" at the top of the project uses it."""

import os

from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class ProgramHook(BuildHookInterface):
    def initialize(self, version, build_data):
        if version == "editable":  # Our own tests need the Python part only.
            return
        program, tag = os.environ.get("SANDCORD_PROGRAM"), os.environ.get("SANDCORD_TAG")
        if not program or not tag:
            raise RuntimeError("Use 'bun run package' in the sandcord project. It gives the program for each system.")
        build_data["tag"] = f"py3-none-{tag}"
        build_data["pure_python"] = False
        build_data["shared_scripts"] = {program: "sandcord.exe" if tag.startswith("win") else "sandcord"}
