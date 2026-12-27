#!/usr/bin/env bash
# AgriConnect v2: installs fresh packages, runs the app, and deletes the packages when it closes.
# Works from anywhere:  bash setup.sh
# Stop with Ctrl+C or by closing the terminal. No packages or download cache stay on the computer.
# backend/data (your database and uploads) is never deleted.
set -uo pipefail

NAME="AgriConnect v2"; SLUG="agriconnect"; API_PORT=8001; WEB_PORT=5174
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" || exit 1
BACKEND="$ROOT/backend"; FRONTEND="$ROOT/frontend"
PY="${PYTHON:-python3}"
TMP="$ROOT/.setup-tmp"            # downloads go here, not to the pip and npm caches in your home folder
API_PID=""; WEB_PID=""

CYAN=$'\033[0;36m'; GREEN=$'\033[0;32m'; YELLOW=$'\033[1;33m'; RED=$'\033[0;31m'; BOLD=$'\033[1m'; RESET=$'\033[0m'
say()  { echo "${CYAN}${BOLD}$*${RESET}"; }
ok()   { echo "${GREEN}✔ $*${RESET}"; }
warn() { echo "${YELLOW}$*${RESET}"; }
die()  { echo "${RED}✗ $*${RESET}" >&2; exit 1; }
port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

echo "${BOLD}$NAME${RESET}"
echo "$ROOT"
echo

# ── Checks. Nothing has been installed or removed yet. ─────
[ -f "$BACKEND/requirements.txt" ] && [ -f "$FRONTEND/package-lock.json" ] || die "backend/ or frontend/ is missing next to this script."
command -v "$PY" >/dev/null || die "Python 3.11 or newer is needed: sudo apt install python3 python3-venv"
"$PY" -c 'import sys; sys.exit(sys.version_info < (3, 11))' || die "Python 3.11 or newer is needed. Found: $("$PY" --version 2>&1)"
command -v npm >/dev/null || die "Node.js 20 or newer is needed: https://nodejs.org"
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || die "Node.js 20 or newer is needed. Found: $(node --version)"

# A second copy must not delete packages that the first copy is using.
exec 9>"${XDG_RUNTIME_DIR:-/tmp}/$SLUG-v2.lock"
flock -n 9 || die "$NAME is already running in another terminal."
for port in "$API_PORT" "$WEB_PORT"; do
  if port_open "$port"; then die "Port $port is in use. Stop the other program first."; fi
done

# ── Stop and clean up ──────────────────────────────────────
stop_app() {
  local pid
  for pid in $API_PID $WEB_PID; do kill -TERM "$pid" 2>/dev/null; done
  for _ in $(seq 50); do
    { [ -n "$API_PID" ] && kill -0 "$API_PID" 2>/dev/null; } || { [ -n "$WEB_PID" ] && kill -0 "$WEB_PID" 2>/dev/null; } || break
    sleep .1
  done
  for pid in $API_PID $WEB_PID; do kill -KILL "$pid" 2>/dev/null; done
  wait 2>/dev/null
}

remove_packages() {
  rm -rf -- "${TMP:?}" "${BACKEND:?}/.venv" "${BACKEND:?}/.pytest_cache" "${FRONTEND:?}/node_modules"
  find "${BACKEND:?}" -path "$BACKEND/data" -prune -o -type d -name __pycache__ -prune -exec rm -rf -- {} + 2>/dev/null
}

# Fold SQLite's side file (.db-wal) into the .db file, so the database is complete in one file.
save_database() {
  timeout 20 "$PY" - "$BACKEND/data" <<'PYTHON' 2>/dev/null
import pathlib, sqlite3, sys
for f in pathlib.Path(sys.argv[1]).glob("*.db"):
    db = sqlite3.connect(f, timeout=5)
    db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    db.close()
PYTHON
}

# Every way out after this point ends here: Ctrl+C, closed terminal, failed install, crash.
finish() {
  trap '' INT TERM HUP PIPE        # finish even if the terminal is gone or Ctrl+C is pressed again
  { echo; warn "Stopping $NAME and deleting packages..."; } 2>/dev/null
  stop_app
  save_database
  remove_packages
  if [ -e "$BACKEND/.venv" ] || [ -e "$FRONTEND/node_modules" ] || [ -e "$TMP" ]; then
    { warn "Some package files could not be deleted. The next start will remove them."; } 2>/dev/null
  else
    { ok "Packages and download cache deleted. Database saved in backend/data."; } 2>/dev/null
  fi
  exit "$1"
}
fail() { echo "${RED}✗ $*${RESET}" >&2; finish 1; }
trap 'finish 0' INT TERM HUP

# ── Fresh install, every time ──────────────────────────────
remove_packages                    # leftovers from a power cut or an older script
mkdir -p "$TMP" || die "Cannot write to $ROOT"

say "Installing backend packages..."
"$PY" -m venv "$BACKEND/.venv" || fail "Could not create the Python environment. Try: sudo apt install python3-venv"
TMPDIR="$TMP" "$BACKEND/.venv/bin/python" -m pip install --quiet --no-cache-dir --disable-pip-version-check -r "$BACKEND/requirements.txt" \
  || fail "Backend packages did not install. Check the internet connection and run this again."
ok "Backend ready"

say "Installing frontend packages..."
(cd "$FRONTEND" && TMPDIR="$TMP" npm ci --cache "$TMP/npm" --no-audit --no-fund --no-update-notifier --loglevel=error) \
  || fail "Frontend packages did not install. Check the internet connection and run this again."
rm -rf -- "${TMP:?}"
ok "Frontend ready"

# ── Run ────────────────────────────────────────────────────
say "Starting..."
(cd "$BACKEND" && exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$API_PORT" --timeout-graceful-shutdown 3) 9>&- &
API_PID=$!
(cd "$FRONTEND" && exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$WEB_PORT" --strictPort) 9>&- &
WEB_PID=$!

for _ in $(seq 60); do
  kill -0 "$API_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null || break
  if port_open "$API_PORT" && port_open "$WEB_PORT"; then
    echo
    ok "$NAME is running: http://127.0.0.1:$WEB_PORT"
    echo "  API docs: http://127.0.0.1:$API_PORT/api/v1/docs"
    echo "  Ctrl+C stops the app and deletes the packages."
    command -v xdg-open >/dev/null && { xdg-open "http://127.0.0.1:$WEB_PORT" >/dev/null 2>&1 9>&- & disown; }
    break
  fi
  sleep .5
done

# Reached only if one half stops by itself.
wait -n "$API_PID" "$WEB_PID"
fail "The app stopped by itself. The error is above."
