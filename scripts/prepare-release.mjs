/**
 * Prepares a SemVer release:
 * 1. Validates SemVer 2.0.0 format and ensures the new version is > previous.
 * 2. Updates CHANGELOG.md:
 *    - Moves [Unreleased] entries into [version] - YYYY-MM-DD.
 *    - When releasing a stable X.Y.Z after X.Y.Z-* prereleases, rolls up those
 *      prerelease sections and their bottom links into [X.Y.Z].
 *    - Updates bottom Keep-a-Changelog comparison links.
 * 3. Syncs "version" in worker/ and framer/ package.json + package-lock.json.
 * 4. Writes extracted release notes to RELEASE_NOTES_PATH.
 *
 * Usage:
 *   node scripts/prepare-release.mjs <X.Y.Z[-prerelease]>
 */

import fs from "node:fs";
import path from "node:path";

const SEMVER_REGEX =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

function parseSemver(ver) {
  const m = ver.match(SEMVER_REGEX);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split(".") : [],
  };
}

function compareSemver(aStr, bStr) {
  const a = parseSemver(aStr);
  const b = parseSemver(bStr);
  for (const key of ["major", "minor", "patch"]) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i++) {
    const pa = a.prerelease[i];
    const pb = b.prerelease[i];
    if (pa === undefined) return -1;
    if (pb === undefined) return 1;
    const na = /^\d+$/.test(pa) ? Number(pa) : null;
    const nb = /^\d+$/.test(pb) ? Number(pb) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na - nb;
    } else if (na !== null) {
      return -1;
    } else if (nb !== null) {
      return 1;
    } else if (pa !== pb) {
      return pa < pb ? -1 : 1;
    }
  }
  return 0;
}

const version = process.argv[2]?.replace(/^v/, "").trim();
const parsed = version ? parseSemver(version) : null;
if (!version || !parsed) {
  console.error(
    "Invalid SemVer version. Usage: node scripts/prepare-release.mjs <X.Y.Z[-prerelease]>"
  );
  process.exit(1);
}

const repoSlug =
  process.env.GITHUB_REPOSITORY || "LoveChurchProduction/sunday-livestream";
const repoUrl = `https://github.com/${repoSlug}`;
const notesOutPath =
  process.env.RELEASE_NOTES_PATH || path.join(process.cwd(), "release-notes.md");

const changelogPath = path.join(process.cwd(), "CHANGELOG.md");
let changelog = fs.readFileSync(changelogPath, "utf8");

if (changelog.includes(`## [${version}]`)) {
  console.error(`Version ${version} already exists in CHANGELOG.md.`);
  process.exit(1);
}

const unreleasedHeader = "## [Unreleased]";
const unreleasedIdx = changelog.indexOf(unreleasedHeader);
if (unreleasedIdx === -1) {
  console.error("Could not find '## [Unreleased]' in CHANGELOG.md.");
  process.exit(1);
}

const afterUnreleasedIdx = unreleasedIdx + unreleasedHeader.length;
const headingRegex = /\r?\n## \[([^\]]+)\][^\r\n]*/g;
headingRegex.lastIndex = afterUnreleasedIdx;

const headings = [];
let match;
while ((match = headingRegex.exec(changelog)) !== null) {
  headings.push({
    version: match[1],
    start: match.index,
    end: match.index + match[0].length,
  });
}

const latestExisting = headings[0]?.version || null;
if (latestExisting && compareSemver(version, latestExisting) <= 0) {
  console.error(
    `New version (${version}) must be greater than previous version (${latestExisting}).`
  );
  process.exit(1);
}

const isPrerelease = parsed.prerelease.length > 0;
const baseVersion = `${parsed.major}.${parsed.minor}.${parsed.patch}`;

// If releasing stable X.Y.Z, roll up any contiguous X.Y.Z-* prerelease sections
let rollUpCount = 0;
if (!isPrerelease) {
  while (
    rollUpCount < headings.length &&
    headings[rollUpCount].version.startsWith(`${baseVersion}-`)
  ) {
    rollUpCount++;
  }
}

