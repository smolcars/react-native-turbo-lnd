# Contributing

Contributions are always welcome, no matter how large or small!

## Development workflow

This project is a monorepo managed using [Bun workspaces](https://bun.sh/docs/install/workspaces). It contains the following packages:

- The library package in the root directory.
- An example app in the `example/` directory.
- The code generator package in the `protoc-generator/` directory.

To get started with the project, run `bun install` in the root directory to install the required dependencies for each package:

```sh
bun install
```

Most files are generated using the protoc plugin in the `protoc-generator` folder, and they're tagged with a notice in the top.

In order to generate these files, you need [protoc](https://github.com/protocolbuffers/protobuf/releases/tag/v28.0) installed and in your `PATH`.

Once you have protoc, run `bun run generate-bindings` in the root directory.

### Syncing with lnd

The LND repository, release tag and commit are pinned in
[`lnd-source.properties`](lnd-source.properties). After updating the pin,
run the following command to synchronize the protobufs and generated bindings.

```sh
bun run sync-lnd
```

The command maintains an ignored checkout under `.cache/lnd-sync`. To reuse an
existing checkout, pass its path. It must be clean, with both `HEAD` and the
pinned tag pointing to the expected commit.

```sh
bun run sync-lnd ../lnd
```

On Windows, binding generation runs through MSYS2 and uses
`C:\msys64\usr\bin\sh.exe` by default. Set `MSYS2_SH` if MSYS2 is installed
elsewhere.

CI performs the same synchronization and fails if it changes any tracked file,
so the checked-in protobufs and generated sources cannot silently drift from
the native lnd build.

> Since the project relies on Bun workspaces, use Bun commands for development.

The [example app](/example/) demonstrates usage of the library. You need to run it to test any changes you make.

It is configured to use the local version of the library, so any changes you make to the library's source code will be reflected in the example app.

For generated C++ and TypeScript bindings, edit the source in `protoc-generator/`
and run `bun run generate-bindings` followed by `bun run generate-codegen-specs`.
See [where to make changes](AGENTS.md#where-to-make-changes) for the files each step writes.

You can use various commands from the root directory to work with the project.

To start the packager:

```sh
bun run example start
```

To run the example app on Android:

```sh
bun run example android
```

To run the example app on iOS:

```sh
bun run example ios
```

To confirm that the app is running with the new architecture, you can check the Metro logs for a message like this:

```sh
Running "TurboLndExample" with {"fabric":true,"initialProps":{"concurrentRoot":true},"rootTag":1}
```

Note the `"fabric":true` and `"concurrentRoot":true` properties.

Make sure your code passes TypeScript and ESLint. Run the following to verify:

```sh
bun run typecheck
bun run lint
```

To fix formatting errors, run the following:

```sh
bun run lint --fix
```

Remember to add tests for your change if possible. Run the unit tests by:

### Linting and tests

[ESLint](https://eslint.org/), [Prettier](https://prettier.io/), [TypeScript](https://www.typescriptlang.org/)

We use [TypeScript](https://www.typescriptlang.org/) for type checking, [ESLint](https://eslint.org/) with [Prettier](https://prettier.io/) for linting and formatting the code, and [Jest](https://jestjs.io/) for testing.

Our pre-commit hooks verify that the linter and tests pass when committing.

### Publishing to npm and GitHub Releases

We use [release-it](https://github.com/release-it/release-it) inside GitHub Actions to publish releases.

To publish a new version:

1. Open the `Release` workflow in GitHub Actions on the `master` branch.
2. Choose the semver increment (`patch`, `minor`, or `major`).
3. Optionally run a dry run first.
4. Start the workflow.

The workflow will:

- run validation checks
- bump `package.json`
- create the release commit and `v<version>` tag on the same commit
- publish the package to npm
- create the GitHub Release
- build and attach the native `liblnd` artifacts for Android, iOS, macOS, and Windows

### Scripts

The `package.json` file contains various scripts for common tasks:

- `bun install`: setup project by installing dependencies.
- `bun run typecheck`: type-check files with TypeScript.
- `bun run lint`: lint files with ESLint.
- `bun run test`: run unit tests with Jest.
- `bun run generate-bindings`: Generate C++ and TypeScript bindings for `cpp/`, `src/index.ts`, `src/mock.ts`, `src/core/NativeTurboLnd.ts`, and `src/proto/**`.
- `bun run generate-codegen-specs`: Generate TurboModule codegen specs
- `bun run bob`: build the library using `react-native-builder-bob`.
- `bun run build`: generate lnd bindings & C++ TurboModule codegen and build the library using `react-native-builder-bob`.
- `bun run sync-lnd`: Sync protobufs and generated bindings with the lnd commit pinned in `lnd-source.properties`.
- `bun run example start`: start the Metro server for the example app.
- `bun run example android`: run the example app on Android.
- `bun run example ios`: run the example app on iOS.

### Sending a pull request

> **Working on your first pull request?** You can learn how from this _free_ series: [How to Contribute to an Open Source Project on GitHub](https://app.egghead.io/playlists/how-to-contribute-to-an-open-source-project-on-github).

When you're sending a pull request:

- Prefer small pull requests focused on one change.
- Verify that linters and tests are passing.
- Review the documentation to make sure it looks good.
- Follow the pull request template when opening a pull request.
- For pull requests that change the API or implementation, discuss with maintainers first by opening an issue.
