#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
CLASS_DIR="$SCRIPT_DIR/target/java8-classes"
WEB_DIR="$ROOT_DIR/artifacts/ncgtc-scheme-configurator/public"
APP_PORT="${PORT:-8080}"

bash "$SCRIPT_DIR/build.sh"
exec java -cp "$CLASS_DIR" in.ncgtc.localapi.NcgtcLocalApiApplication "$APP_PORT" "$WEB_DIR"
