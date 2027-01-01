"""Puts the app into the package. "bun run package" at the top of the project makes it first."""

from pathlib import Path

from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class AppHook(BuildHookInterface):
    def initialize(self, version, build_data):
        if version == "editable":  # Our own tests need the Python part only.
            return
        app = Path(self.root).parent / "npm" / "app"
        if not (app / "cli.js").exists():
            raise RuntimeError(
                "Use 'bun run package' in the sandcord project. It makes the app first."
            )
        build_data["force_include"][str(app)] = "sandcord/app"
