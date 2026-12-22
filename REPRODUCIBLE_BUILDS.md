# Reproducing native releases

Start from the Turbo LND version in the app’s lockfile. A checkout of the latest LND branch can produce different bindings and native code. The npm package includes `artifacts.json`. New releases also include `lnd-source.properties` and attach the manifest to the GitHub release.

## Build the libraries

Use Linux x86-64 with Nix and flakes enabled for Android, Linux or Windows. Apple targets need macOS with Xcode. Use the committed `flake.lock`. The first run downloads the tools, Go modules and Android SDK. Allow room for two Go build caches under the temporary directory.

From a clean checkout of this project, run the following commands in Bash. Use a fresh destination for the LND clone.

```bash
set -euo pipefail
source lnd-source.properties
git clone --branch "$tag" --depth 1 "https://github.com/$repository.git" .cache/lnd-cgo
nix develop --command bash scripts/build-native.sh android .cache/lnd-cgo dist
```

The target can also be `linux`, `windows`, `ios`, `macos` or `macos-shared`. Use the same target and source revision as the release you want to check.

The script checks that HEAD and the tag both resolve to the full pinned commit. It builds twice in independent directories with fresh Go build caches and compares both the native metadata and normalized ZIPs. It generates mobile bindings from the fork’s committed RPCs. Changes to tracked files or untracked source files stop the build. Generated Go files live in ignored paths and have separate hashes.

Go uses the version declared by the fork’s `go.mod`. Its linker receives the full source SHA in `build.Commit`, independent of which other tags are present. The script verifies the Go revision, clean VCS flag and path trimming in each supported shared library. Static Apple archives are checked through their file hashes. The small file under `scripts/go-proxy` is the historical `github.com/breez/lspd` module manifest missing from the public proxy. The existing LND `go.sum` authenticates it. It contains dependency declarations only.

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

1. Rebase development work on `cgo`. Start a maintenance line such as `cgo-0.22` at the reviewed commit. Backport fixes there without rewriting published history.
2. Sign an annotated tag for every distinct source revision used in a release. For example, after `cgo-v0.22.0-beta-r1` use `cgo-v0.22.0-beta-r2` for the next fork fix on that upstream version. Keep old tags permanent. Verify signatures against a maintainer key you trust with `git tag -v <tag>`.
3. Record both the full SHA and the tag in `lnd-source.properties`. Run `bun install --frozen-lockfile --ignore-scripts` and `bun run sync-lnd`. Review and commit the updated source, native headers and generated bindings together. A release build must use a fresh tagged checkout.
4. Before moving `cgo`, verify existing release tags on the fork and check every released SHA still has a public reference. Publish the archive and its matching manifest together.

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

## Blixt Wallet 0.9.0

The [published Android APK](https://github.com/smolcars/blixt-wallet/releases/tag/v0.9.0) records a modified checkout at `f885616e334e29c9b9f39acfd5dda2bf4d16f0eb`. [The recovered source](https://github.com/hsjoberg/lnd/compare/blixt-v0.9.0-base...blixt-v0.9.0-recovered) adds a shutdown defer in `lnd.Main` and handles errors from `LoadConfig` in the mobile bindings. The recovery commit records the changes after the fact. Historical builds must apply its diff on top of the original base so Go records the same VCS state.

To reproduce the packaged arm64 library, use Windows x64, PowerShell 7.3 or later, Git, Go with toolchain downloads enabled, MSYS2 Bash and sed on PATH, protoc 25.2 and Android NDK 28.2.13676358 under `ANDROID_HOME`. Choose a new short directory without spaces.

```powershell
pwsh -NoProfile -File scripts/repro-0.9.0/build.ps1 -OutputDirectory C:\tmp\blixt090
```

The script fetches both tags, checks the recovered tree, builds fresh bindings using the historical falafel module, and runs Go 1.25.3 with the original tags and linker settings. The original binary embedded absolute Windows source paths. A small Go tool wrapper maps checkout, compiler and module paths during compilation. No changes are made to the compiled library except the standard NDK strip step. The expected SHA-256 of `lib/arm64-v8a/liblnd.so` in the APK is `017fe449465e9d09e11de848ba8d59ed7a9da440c2f71b5cb9333fbf4348cfa7`.

The historical recipe is specific to [Blixt issue #1510](https://github.com/smolcars/blixt-wallet/issues/1510#issuecomment-7906038752). Future releases should build only the clean tagged source.
