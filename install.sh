#!/usr/bin/env bash
# AudioLens Web — setup script (idempotent). Standalone service, no AI-host dependency.
#   ./install.sh            # build client bundle if needed
#   ./install.sh --start …  # build + start service (args passed to serve.mjs)
#   ./install.sh --stop     # stop running service
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
    for c in /mnt/workspace/.local/share/fnm/node-versions/*/installation/bin/node; do
        [[ -x "$c" ]] && NODE_BIN="$c" && break
    done
fi
[[ -z "$NODE_BIN" ]] && echo "node not found" && exit 1

if [[ "${1:-}" == "--stop" ]]; then
    pkill -f 'audiolens-web/lib/serve.mjs' 2>/dev/null || true
    echo "stopped"
    exit 0
fi

if [[ ! -f lib/client.js || -n "$(find src -newer lib/client.js -name '*.ts' -print -quit 2>/dev/null)" ]]; then
    echo "building client bundle..."
    [[ -d node_modules/esbuild ]] || "$NODE_BIN" "$(dirname "$NODE_BIN")/npm" install --no-audit --no-fund
    "$NODE_BIN" scripts/build-client.mjs
fi
echo "ready. usage:"
echo "  node lib/serve.mjs [audio-file|dir] [--root DIR] [--free] [--host IP] [--port N] [--no-open]"

if [[ "${1:-}" == "--start" ]]; then
    shift
    setsid nohup "$NODE_BIN" lib/serve.mjs "$@" > /tmp/audiolens-web.log 2>&1 < /dev/null &
    sleep 1
    cat /tmp/audiolens-web.log
fi
