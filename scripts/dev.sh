#!/usr/bin/env bash
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
python="$root/backend/.venv/bin/python"
if [[ ! -x "$python" && -x "$root/backend/.venv/Scripts/python.exe" ]]; then
  # Git Bash on Windows: the venv uses the Windows layout.
  python="$root/backend/.venv/Scripts/python.exe"
fi
if [[ ! -x "$python" ]]; then
  python="$(command -v python3 || true)"
fi
if [[ -z "$python" ]]; then
  echo 'Install Python 3.11+ and its venv package, then retry.' >&2
  exit 1
fi
exec "$python" "$root/scripts/dev.py" "$@"
