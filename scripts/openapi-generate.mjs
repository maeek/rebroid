import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const app = resolve(root, "apps/display-sidecar");
const contracts = resolve(root, "packages/display-sidecar-contracts");

/**
 * Builds the document from the code, without a running server: the spec that
 * compares it with the committed one writes it instead.
 */
if (process.argv.includes("--fetch"))
  for (const args of [
    ["node_modules/typescript/bin/tsc", "-p", "tsconfig.build.json"],
    ["--test", "dist/openapi-document.spec.js"],
  ])
    execFileSync(process.execPath, args, {
      cwd: app,
      env: { ...process.env, REBROID_WRITE_OPENAPI: "1" },
      stdio: "inherit",
    });

execFileSync(
  resolve(root, "node_modules/.bin/openapi-typescript"),
  [
    resolve(contracts, "openapi.json"),
    "--output",
    resolve(contracts, "src/schema.ts"),
    ...(process.argv.includes("--check") ? ["--check"] : []),
  ],
  { cwd: root, stdio: "inherit" },
);
