#!/usr/bin/env bash
# LND's android-cgo target invokes GOBUILD once per ABI. Release the compiled
# objects before starting the next ABI, keeping the downloaded Go modules.
set -euo pipefail

cache=$(mktemp -d "${GOCACHE:?}.abi.XXXXXXXX")
trap 'rm -rf "$cache"' EXIT
GOCACHE="$cache" go build "$@"
