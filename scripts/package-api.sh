#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
OUTPUT=$(realpath -m "${1:?Usage: bash scripts/package-api.sh OUTPUT.zip}")
cd "$ROOT/server/api"
test -d node_modules
test -s rds-ca.pem
for module in *.mjs; do node --check "$module"; done
# A fresh archive prevents obsolete modules or partial previous builds from surviving.
rm -f "$OUTPUT"
zip -qr "$OUTPUT" ./*.mjs package.json terms-prelaunch.json migrations rds-ca.pem node_modules
node "$ROOT/scripts/verify-api-artifact.mjs" "$OUTPUT"
