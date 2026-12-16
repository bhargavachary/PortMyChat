#!/usr/bin/env bash
# Builds dist/PortMyChat-<version>.zip for the Chrome Web Store (runtime files only).
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/check.mjs
npm test --silent
VERSION=$(node -p "require('./manifest.json').version")
mkdir -p dist
OUT="dist/PortMyChat-${VERSION}.zip"
rm -f "$OUT"
zip -qr "$OUT" manifest.json LICENSE icons src -x '*.DS_Store'
echo "✓ $OUT ($(du -h "$OUT" | cut -f1))"