const firstKeptHeading = headings[rollUpCount] || null;
const compareBaseVersion = firstKeptHeading ? firstKeptHeading.version : null;

const linkBlockMatch = changelog.slice(afterUnreleasedIdx).match(/\r?\n\[unreleased\]:/i);
const contentEndIdx = firstKeptHeading
  ? firstKeptHeading.start
  : linkBlockMatch
    ? afterUnreleasedIdx + linkBlockMatch.index
    : changelog.length;

const unreleasedEndIdx = headings[0] ? headings[0].start : contentEndIdx;
const unreleasedBody = changelog.slice(afterUnreleasedIdx, unreleasedEndIdx).trim();

const rolledSections = [];
if (unreleasedBody) {
  rolledSections.push(unreleasedBody);
}
for (let i = 0; i < rollUpCount; i++) {
  const secStart = headings[i].end;
  const secEnd = headings[i + 1] ? headings[i + 1].start : contentEndIdx;
  const secBody = changelog.slice(secStart, secEnd).trim();
  if (secBody) {
    rolledSections.push(secBody);
  }
}

const combinedNotes = rolledSections.join("\n\n").trim();
if (!combinedNotes) {
  console.error("No entries under '## [Unreleased]' (or matching prereleases) to release.");
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const newSection = `\n\n## [${version}] - ${today}\n\n${combinedNotes}\n`;

changelog =
  changelog.slice(0, afterUnreleasedIdx) +
  newSection +
  changelog.slice(contentEndIdx);

// Remove rolled-up prerelease reference links at bottom
for (let i = 0; i < rollUpCount; i++) {
  const escaped = headings[i].version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  changelog = changelog.replace(new RegExp(`\\r?\\n\\[${escaped}\\]:.*$`, "m"), "");
}

// Update or append Keep-a-Changelog reference links at bottom
const unreleasedLinkLine = `[unreleased]: ${repoUrl}/compare/v${version}...HEAD`;
const newVersionLinkLine = compareBaseVersion
  ? `[${version}]: ${repoUrl}/compare/v${compareBaseVersion}...v${version}`
  : `[${version}]: ${repoUrl}/releases/tag/v${version}`;

const unreleasedLinkRegex = /^\[unreleased\]:.*$/m;
if (unreleasedLinkRegex.test(changelog)) {
  changelog = changelog.replace(
    unreleasedLinkRegex,
    `${unreleasedLinkLine}\n${newVersionLinkLine}`
  );
} else {
  changelog = `${changelog.trimEnd()}\n\n${unreleasedLinkLine}\n${newVersionLinkLine}\n`;
}

fs.writeFileSync(changelogPath, changelog, "utf8");
fs.writeFileSync(notesOutPath, `${combinedNotes}\n`, "utf8");

// Sync package.json and package-lock.json versions
for (const dir of ["worker", "framer"]) {
  const pkgPath = path.join(process.cwd(), dir, "package.json");
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    pkg.version = version;
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
  }

  const lockPath = path.join(process.cwd(), dir, "package-lock.json");
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
    lock.version = version;
    if (lock.packages?.[""]) {
      lock.packages[""].version = version;
    }
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
  }
}

// Sync COMPONENT_VERSION in framer/SundayLivestream.tsx
const framerComponentPath = path.join(
  process.cwd(),
  "framer",
  "SundayLivestream.tsx"
);
if (fs.existsSync(framerComponentPath)) {
  const src = fs.readFileSync(framerComponentPath, "utf8");
  const updated = src.replace(
    /const COMPONENT_VERSION = "[^"]*"/,
    `const COMPONENT_VERSION = "${version}"`
  );
  if (updated !== src) {
    fs.writeFileSync(framerComponentPath, updated, "utf8");
  }
}

console.log(`Prepared release v${version} (${today}).`);
