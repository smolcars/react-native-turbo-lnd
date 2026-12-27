const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const sourceConfigPath = path.join(__dirname, "..", "lnd-source.properties");

function readSourceConfig() {
  const config = {};
  const contents = fs.readFileSync(sourceConfigPath, "utf8");

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separator = line.indexOf("=");
    if (separator === -1) {
      throw new Error(`Invalid line in ${sourceConfigPath}: ${rawLine}`);
    }

    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    config[key] = value;
  }

  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(config.repository ?? "")) {
    throw new Error(`Invalid lnd repository in ${sourceConfigPath}`);
  }

  if (!/^[0-9a-f]{40}$/.test(config.ref ?? "")) {
    throw new Error(`Invalid lnd commit in ${sourceConfigPath}`);
  }

  if (
    !/^cgo-v\d+\.\d+\.\d+-beta(?:\.rc\d+)?-r[1-9]\d*$/.test(config.tag ?? "")
  ) {
    throw new Error(`Invalid lnd release tag in ${sourceConfigPath}`);
  }

  return config;
}

function verifyCheckout(root, source = readSourceConfig()) {
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  const tag = git("rev-parse", "--verify", `refs/tags/${source.tag}^{commit}`);
  if (tag !== source.ref || git("rev-parse", "HEAD") !== source.ref) {
    throw new Error(
      `Expected ${source.tag} and HEAD to point at ${source.ref}`
    );
  }

  const changes = git("status", "--porcelain", "--untracked-files=all");
  if (changes) {
    throw new Error(`Unexpected changes in ${root}:\n${changes}`);
  }
}

if (require.main === module) verifyCheckout(process.argv[2]);

module.exports = { readSourceConfig, verifyCheckout };
