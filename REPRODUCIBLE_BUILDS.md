# Reproducing native releases

Start from the Turbo LND version in the app’s lockfile. A checkout of the latest LND branch can produce different bindings and native code. The npm package includes `artifacts.json`. New releases also include `lnd-source.properties` and attach the manifest to the GitHub release.

## Build the libraries

Use Linux x86-64 with Nix and flakes enabled for Android, Linux or Windows. Apple targets need macOS with Xcode. Use the committed `flake.lock`. The first run downloads the tools, Go modules and Android SDK.

From a clean checkout of this project, run the following commands in Bash. Use a fresh destination for the LND clone.

```bash
set -euo pipefail
source lnd-source.properties
git clone --branch "$tag" --depth 1 "https://github.com/$repository.git" .cache/lnd-cgo
nix develop --command bash scripts/build-native.sh android .cache/lnd-cgo dist
```

The target can also be `linux`, `windows`, `ios`, `macos` or `macos-shared`. Use the same target and source revision as the release you want to check.

The script checks that HEAD and the tag both resolve to the full pinned commit. It builds twice in independent directories with fresh Go build caches and compares both the native metadata and normalized ZIPs. It generates mobile bindings from the fork’s committed RPCs. Changes to tracked files or untracked source files stop the build. Generated Go files live in ignored paths and have separate hashes.

On Linux, the script uses `RUNNER_TEMP` for its working directories, falling back to `/tmp`. To use another volume, set `RUNNER_TEMP` to an absolute path before entering the Nix shell. The script keeps the first ZIP and metadata, then removes the first checkout and build cache before rebuilding. Android discards compiled objects after each ABI and reuses downloaded Go modules. The three Ubuntu native builds run one at a time on the shared host.

Go uses the version declared by the fork’s `go.mod`. Its linker receives the full source SHA in `build.Commit`, independent of which other tags are present. The script verifies the Go revision, clean VCS flag and path trimming in each supported shared library.

The release workflow queues the iOS and static macOS builds on the shared Mac mini. The macOS dylib can build alongside them. In the Nix shell, each `xcodebuild -create-xcframework` invocation has a two-minute limit. If Xcode stalls, the job fails before uploading an artifact. This limit applies only to packaging and leaves the Go builds and example apps unaffected.

For iOS, the script sorts the XCFramework’s `AvailableLibraries` by `LibraryIdentifier` and each `SupportedArchitectures` list before hashing and packaging. The entire `Info.plist` remains in the comparison. If the build records differ, the log shows the changed hashes and any differences in the normalized iOS plist.

For `macos-shared`, the script uses `lipo` to extract the `arm64` and `x86_64` slices of `liblnd.dylib` into a temporary directory. It checks each slice separately and requires matching Go build tags. Static Apple archives are checked through their file hashes.

## Check a result

Get `artifacts.json` from the matching npm package or release. On Linux, compare the Android archive with the manifest before extracting it.

```bash
node -e 'const fs = require("node:fs"), c = require("node:crypto");
const want = require("./artifacts.json").assets["liblnd-android.zip"];
const got = "sha256:" + c.createHash("sha256").update(fs.readFileSync("dist/liblnd-android.zip")).digest("hex");
if (got !== want) throw Error("Archive mismatch");
console.log(got)'
unzip -p dist/liblnd-android.zip arm64-v8a/liblnd.so > dist/liblnd.so
nix develop --command go version -m dist/liblnd.so
```

The manifest's `revision` identifies the Turbo LND checkout used for the build, before the release version bump. `lnd.ref` identifies the fork. `assets` maps archive names to SHA-256 digests. `builds.android.files` contains the pre-packaging hashes for all four ABIs. The adjacent `liblnd-android.json` records the tool versions, generated files, build tags and flags. Android may strip a library during packaging. Compare the extracted APK entry to the corresponding stripped file with the app’s NDK.

## Maintaining the fork

1. Merge each upstream LND release into `cgo`. Create a maintenance branch such as `cgo-0.22` at the reviewed commit and backport fixes there. Never rebase or force-push published branches.
2. Sign an annotated tag for every distinct source revision used in a release. For example, after `cgo-v0.22.0-beta-r1` use `cgo-v0.22.0-beta-r2` for the next fork fix on that upstream version. Keep old tags permanent. Verify signatures against a maintainer key you trust with `git tag -v <tag>`.
3. Record both the full SHA and the tag in `lnd-source.properties`. Run `bun install --frozen-lockfile --ignore-scripts` and `bun run sync-lnd`. Review and commit the updated source, native headers and generated bindings together. A release build must use a fresh tagged checkout.
4. Verify existing release tags on the fork and check that every released SHA still has a public reference. Publish the archive and its matching manifest together.

## Earlier releases

These annotated tags preserve the historical Turbo LND source pins. Their build workflows predate the new checks. Adding a tag changes what `git describe` returns. When investigating an old binary, read its original linker flags with `go version -m` and use the original release tooling.

| Turbo LND | Tag in [hsjoberg/lnd](https://github.com/hsjoberg/lnd/tags) | Commit |
| --- | --- | --- |
| v0.0.13 | [`cgo-v0.20.1-beta-r1`](https://github.com/hsjoberg/lnd/tree/cgo-v0.20.1-beta-r1) | `37c73db52` |
| v0.0.14 | [`cgo-v0.20.1-beta-r2`](https://github.com/hsjoberg/lnd/tree/cgo-v0.20.1-beta-r2) | `5802da9dd` |
| v0.0.15 through v0.0.18 | [`cgo-v0.20.1-beta-r3`](https://github.com/hsjoberg/lnd/tree/cgo-v0.20.1-beta-r3) | `6fc085be1` |
| v0.0.19 and v0.0.20 | [`cgo-v0.20.1-beta-r4`](https://github.com/hsjoberg/lnd/tree/cgo-v0.20.1-beta-r4) | `7946c5f86` |
| v0.0.21 | [`cgo-v0.21.0-beta-r1`](https://github.com/hsjoberg/lnd/tree/cgo-v0.21.0-beta-r1) | `167f679c1` |
| v0.0.22 | [`cgo-v0.21.1-beta-r1`](https://github.com/hsjoberg/lnd/tree/cgo-v0.21.1-beta-r1) | `ae185f27e` |
| v0.0.23 | [`cgo-v0.21.2-beta-r1`](https://github.com/hsjoberg/lnd/tree/cgo-v0.21.2-beta-r1) | `3a70753a4` |
| 0.22 upgrade | [`cgo-v0.22.0-beta-r1`](https://github.com/hsjoberg/lnd/tree/cgo-v0.22.0-beta-r1) | `83c0fc0d2` |
