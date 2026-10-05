#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$ROOT_DIR/artifacts/ncgtc-scheme-configurator"
API_DIR="$ROOT_DIR/artifacts/api-server"
APP_PORT="${PORT:-8080}"

for command_name in java mvn node pnpm; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Missing prerequisite: $command_name. See LOCAL_SETUP.md." >&2
    exit 1
  fi
done

JAVA_VERSION="$(java -version 2>&1 | awk -F '"' '/version/ { print $2; exit }')"
JAVA_MAJOR="${JAVA_VERSION%%.*}"
if [[ "$JAVA_MAJOR" == "1" ]]; then
  JAVA_MAJOR="$(printf '%s' "$JAVA_VERSION" | cut -d. -f2)"
fi
if [[ -z "$JAVA_MAJOR" || "$JAVA_MAJOR" -lt 17 ]]; then
  echo "Java 17 or newer is required. Found: ${JAVA_VERSION:-unknown}" >&2
  exit 1
fi

cd "$ROOT_DIR"
if [[ ! -d "$ROOT_DIR/node_modules" ]]; then
  pnpm install --frozen-lockfile
fi

PORT=5173 BASE_PATH=/ pnpm --filter @workspace/ncgtc-scheme-configurator run build

STATIC_DIR="$API_DIR/src/main/resources/static"
rm -rf "$STATIC_DIR"
mkdir -p "$STATIC_DIR"
cp -R "$FRONTEND_DIR/dist/public/." "$STATIC_DIR/"

mvn -f "$API_DIR/pom.xml" clean package -DskipTests
exec java -jar "$API_DIR/target/ncgtc-local-api.jar" "--server.port=$APP_PORT"
