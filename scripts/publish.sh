#!/bin/sh
# Rebuilds everything and refreshes the ready-made files in download/.
set -e
cd "$(dirname "$0")/.."
./scripts/build.sh
rm -rf download && mkdir download
cp dist/TabRay-windows-amd64.zip dist/TabRay-darwin-arm64.zip dist/TabRay-darwin-amd64.zip dist/TabRay-linux-amd64.zip dist/TabRay-linux-arm64.zip download/
cp dist/TabRay-extension-*.zip download/TabRay-extension.zip
cp packaging/get.sh download/get.sh
# Windows: the helper is its own installer (double-click = install)
(cd host && CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o ../download/TabRay-Setup-windows-x64.exe .)
ls -la download
