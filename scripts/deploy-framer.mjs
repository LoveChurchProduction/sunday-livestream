/**
 * Syncs `framer/SundayLivestream.tsx` to Framer via `framer-api` and safely
 * publishes/deploys if no unrelated unpublished draft changes exist.
 *
 * All URLs and hostnames are redacted from stdout/stderr so CI logs on a
 * public repository never expose private Framer or livestream URLs.
 *
 * Required env vars (skips cleanly with exit 0 if unset):
 *   FRAMER_PROJECT_URL
 *   FRAMER_API_KEY
 */

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const projectUrl = (process.env.FRAMER_PROJECT_URL || "").trim();
const apiKey = (process.env.FRAMER_API_KEY || "").trim();
const targetCodeFile = (
  process.env.FRAMER_CODE_FILE || "SundayLivestream.tsx"
).trim();
const targetFileLower = targetCodeFile.toLowerCase();
const targetBaseLower = targetFileLower.replace(/\.tsx$/i, "");

function redactUrls(text) {
  let out = String(text ?? "");
  if (projectUrl) {
    out = out.split(projectUrl).join("[REDACTED_URL]");
  }
  return out.replace(/https?:\/\/[^\s"'<>]+/gi, "[REDACTED_URL]");
}

if (!projectUrl || !apiKey) {
  console.log(
    "FRAMER_PROJECT_URL or FRAMER_API_KEY secret is not set; skipping Framer sync/deploy."
  );
  process.exit(0);
}

const requireFromFramer = createRequire(
  path.join(repoRoot, "framer", "package.json")
);
const framerApiEntry = pathToFileURL(
  requireFromFramer.resolve("framer-api")
).href;
const { connect } = await import(framerApiEntry);

const localComponentPath = path.join(
  repoRoot,
  "framer",
  "SundayLivestream.tsx"
);
const localContent = fs.readFileSync(localComponentPath, "utf8");

function flattenChangedPaths(changedPaths) {
  const results = [];
  for (const [kind, paths] of Object.entries(changedPaths || {})) {
    if (!Array.isArray(paths)) continue;
    for (const p of paths) {
      results.push({ kind, path: String(p) });
    }
  }
  return results;
}

function isSundayLivestreamPath(p) {
  return p.toLowerCase().includes(targetBaseLower);
}

async function findComponentFile(framer) {
  const direct = await framer.getCodeFile(targetCodeFile);
  if (direct) return direct;

  const allFiles = await framer.getCodeFiles();
  return (
    allFiles.find((f) => {
      const name = String(f.name || "").toLowerCase();
      const filePath = String(f.path || "").toLowerCase();
      return (
        name === targetFileLower ||
        name === targetBaseLower ||
        filePath.endsWith(`/${targetFileLower}`) ||
        filePath === targetFileLower
      );
    }) || null
  );
}

let framer;
try {
  framer = await connect(projectUrl, apiKey);

  const beforeChanges = flattenChangedPaths(await framer.getChangedPaths());
  const unrelatedBefore = beforeChanges.filter(
    (entry) => !isSundayLivestreamPath(entry.path)
  );

  const codeFile = await findComponentFile(framer);
  if (!codeFile) {
    throw new Error(
      `Code file ${targetCodeFile} not found in Framer project. Create it once in Framer first.`
    );
  }

  let didUpdateCodeFile = false;
  if (codeFile.content === localContent) {
    console.log(`${codeFile.name} is already up to date in Framer.`);
  } else {
    await codeFile.setFileContent(localContent);
    didUpdateCodeFile = true;
    console.log(`Updated ${codeFile.name} in Framer.`);

    if (typeof codeFile.typecheck === "function") {
      const typecheckResult = await codeFile.typecheck();
      if (
        Array.isArray(typecheckResult) &&
        typecheckResult.length > 0
      ) {
        throw new Error(
          `Framer typecheck reported ${typecheckResult.length} issue(s): ${redactUrls(
            JSON.stringify(typecheckResult)
          )}`
        );
      }
      if (
        typecheckResult &&
        typeof typecheckResult === "object" &&
        Array.isArray(typecheckResult.errors) &&
        typecheckResult.errors.length > 0
      ) {
        throw new Error(
          `Framer typecheck failed: ${redactUrls(
            JSON.stringify(typecheckResult.errors)
          )}`
        );
      }
    }
  }

  const afterChanges = flattenChangedPaths(await framer.getChangedPaths());
  if (!didUpdateCodeFile && afterChanges.length === 0) {
    console.log("No unpublished changes in Framer; skipping publish.");
    process.exit(0);
  }

  if (unrelatedBefore.length > 0) {
    console.warn(
      `Skipping Framer publish/deploy: found ${unrelatedBefore.length} unrelated unpublished change(s) in Framer. Publish manually after reviewing.`
    );
    process.exit(0);
  }

  const { deployment } = await framer.publish();
  console.log(`Published Framer deployment: ${deployment.id}`);

  const deployed = await framer.deploy(deployment.id);
  const count = Array.isArray(deployed) ? deployed.length : 0;
  console.log(
    count > 0
      ? `Deployed to ${count} custom domain(s) (hostnames redacted).`
      : "No custom domains configured; default Framer deployment is live."
  );
} catch (err) {
  console.error("Framer deploy failed:", redactUrls(err?.message || err));
  process.exitCode = 1;
} finally {
  if (framer) {
    if (typeof framer.disconnect === "function") {
      await framer.disconnect();
    } else if (typeof framer[Symbol.asyncDispose] === "function") {
      await framer[Symbol.asyncDispose]();
    } else if (typeof framer[Symbol.dispose] === "function") {
      framer[Symbol.dispose]();
    }
  }
}
