#!/usr/bin/env bash
# Runs the end-to-end UI test against the real Electron app on a virtual display (Linux/CI).
set -euo pipefail
cd "$(dirname "$0")/.."
export HB_E2E_SCRIPT="$PWD/tests/e2e/electron-e2e.js"
export HB_USER_DATA="$(mktemp -d)"
xvfb-run -a -s "-screen 0 1280x900x24" node_modules/.bin/electron . --no-sandbox 2>&1 | grep -v -E "dbus|GPU|gpu|vaapi|libva|node_bindings"
exit "${PIPESTATUS[0]}"
