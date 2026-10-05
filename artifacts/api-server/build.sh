#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
SOURCE="$SCRIPT_DIR/src/main/java/in/ncgtc/localapi/NcgtcLocalApiApplication.java"
CLASS_DIR="$SCRIPT_DIR/target/java8-classes"
mkdir -p "$CLASS_DIR"
javac -source 1.8 -target 1.8 -d "$CLASS_DIR" "$SOURCE"
echo "Compiled Java 8-compatible classes into $CLASS_DIR"
