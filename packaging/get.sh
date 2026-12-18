#!/bin/sh
# One-line installer for macOS and Linux:
#   curl -fsSL https://github.com/naykony/TabRay/raw/main/download/get.sh | sh
# Downloads the TabRay helper for this machine and installs it for the current user.
set -e
BASE="${TABRAY_BASE:-https://github.com/naykony/TabRay/raw/main/download}"
case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) echo "TabRay: unsupported system $(uname -s)"; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) arch=amd64 ;;
  arm64|aarch64) arch=arm64 ;;
  *) echo "TabRay: unsupported CPU $(uname -m)"; exit 1 ;;
esac
name="TabRay-$os-$arch"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
echo "Downloading $name.zip ..."
curl -fL --progress-bar -o "$tmp/t.zip" "$BASE/$name.zip"
if command -v unzip >/dev/null 2>&1; then
  unzip -q "$tmp/t.zip" -d "$tmp"
else
  python3 -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$tmp/t.zip" "$tmp"
fi
chmod +x "$tmp/$name/tabray-host"
if [ "$os" = darwin ]; then xattr -dr com.apple.quarantine "$tmp/$name" 2>/dev/null || true; fi
"$tmp/$name/tabray-host" install
