import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  verifyCheckout,
  readSourceConfig,
} = require("../scripts/lnd-source.cjs");
const {
  hash,
  readBuildTags,
  verifyBuildInfo,
} = require("../scripts/native-metadata.cjs");
const { normalizeLibraries } = require("../scripts/normalize-xcframework.cjs");
const {
  createManifest,
  ARTIFACT_FILENAMES,
} = require("../scripts/write-artifacts-manifest.cjs");

const temporary: string[] = [];
function temp() {
  const dir = mkdtempSync(join(tmpdir(), "turbo-lnd-test-"));
  temporary.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temporary.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

test("the release checkout must match the tag and the exact pin, with no local edits", () => {
  const dir = temp();
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  git("init", "-q");
  writeFileSync(join(dir, "go.mod"), "module fixture\n");
  git("add", "go.mod");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.com",
    "commit",
    "--no-gpg-sign",
    "-qm",
    "base"
  );
  git("tag", "--no-sign", "release");
  const source = { ref: git("rev-parse", "HEAD"), tag: "release" };
  verifyCheckout(dir, source);
  expect(() => verifyCheckout(dir, { ...source, ref: "0".repeat(40) })).toThrow(
    "Expected"
  );
  writeFileSync(join(dir, "untracked.go"), "package main");
  expect(() => verifyCheckout(dir, source)).toThrow("untracked.go");
  rmSync(join(dir, "untracked.go"));
  writeFileSync(join(dir, "go.mod"), "module changed\n");
  expect(() => verifyCheckout(dir, source)).toThrow("go.mod");
});

function buildInfo(ref: string, tags = "mobile") {
  return `\tbuild\t-tags=${tags}\n\tbuild\tvcs.revision=${ref}\n\tbuild\tvcs.modified=false\n\tbuild\t-trimpath=true\n`;
}

test("Go metadata must show the right revision, clean sources and trimmed paths", () => {
  const ref = readSourceConfig().ref;
  const info = buildInfo(ref);
  expect(verifyBuildInfo(info, ref, "liblnd.so")).toBe("mobile");
  for (const invalid of [
    "",
    info.replace("false", "true"),
    info.replace(ref, "bad"),
    info.replace("-trimpath=true", ""),
  ]) {
    expect(() => verifyBuildInfo(invalid, ref, "liblnd.so")).toThrow();
  }
});

test("macos-shared checks both slices of a standalone universal dylib", () => {
  const ref = readSourceConfig().ref;
  const info = buildInfo(ref);
  const names = ["liblnd.dylib", "liblnd.h"];
  const extracted: string[] = [];
  // Simulate lipo and go on non-Apple CI runners. Each slice contains its
  // own go version -m output, so reading the wrong one changes the result.
  function check(slices: Record<string, string>) {
    const run = (tool: string, ...args: string[]) => {
      if (tool === "lipo" && args[0] === "-archs") {
        return Object.keys(slices).join(" ");
      }
      if (tool === "go" && args[2]) {
        expect(args.slice(0, 2)).toEqual(["version", "-m"]);
        return readFileSync(args[2], "utf8");
      }
      const [file, flag, arch, out, dest] = args;
      if (!arch || !dest || !slices[arch]) throw new Error("Invalid slice");
      expect([tool, file, flag, out]).toEqual([
        "lipo",
        "liblnd.dylib",
        "-thin",
        "-output",
      ]);
      writeFileSync(dest, slices[arch]);
      extracted.push(dest);
      return "";
    };
    return readBuildTags("macos-shared", names, ref, run);
  }

  expect(check({ x86_64: info, arm64: info })).toBe("mobile");
  expect(() => check({ arm64: info })).toThrow("expected arm64 and x86_64");
  expect(() => check({ arm64: buildInfo("bad"), x86_64: info })).toThrow(
    "liblnd.dylib (arm64): expected vcs.revision"
  );
  expect(() =>
    check({ arm64: info, x86_64: info.replace("false", "true") })
  ).toThrow("liblnd.dylib (x86_64): expected vcs.modified");
  expect(() => check({ arm64: info, x86_64: buildInfo(ref, "other") })).toThrow(
    "inconsistent Go build tags"
  );
  expect(extracted.some((file) => existsSync(file))).toBe(false);
});

