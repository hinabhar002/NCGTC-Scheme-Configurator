#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
API_DIR="$ROOT_DIR/artifacts/api-server"
APP_PORT="${PORT:-8080}"

for command_name in java javac; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Missing Java JDK command: $command_name. Install a Java 8 JDK and see LOCAL_SETUP.md." >&2
    exit 1
  fi
done

JAVA_VERSION="$(java -version 2>&1 | awk -F '"' '/version/ { print $2; exit }')"
JAVA_MAJOR="${JAVA_VERSION%%.*}"
if [[ "$JAVA_MAJOR" == "1" ]]; then
  JAVA_MAJOR="$(printf '%s' "$JAVA_VERSION" | cut -d. -f2)"
fi
if [[ -z "$JAVA_MAJOR" || "$JAVA_MAJOR" -lt 8 ]]; then
  echo "Java 8 or newer is required. Found: ${JAVA_VERSION:-unknown}" >&2
  exit 1
fi

PORT="$APP_PORT" bash "$API_DIR/run-server.sh"
