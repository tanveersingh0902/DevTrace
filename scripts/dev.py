"""Native developer commands. Run through dev.ps1 or dev.sh from any directory."""
import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PYTHON = ROOT / "backend" / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def require(name):
    found = shutil.which(name)
    if not found:
        raise RuntimeError(f"Missing {name}. Install its prerequisite and add its bin directory to PATH; see docs/LOCAL_SETUP.md.")
    return found


def run(args, cwd=ROOT):
    result = subprocess.run([str(a) for a in args], cwd=cwd, check=False)
    if result.returncode:
        raise RuntimeError(f"{Path(str(args[0])).name} failed (exit {result.returncode}). Resolve the error above before continuing.")


def prerequisites():
    if sys.version_info < (3, 11):  # noqa: UP036 - bootstrap runs before project installation
        raise RuntimeError("Python 3.11 or newer is required.")
    node = require("node")
    major = int(subprocess.check_output([node, "-p", "process.versions.node.split('.')[0]"], text=True))
    if major < 22:
        raise RuntimeError("Install Node.js 22 or newer, then reopen your terminal.")
    require("npm.cmd" if os.name == "nt" else "npm")
    for name in ("psql", "pg_ctl", "pg_isready", "pg_dump", "pg_restore"):
        require(name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["setup", "doctor", "api", "worker", "frontend", "migrate", "db-start", "db-stop"])
    args = parser.parse_args()
    os.chdir(ROOT)
    if args.action == "setup":
        prerequisites()
        if not PYTHON.exists():
            run([sys.executable, "-m", "venv", ROOT / "backend/.venv"])
        # Phase 15: the same hashed, universal lock CI and releases use, so every machine gets the tested versions.
        run([PYTHON, "-m", "pip", "install", "--require-hashes", "--no-deps", "-r", "backend/requirements-dev.lock"])
        run([PYTHON, "-m", "pip", "install", "--no-deps", "--no-build-isolation", "-e", "./backend"])
        run([require("npm.cmd" if os.name == "nt" else "npm"), "ci"], ROOT / "frontend")
        if not (ROOT / ".env").exists():
            shutil.copyfile(ROOT / ".env.example", ROOT / ".env")
        print("Dependencies installed. Configure .env, PostgreSQL and local TLS using docs/LOCAL_SETUP.md; then run migrate and doctor.")
        return
    if args.action.startswith("db-"):
        data = os.environ.get("DEVTRACE_PGDATA")
        if not data or not (Path(data) / "PG_VERSION").is_file():
            raise RuntimeError("Set DEVTRACE_PGDATA to an initialized development cluster (initdb --auth-host=scram-sha-256 --pwprompt). Never use a production cluster.")
        port = int(os.environ.get("DEVTRACE_PGPORT", "55432"))
        if not 1024 <= port <= 65535:
            raise RuntimeError("DEVTRACE_PGPORT must be between 1024 and 65535.")
        command = [require("pg_ctl"), "-D", str(Path(data).resolve()), "-w"]
        command += ["-l", str(Path(data).resolve() / "server.log"), "-o", f"-h 127.0.0.1 -p {port}", "start"] if args.action == "db-start" else ["-m", "fast", "stop"]
        run(command)
        return
    if not PYTHON.is_file():
        raise RuntimeError("Backend environment is missing. Run the setup command first.")
    if args.action == "doctor":
        prerequisites()
        run([PYTHON, "-m", "app.diagnostics"])
        cert = Path(os.environ.get("DEVTRACE_TLS_CERT", ROOT / ".local/tls/localhost.pem"))
        key = Path(os.environ.get("DEVTRACE_TLS_KEY", ROOT / ".local/tls/localhost-key.pem"))
        if not cert.is_file() or not key.is_file():
            raise RuntimeError("Local HTTPS certificate/key missing. Follow the mkcert steps in docs/LOCAL_SETUP.md.")
        if not (ROOT / "frontend/node_modules/.bin/vite").exists():
            raise RuntimeError("Frontend dependencies missing. Run setup.")
        print("Native preflight passed. A configured AI provider still needs a live smoke test.")
    elif args.action == "migrate":
        run([PYTHON, "-m", "alembic", "-c", "backend/alembic.ini", "upgrade", "head"])
    elif args.action == "frontend":
        run([require("npm.cmd" if os.name == "nt" else "npm"), "run", "dev"], ROOT / "frontend")
    else:
        run([PYTHON, "-m", "app.diagnostics"])
        run([PYTHON, "-m", "app.workers"] if args.action == "worker" else
            [PYTHON, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--no-proxy-headers"])


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError) as exc:
        print(f"DevTrace: {exc}", file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        sys.exit(130)
