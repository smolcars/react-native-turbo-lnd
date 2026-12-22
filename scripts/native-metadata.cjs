const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { readSourceConfig } = require("./lnd-source.cjs");

function output(tool, ...args) {
  return execFileSync(tool, args, { encoding: "utf8" }).trim();
}

function hash(file) {
  return (
    "sha256:" +
    crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")
  );
}

function verifyBuildInfo(info, ref, file) {
  const fields = new Map();
  for (const line of info.split("\n")) {
    const match = line.match(/^\s*build\s+([^=]+)=(.*)$/);
    if (match) fields.set(match[1], match[2]);
  }
  for (const [key, expected] of Object.entries({
    "vcs.revision": ref,
    "vcs.modified": "false",
    "-trimpath": "true",
  })) {
    if (fields.get(key) !== expected) {
      throw new Error(
        `${file}: expected ${key}=${expected}, got ${fields.get(key)}`
      );
    }
  }
  return fields.get("-tags");
}

function metadata(target) {
  const source = readSourceConfig();
  const files = {};
  const generated = {};
  const mobile = path.resolve("../../..");
  for (const name of fs.readdirSync(mobile).sort()) {
    if (name.endsWith("_generated.go"))
      generated[name] = hash(path.join(mobile, name));
  }
  if (!Object.keys(generated).length) throw new Error("Missing generated RPCs");

  const tags = new Set();
  for (const name of fs.readdirSync(".", { recursive: true }).sort()) {
    if (!fs.statSync(name).isFile()) continue;
    files[name] = hash(name);
    // Go cannot read a static archive or a universal Mach-O as a single module.
    if (/\.(so|dll|dylib)$/.test(name) && name !== "liblnd.dylib") {
      tags.add(
        verifyBuildInfo(output("go", "version", "-m", name), source.ref, name)
      );
    }
  }
  if (
    !["macos", "ios"].includes(target) &&
    (tags.size !== 1 || tags.has(undefined))
  ) {
    throw new Error("Missing or inconsistent Go build tags");
  }
  const tools = {
    go: output("go", "env", "GOVERSION"),
    protoc: output("protoc", "--version"),
    falafel: process.env.FALAFEL_VERSION,
    goimports: process.env.GOIMPORTS_VERSION,
  };
  if (target === "android") {
    const properties = fs.readFileSync(
      path.join(process.env.ANDROID_NDK_ROOT, "source.properties"),
      "utf8"
    );
    tools.ndk = properties.match(/^Pkg\.Revision\s*=\s*(\S+)/m)?.[1];
    if (!tools.ndk) throw new Error("Cannot identify Android NDK");
    for (const arch of ["arm64-v8a", "armeabi-v7a", "x86", "x86_64"]) {
      if (!files[arch + "/liblnd.so"])
        throw new Error(`Missing library for ${arch}`);
    }
  }
  if (process.platform === "darwin")
    tools.xcode = output("xcodebuild", "-version");
  return {
    target,
    source,
    tools,
    files,
    generated,
    flags: process.env.LND_BUILD_FLAGS,
    tags: [...tags][0],
    linkerCommit: source.ref,
  };
}

if (require.main === module) {
  const [, , target, dest, archive] = process.argv;
  const report = metadata(target);
  if (archive) report.archive = hash(archive);
  fs.writeFileSync(dest, JSON.stringify(report, null, 2) + "\n");
}

module.exports = { hash, verifyBuildInfo };
