#!/usr/bin/env bash
# Build from a tagged checkout, including when invoked outside GitHub Actions.
set -euo pipefail

target=${1:?usage: build-native.sh target path-to-lnd [output-directory]}
source_dir=$(cd "${2:?missing lnd checkout}" && pwd)
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "${3:-dist}"
out=$(cd "${3:-dist}" && pwd)
case "$target" in
  android|linux|windows|ios|macos) goal="$target-cgo"; folder=$target; asset=$target ;;
  macos-shared) goal=macos-cgo-shared; folder=macos; asset=macos-dylib ;;
  *) echo "Unsupported target $target" >&2; exit 1 ;;
esac

node "$root/scripts/lnd-source.cjs" "$source_dir"
tag=$(sed -n 's/^tag=//p' "$root/lnd-source.properties")
ref=$(git -C "$source_dir" rev-parse HEAD)
export LC_ALL=C TZ=UTC ZERO_AR_DATE=1
export SOURCE_DATE_EPOCH=$(git -C "$source_dir" show -s --format=%ct HEAD)
export GOTOOLCHAIN="go$(awk '$1=="go" {print $2}' "$source_dir/go.mod")"
# Use runner storage on Linux. Keep the short paths required by the Apple builds.
scratch=/tmp
if [[ $(uname -s) == Linux ]]; then
  scratch=${RUNNER_TEMP:-/tmp}
fi
work=$(mktemp -d "$scratch/turbo-lnd.XXXXXXXX")
trap 'rm -rf "$work"' EXIT

# Use the fork's checked-in lnrpc stubs. Regenerating those in place would
# make go build record local edits to the source of a release.
cd "$source_dir"
eval "$(bash lnrpc/read_tool_versions.sh)"
export GOBIN="$work/bin"
export PATH="$GOBIN:$PATH"
go install "github.com/hsjoberg/falafel@$FALAFEL_VERSION"
go install "golang.org/x/tools/cmd/goimports@$GOIMPORTS_VERSION"
export FALAFEL_VERSION GOIMPORTS_VERSION
export LND_BUILD_FLAGS="-trimpath -buildvcs=true"
gobuild="go build"
if [[ $target == android ]]; then
  gobuild="bash \"$root/scripts/build-android-abi.sh\""
fi
if [[ $target == windows ]]; then
  export CGO_LDFLAGS="-Wl,--no-insert-timestamp"
fi

build() (
  local dir="$work/$1"
  # A new checkout also excludes ignored files from previous local builds.
  git clone --quiet --no-local --depth=1 --branch "$tag" "$source_dir" "$dir"
  cd "$dir"
  node "$root/scripts/lnd-source.cjs" "$dir"
  # Separate caches prevent a second build from reusing the first's objects.
  export GOCACHE="$work/cache-$1"
  (
    cd mobile
    SUBSERVER_PREFIX=1 bash -e ./gen_bindings.sh "$FALAFEL_VERSION"
    perl -pi -e 's/^package lndmobile$/package main/' ./*_generated.go
  )
  node "$root/scripts/lnd-source.cjs" "$dir"
  make -o mobile-rpc -o mobile-cgo-mode "$goal" "COMMIT=$ref" \
    "GOBUILD=$gobuild $LND_BUILD_FLAGS" WINDOWS_CGO_CC=x86_64-w64-mingw32-gcc
  node "$root/scripts/lnd-source.cjs" "$dir"

  cd "mobile/build/cgo/$folder"
  if [[ $target == ios ]]; then
    plist=Lndmobile.xcframework/Info.plist
    node "$root/scripts/normalize-xcframework.cjs" "$plist"
    cp "$plist" "$work/$1.plist"
  fi
  # ZIP stores local times. Fix timestamps, file order, modes and extra fields.
  find . -type f -exec chmod 644 {} + -exec touch -t 200001010000 {} +
  find . -type f -print | sort | zip -Xq "$work/$1.zip" -@
  node "$root/scripts/native-metadata.cjs" "$target" "$work/$1.json" "$work/$1.zip"
)

build first
# Only the normalized archive and its build record are needed for comparison.
rm -rf "$work/first" "$work/cache-first"
build second
if ! diff -u "$work/first.json" "$work/second.json"; then
  if [[ $target == ios ]]; then
    diff -u "$work/first.plist" "$work/second.plist"
  fi
  exit 1
fi
cmp "$work/first.zip" "$work/second.zip"
cp "$work/first.zip" "$out/liblnd-$asset.zip"
cp "$work/first.json" "$out/liblnd-$asset.json"
