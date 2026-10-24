#!/usr/bin/env sh
# Run the dogfood first pass against the current working directory (the app repo)
# from any checkout of AgentShipMCP. Builds the checkout if dist/dogfood/cli.js is missing.
set -eu
REPO_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if [ ! -f "$REPO_DIR/dist/dogfood/cli.js" ]; then
  echo "Building AgentShipMCP in $REPO_DIR (one time)..." >&2
  (cd "$REPO_DIR" && npm run build >/dev/null)
fi
APP_ROOT="${AGENTSHIP_PROJECT_ROOT:-$PWD}"
AGENTSHIP_PROJECT_ROOT="$APP_ROOT" exec node "$REPO_DIR/dist/dogfood/cli.js" "$@"
