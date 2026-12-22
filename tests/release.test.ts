import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  verifyCheckout,
  readSourceConfig,
} = require("../scripts/lnd-source.cjs");
const { hash, verifyBuildInfo } = require("../scripts/native-metadata.cjs");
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

test("Go metadata must show the right revision, clean sources and trimmed paths", () => {
  const ref = readSourceConfig().ref;
  const info = `\tbuild\t-tags=mobile\n\tbuild\tvcs.revision=${ref}\n\tbuild\tvcs.modified=false\n\tbuild\t-trimpath=true\n`;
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
