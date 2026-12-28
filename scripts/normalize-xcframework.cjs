const { execFileSync } = require("node:child_process");

// The order of these two lists doesn't affect which slice Xcode selects.
// Preserve every field, including any new keys emitted by future Xcode versions.
function normalizeLibraries(libraries) {
  if (!Array.isArray(libraries) || !libraries.length) {
    throw new Error("Missing XCFramework AvailableLibraries");
  }
  const byId = new Map();
  for (const library of libraries) {
    const { LibraryIdentifier: id, SupportedArchitectures: archs } = library;
    if (typeof id !== "string" || !id || byId.has(id)) {
      throw new Error(`Invalid or duplicate LibraryIdentifier: ${id}`);
    }
    if (
      !Array.isArray(archs) ||
      !archs.length ||
      !archs.every((arch) => typeof arch === "string" && arch)
    ) {
      throw new Error(`Invalid SupportedArchitectures for ${id}`);
    }
    byId.set(id, { ...library, SupportedArchitectures: [...archs].sort() });
  }
  return [...byId.keys()].sort().map((id) => byId.get(id));
}

if (require.main === module) {
  const file = process.argv[2];
  const plutil = (...args) =>
    execFileSync("/usr/bin/plutil", [...args, file], { encoding: "utf8" });
  const key = "AvailableLibraries";
  const libraries = JSON.parse(plutil("-extract", key, "json", "-o", "-"));
  const sorted = normalizeLibraries(libraries);
  console.log(
    "Xcode slice order",
    libraries.map((lib) => [
      lib.LibraryIdentifier,
      ...lib.SupportedArchitectures,
    ])
  );
  plutil("-replace", key, "-json", JSON.stringify(sorted));
}

module.exports = { normalizeLibraries };
