// Runs every *.test.ts under src/. Each test file is a plain script that
// throws when a check fails, so a non-zero exit from any file fails the run.
// Usage: npm test            (all files)
//        npm test -- airflow (only files whose path contains "airflow")
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const src = path.join(root, "src");
const require = createRequire(import.meta.url);
const jiti = path.join(
  path.dirname(require.resolve("jiti/package.json")),
  "lib",
  "jiti-cli.mjs",
);
// Resolve "@/..." imports the way tsconfig does, and "server-only" to its
// no-op build (what Next uses on the server), so server code can be tested.
// Forward slashes keep Windows paths valid inside the alias.
const slash = (p) => p.replaceAll("\\", "/");
const alias = JSON.stringify({
  "@/": `${slash(src)}/`,
  "server-only": slash(path.join(root, "node_modules/server-only/empty.js")),
});

const filter = process.argv[2];
const files = readdirSync(src, { recursive: true })
  .filter((f) => f.endsWith(".test.ts"))
  .map((f) => path.join(src, f))
  .filter((f) => !filter || f.includes(filter))
  .sort();

if (files.length === 0) {
  console.error("No test files found.");
  process.exit(1);
}

const failed = [];
for (const file of files) {
  const name = path.relative(root, file);
  console.log(`\n▶ ${name}`);
  const run = spawnSync(process.execPath, [jiti, file], {
    stdio: "inherit",
    env: { ...process.env, JITI_ALIAS: alias },
  });
  if (run.status !== 0) failed.push(name);
}

console.log(
  failed.length
    ? `\n✗ ${failed.length} of ${files.length} test files failed:\n  ${failed.join("\n  ")}`
    : `\n✓ All ${files.length} test files passed.`,
);
process.exit(failed.length ? 1 : 0);
