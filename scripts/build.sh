#!/bin/sh
# Builds dist/TabRay-<os>-<arch>.zip (helper + installer + extension) for every platform.
set -e
cd "$(dirname "$0")/.."
ROOT=$(pwd)
VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' extension/manifest.json | head -1)
rm -rf dist && mkdir -p dist
for target in windows/amd64 windows/arm64 darwin/amd64 darwin/arm64 linux/amd64 linux/arm64; do
  os=${target%/*}; arch=${target#*/}
  name="TabRay-$os-$arch"
  out="dist/$name"
  mkdir -p "$out"
  ext=""; [ "$os" = windows ] && ext=".exe"
  (cd host && CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -ldflags "-s -w" -o "$ROOT/$out/tabray-host$ext" .)
  cp -r extension "$out/extension"
  cp README.md LICENSE "$out/"
  if [ "$os" = windows ]; then cp packaging/*.bat "$out/"; else cp packaging/*.sh "$out/"; fi
  (cd dist && zip -qr "$name.zip" "$name" && rm -rf "$name")
  echo "built dist/$name.zip"
done
(cd extension && zip -qr "../dist/TabRay-extension-$VERSION.zip" .)
