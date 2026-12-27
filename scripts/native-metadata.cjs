const fs = require("node:fs");
const crypto = require("node:crypto");
const { tmpdir } = require("node:os");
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

function readBuildTags(target, names, ref, run = output) {
  const tags = new Set();
  function inspect(file, label = file) {
    tags.add(verifyBuildInfo(run("go", "version", "-m", file), ref, label));
  }

  const universal = target === "macos-shared" ? "liblnd.dylib" : null;
  if (universal) {
    if (!names.includes(universal)) throw new Error(`Missing ${universal}`);
    // go version -m reads only the first Mach-O slice. Check both slices of
    // the shipped dylib even when the original thin libraries are also present.
    const archs = run("lipo", "-archs", universal).split(/\s+/).sort();
    if (archs.join(" ") !== "arm64 x86_64") {
      throw new Error(
        `${universal}: expected arm64 and x86_64, got ${archs.join(" ")}`
      );
    }
    const dir = fs.mkdtempSync(path.join(tmpdir(), "turbo-lnd-dylib-"));
    try {
      for (const arch of archs) {
        const slice = path.join(dir, `${arch}.dylib`);
        run("lipo", universal, "-thin", arch, "-output", slice);
        inspect(slice, `${universal} (${arch})`);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  for (const name of names) {
    if (name !== universal && /\.(so|dll|dylib)$/.test(name)) inspect(name);
  }
  if (
    !["macos", "ios"].includes(target) &&
    (tags.size !== 1 || tags.has(undefined))
  ) {
    throw new Error("Missing or inconsistent Go build tags");
  }
  return tags.values().next().value;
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

  for (const name of fs.readdirSync(".", { recursive: true }).sort()) {
    if (fs.statSync(name).isFile()) files[name] = hash(name);
  }
  const tags = readBuildTags(target, Object.keys(files), source.ref);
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
    tags,
    linkerCommit: source.ref,
  };
}

if (require.main === module) {
  const [, , target, dest, archive] = process.argv;
  const report = metadata(target);
  if (archive) report.archive = hash(archive);
  fs.writeFileSync(dest, JSON.stringify(report, null, 2) + "\n");
}

module.exports = { hash, verifyBuildInfo, readBuildTags };
