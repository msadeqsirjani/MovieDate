#!/usr/bin/env bash
# Start MovieDate from one terminal.
#   ./run.sh        dev mode: Rust server + Vite hot reload  -> http://127.0.0.1:5173
#   ./run.sh prod   production build served by the Rust server -> http://127.0.0.1:8080
# Ctrl+C stops everything this script started.
set -eo pipefail
cd "$(dirname "$0")"

MODE="${1:-dev}"
API_PORT=8080
UI_PORT=5173

[ -f "$HOME/.cargo/env" ] && source "$HOME/.cargo/env"
if ! command -v cargo >/dev/null; then
  echo "Rust is not installed. Install it once, then rerun this script:"
  echo "  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
  exit 1
fi
if ! command -v npm >/dev/null; then
  echo "Node.js and npm are required: https://nodejs.org"
  exit 1
fi

free_port() {
  local port=$1 pids
  pids=$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)
  [ -z "$pids" ] && return 0
  echo "Port $port is in use by: $(ps -o comm= -p $pids | xargs basename | tr '\n' ' ')"
  read -r -p "Stop it and continue? [y/N] " answer
  if [[ $answer =~ ^[Yy]$ ]]; then
    kill $pids
    sleep 1
  else
    exit 1
  fi
}

[ -d frontend/node_modules ] || npm --prefix frontend ci

case "$MODE" in
  prod)
    free_port "$API_PORT"
    npm --prefix frontend run build
    echo "Starting MovieDate on http://127.0.0.1:$API_PORT"
    exec cargo run --release -p moviedate
    ;;
  dev)
    free_port "$API_PORT"
    free_port "$UI_PORT"
    # The server embeds frontend/dist at compile time, so it must exist.
    [ -f frontend/dist/index.html ] || npm --prefix frontend run build

    pids=()
    cleanup() {
      trap - INT TERM EXIT
      echo
      echo "Stopping MovieDate…"
      for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
      wait 2>/dev/null || true
    }
    trap cleanup INT TERM EXIT

    MOVIEDATE_EXTRA_ORIGINS="http://127.0.0.1:$UI_PORT" cargo run -p moviedate &
    pids+=($!)

    echo "Waiting for the server (first compile can take a few minutes)…"
    until curl -sf "http://127.0.0.1:$API_PORT/api/v1/health" >/dev/null; do
      kill -0 "${pids[0]}" 2>/dev/null || { echo "Server failed to start."; exit 1; }
      sleep 1
    done

    npm --prefix frontend run dev -- --port "$UI_PORT" --strictPort &
    pids+=($!)

    echo
    echo "MovieDate is running: http://127.0.0.1:$UI_PORT   (Ctrl+C to stop)"
    while kill -0 "${pids[0]}" 2>/dev/null && kill -0 "${pids[1]}" 2>/dev/null; do
      sleep 1
    done
    echo "A process exited; shutting down."
    ;;
  *)
    echo "Usage: ./run.sh [dev|prod]"
    exit 1
    ;;
esac
