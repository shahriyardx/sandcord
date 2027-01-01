"""Starts sandcord. It runs on Bun, which the person installs. That keeps this package small."""

import os
import subprocess
import sys
from pathlib import Path

WINDOWS = sys.platform == "win32"
MISSING = f"""sandcord needs Bun, and Bun is not installed. Install it, then run sandcord again:

  {'powershell -c "irm bun.sh/install.ps1 | iex"' if WINDOWS else "curl -fsSL https://bun.sh/install | bash"}

More ways: https://bun.sh/docs/installation"""


def find_bun() -> str | None:
    # Not shutil.which: on Windows it looks in the current folder first, and a strange folder could hold a bad "bun".
    # The last place is where the installer puts it. A terminal that was open before the install does not have it in PATH.
    home = Path(os.environ.get("BUN_INSTALL") or Path.home() / ".bun")
    for folder in [*os.environ.get("PATH", "").split(os.pathsep), str(home / "bin")]:
        program = os.path.join(folder, "bun.exe" if WINDOWS else "bun")
        if (
            os.path.isabs(folder)
            and os.path.isfile(program)
            and os.access(program, os.X_OK)
        ):
            return program
    return None


def main() -> None:
    bun = find_bun()
    if not bun:
        sys.exit(MISSING)
    command = [bun, str(Path(__file__).parent / "app" / "cli.js"), *sys.argv[1:]]
    if not WINDOWS:
        os.execv(bun, command)
    # Windows cannot replace a program. Ctrl+C reaches both, and this one waits for the other.
    app = subprocess.Popen(command)
    while True:
        try:
            sys.exit(app.wait())
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
