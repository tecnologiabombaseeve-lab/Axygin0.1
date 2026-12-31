#!/usr/bin/env python3
"""Runner Python sincronizado com venv por workspace e instalação opcional de pacotes."""
import os, subprocess, sys
from pathlib import Path

WS = Path(os.environ.get("WORKSPACE_ROOT", "/workspace"))
VENV = WS / ".axygin-venv"
PY = VENV / "bin" / "python"

def ensure_venv():
    if not PY.exists():
        subprocess.run([sys.executable, "-m", "venv", str(VENV)], check=True)
        subprocess.run([str(VENV/"bin"/"pip"), "install", "--upgrade", "pip"], check=False)

def main():
    if len(sys.argv) < 2:
        print("uso: run_python_tool.py <script> [args...]", file=sys.stderr); sys.exit(2)
    install = [x for x in os.environ.get("AXYGIN_PIP_INSTALL", "").split(",") if x]
    ensure_venv()
    if install:
        subprocess.run([str(VENV/"bin"/"pip"), "install", *install], check=True)
    script = sys.argv[1]
    args = sys.argv[2:]
    r = subprocess.run([str(PY), script, *args])
    sys.exit(r.returncode)

if __name__ == "__main__":
    main()
