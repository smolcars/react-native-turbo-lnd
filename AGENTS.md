# Working on Turbo LND

`react-native-turbo-lnd` embeds LND in the app process. This repository owns the
bindings, platform integration and native release packaging. The Go daemon and
its exported C API live in the [LND fork](https://github.com/hsjoberg/lnd).
See the [README](README.md) for platform setup, [package.json](package.json)
for public entry points and workspaces, and [CONTRIBUTING.md](CONTRIBUTING.md)
for the development workflow.

## Trace an RPC

For React Native's New Architecture, follow `getInfo` from the typed protobuf-es
wrapper in `src/index.ts` through `src/core/NativeTurboLnd.ts` to
`cpp/TurboLndModule.cpp`. The `/core` API carries base64-encoded protobufs.
The C++ module decodes the bytes and calls the falafel-generated C API in `liblnd`.

- Unary calls return promises. Server streams such as `subscribeInvoices` return
  an unsubscribe function. Bidirectional streams such as `channelAcceptor`
  expose `send` and `close`. Check error handling and callback cleanup in
  `cpp/utils/` when changing stream lifetimes.
- Electrobun routes view calls over RPC to the Bun main process. See
  `src/electrobun/backend/` and `electrobun-napi-addon/src/`. Node-API is the
  default driver. `TURBOLND_ELECTROBUN_BACKEND=bunffi` selects the experimental one.
- The `/mock` entry point uses the same typed wrappers. Add mock behavior in
  `src/mocks/` and cover it in `tests/`.

## Where to make changes

| Change | Start here |
| --- | --- |
| LND version or protobuf fields | Update the fork pin in [lnd-source.properties](lnd-source.properties). `bun run sync-lnd` replaces `proto/` from the fork's `lnrpc/` and regenerates bindings. |
| RPC selection, naming or C++ dispatch | [gen_bindings.sh](protoc-generator/gen_bindings.sh) selects input files. [protoc-gen-cpp-functions.ts](protoc-generator/protoc-gen-cpp-functions.ts) emits the methods. |
| Typed wrappers or Electrobun RPC glue | Edit the corresponding `*-template.ts` in `protoc-generator/`. |
| Native ABI | Match `cpp/liblnd/` (Android) and `cpp/liblnd_windows/` to the same LND revision. Check [Node-API types](electrobun-napi-addon/src/liblnd_types.h) and [Bun FFI layouts](src/electrobun/backend/bunffi-driver.ts) when changing callbacks. |

Edit the generator first. Hand edits to generated files disappear on the next build.

- `bun run generate-bindings` writes `cpp/TurboLndModule.{h,cpp}`, `src/index.ts`,
  `src/mock.ts` and four files in `src/electrobun/` (`bun.ts`, `view.ts`,
  `view-core.ts`, `rpc-schema.ts`). It also creates the ignored `src/core/` and `src/proto/`.
- `bun run generate-codegen-specs` reads the generated native spec and writes
  the tracked Windows JSI header in `cpp/windows-jsi/` and ignored files in `cpp/build/`.
- Commit tracked outputs with their inputs. Refresh the native headers and
  binaries separately when upgrading LND. `sync-lnd` only handles protos and bindings.

## Develop and verify

Run commands from the repository root. Use Bun, the Node version in [.nvmrc](.nvmrc),
`protoc` and a POSIX shell. The [Nix shell](flake.nix) provides the CI toolchain.
On Windows, put MSYS2 `sh` on PATH. Set `MSYS2_SH` for `sync-lnd` if needed.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run generate-bindings
bun run generate-codegen-specs
```

The generation steps populate missing files on a fresh checkout. For a full
build, `bun run build` runs both steps and then Bob to package the library.

- Run `bun run test`, `bun run typecheck` and `bun run lint` for code changes.
  Use `bun test ./tests/release.test.ts` for a focused release check.
- For native changes, exercise the affected platform with matching libraries.
  On Windows, place the matching DLL at `windows/liblnd.dll`, start Metro with
  `bun run example start` and run `bun run example windows` in another terminal.
  See the [React Native](example/README.md) and [Electrobun](example-electrobun/README.md)
  examples for platform setup. Prefer mocks or an isolated regtest node for tests.
- Inspect `git status --short` before and after generation. Preserve unrelated
  edits and local binaries. `bun run build-napi-prebuild` replaces the current
  platform's tracked [Node-API prebuild](native/napi/README.md).

## Native releases

To investigate a shipped binary, start with the Turbo LND version in the app's
lockfile. In `artifacts.json`, `revision` identifies the Turbo LND build checkout
and `lnd.ref` identifies the Go fork commit. For older manifests with only
archive hashes, consult the [historical tags](REPRODUCIBLE_BUILDS.md#earlier-releases).

- Use the exact repository, tag and commit in `lnd-source.properties`.
  `bun run sync-lnd` manages `.cache/lnd-sync`. To reuse a clean tagged checkout,
  run `bun run sync-lnd ../lnd`. [CI](.github/workflows/validate.yml) checks for
  unexpected files or changes after sync.
- Merge upstream releases into `cgo` and backport fixes to the relevant
  maintenance branch. Never rebase or force-push published branches. Keep
  published release tags permanently at their original commits.
- Follow [REPRODUCIBLE_BUILDS.md](REPRODUCIBLE_BUILDS.md) for native builds.
  [build-native.sh](scripts/build-native.sh) builds each target twice with
  separate Go build caches. Both the ZIPs and metadata must match byte for byte.
  [write-artifacts-manifest.cjs](scripts/write-artifacts-manifest.cjs) checks the
  archives against their build records. In a published package, [fetch-lnd.js](fetch-lnd.js)
  verifies downloads against `artifacts.json`.
- The [Release workflow](.github/workflows/release.yml) runs manually from
  `master`. Explicitly select `dry_run` for a rehearsal. It defaults to **false**.
  Blixt handles APK and AAB builds and local signing separately.
