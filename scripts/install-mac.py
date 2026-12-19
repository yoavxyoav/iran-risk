#!/usr/bin/env python3
"""Install the daily update for the signed-in macOS user."""
import os
import platform
import plistlib
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LABEL = "com.iran-risk.daily"
VENV = ROOT / ".venv" / "bin" / "python"


def main():
    if platform.system() != "Darwin":
        raise SystemExit("Install this job on the Mac that will run the research.")
    codex = shutil.which("codex")
    if codex is None:
        raise SystemExit("The Codex CLI must be installed and signed in on this Mac.")
    if not VENV.exists():
        subprocess.run([sys.executable, "-m", "venv", str(VENV.parents[1])], check=True)
    subprocess.run([str(VENV), "-m", "pip", "install", "jsonschema>=4.24,<5", "tzdata"], check=True)
    subprocess.run([str(VENV), str(ROOT / "scripts" / "update.py"), "--check-only"], check=True)
    subprocess.run(["git", "-C", str(ROOT), "push", "--dry-run", "origin", "main"], check=True)

    agents = Path.home() / "Library" / "LaunchAgents"
    logs = Path.home() / "Library" / "Logs" / "IranRisk"
    agents.mkdir(parents=True, exist_ok=True)
    logs.mkdir(parents=True, exist_ok=True)
    plist = agents / f"{LABEL}.plist"
    domain = f"gui/{os.getuid()}"
    target = f"{domain}/{LABEL}"
    task = {
        "Label": LABEL,
        "WorkingDirectory": str(ROOT),
        "ProgramArguments": [str(VENV), str(ROOT / "scripts" / "update.py")],
        "StartCalendarInterval": {"Hour": 10, "Minute": 0},
        "EnvironmentVariables": {"PATH": os.pathsep.join([str(Path(codex).parent), os.environ["PATH"]])},
        "StandardOutPath": str(logs / "update.log"),
        "StandardErrorPath": str(logs / "update-errors.log"),
    }
    if subprocess.run(["launchctl", "print", target], capture_output=True).returncode == 0:
        subprocess.run(["launchctl", "bootout", target], check=True)
    with plist.open("wb") as file:
        plistlib.dump(task, file)
    subprocess.run(["launchctl", "bootstrap", domain, str(plist)], check=True)
    subprocess.run(["launchctl", "print", target], stdout=subprocess.DEVNULL, check=True)
    print("Daily updater installed at 10:00 in the Mac's system time zone.")


if __name__ == "__main__":
    main()
