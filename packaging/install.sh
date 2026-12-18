#!/bin/sh
# Installs the TabRay helper for the current user (no sudo needed).
cd "$(dirname "$0")" || exit 1
chmod +x ./tabray-host
if [ "$(uname)" = "Darwin" ]; then xattr -dr com.apple.quarantine . 2>/dev/null; fi
exec ./tabray-host install "$@"