test("only the static Apple targets can omit shared libraries", () => {
  for (const target of ["ios", "macos"]) {
    expect(readBuildTags(target, ["liblnd.a"], "ref")).toBeUndefined();
  }
  expect(() =>
    readBuildTags("macos-shared", ["liblnd-arm64.dylib"], "ref")
  ).toThrow("Missing liblnd.dylib");
  expect(() => readBuildTags("linux", [], "ref")).toThrow("Missing");
});

const device = {
  LibraryIdentifier: "ios-arm64",
  LibraryPath: "liblnd.a",
  SupportedArchitectures: ["arm64"],
  SupportedPlatform: "ios",
};
const simulator = {
  ...device,
  LibraryIdentifier: "ios-arm64_x86_64-simulator",
  SupportedArchitectures: ["arm64", "x86_64"],
  SupportedPlatformVariant: "simulator",
};

test("iOS packaging normalizes only library and architecture order", () => {
  const reordered = [
    { ...simulator, SupportedArchitectures: ["x86_64", "arm64"] },
    device,
  ];
  const expected = [device, simulator];
  expect(normalizeLibraries(reordered)).toEqual(expected);
  expect(normalizeLibraries(expected)).toEqual(expected);
  for (const change of [
    { SupportedArchitectures: ["arm64"] },
    { LibraryPath: "other.a" },
    { AdditionalField: "preserved" },
  ]) {
    const changed = { ...simulator, ...change };
    expect(normalizeLibraries([changed, device])).toEqual([device, changed]);
  }
  expect(() => normalizeLibraries([device, device])).toThrow("duplicate");
  expect(() =>
    normalizeLibraries([{ ...device, SupportedArchitectures: [] }])
  ).toThrow("SupportedArchitectures");
});

test.if(process.platform === "darwin")(
  "plutil writes identical iOS plists for equivalent slices",
  () => {
    const dir = temp();
    function packagePlist(name: string, libraries: (typeof device)[]) {
      const file = join(dir, name);
      writeFileSync(
        file,
        JSON.stringify({
          AvailableLibraries: libraries,
          XCFrameworkFormatVersion: "1.0",
          CFBundlePackageType: "XFWK",
        })
      );
      execFileSync("/usr/bin/plutil", ["-convert", "xml1", file]);
      execFileSync("node", ["scripts/normalize-xcframework.cjs", file]);
      execFileSync("/usr/bin/plutil", ["-lint", file]);
      return readFileSync(file, "utf8");
    }
    const first = packagePlist("first.plist", [device, simulator]);
    const second = packagePlist("second.plist", [
      { ...simulator, SupportedArchitectures: ["x86_64", "arm64"] },
      device,
    ]);
    expect(second).toBe(first);
    expect(first).toContain("XFWK");
    expect(first).toContain(simulator.LibraryIdentifier);
  }
);

test("release assembly rejects missing, mixed and changed archives", () => {
  const dir = temp();
  const source = readSourceConfig();
  const generate = () => createManifest(dir, source, "revision", "1.0.0");
  expect(generate).toThrow("Missing release asset");
  for (const name of ARTIFACT_FILENAMES) {
    const file = join(dir, name);
    writeFileSync(file, name);
    writeFileSync(
      file.replace(/\.zip$/, ".json"),
      JSON.stringify({
        target: name.slice(7, -4).replace("macos-dylib", "macos-shared"),
        source,
        archive: hash(file),
      })
    );
  }
  expect(Object.keys(generate().assets)).toEqual(ARTIFACT_FILENAMES);
  expect(() =>
    createManifest(dir, { ...source, ref: "bad" }, "revision", "1.0.0")
  ).toThrow("metadata");
  writeFileSync(join(dir, ARTIFACT_FILENAMES[0]), "modified");
  expect(generate).toThrow("metadata");
});
