const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { readSourceConfig } = require("./lnd-source.cjs");
const { hash } = require("./native-metadata.cjs");

const packageJson = require("../package.json");

const ARTIFACT_FILENAMES = [
  "liblnd-android.zip",
  "liblnd-ios.zip",
  "liblnd-macos.zip",
  "liblnd-macos-dylib.zip",
  "liblnd-linux.zip",
  "liblnd-windows.zip",
];

function createManifest(assetDir, source, revision, version) {
  const assets = {};
  const builds = {};

  for (const assetName of ARTIFACT_FILENAMES) {
    const assetPath = path.join(assetDir, assetName);
    if (!fs.existsSync(assetPath)) {
      throw new Error(
        `Missing release asset for manifest generation: ${assetPath}`
      );
    }

    const metadata = JSON.parse(
      fs.readFileSync(assetPath.replace(/\.zip$/, ".json"), "utf8")
    );
    const digest = hash(assetPath);
    const target =
      metadata.target === "macos-shared" ? "macos-dylib" : metadata.target;
    if (
      assetName !== `liblnd-${target}.zip` ||
      metadata.source?.ref !== source.ref ||
      metadata.source?.repository !== source.repository ||
      metadata.source?.tag !== source.tag ||
      metadata.archive !== digest
    ) {
      throw new Error(
        `Native metadata does not match ${assetName} and the pinned source`
      );
    }
    assets[assetName] = digest;
    builds[target] = metadata;
  }

  return { version, revision, lnd: source, assets, builds };
}

function main() {
  const root = path.resolve(__dirname, "..");
  const assetDir =
    process.env.TURBOLND_RELEASE_ASSETS_DIR || path.join(root, "dist");
  const revision = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const manifest = createManifest(
    assetDir,
    readSourceConfig(),
    revision,
    packageJson.version
  );
  const json = JSON.stringify(manifest, null, 2) + "\n";
  fs.writeFileSync(path.join(root, "artifacts.json"), json);
  fs.writeFileSync(path.join(assetDir, "artifacts.json"), json);
}

if (require.main === module) main();

module.exports = { createManifest, ARTIFACT_FILENAMES };
