import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const fetchSpecs = process.argv.includes("--fetch");
const requestedContract = process.argv
  .find((argument) => argument.startsWith("--contract="))
  ?.split("=", 2)[1];

/**
 * Runs the spec that builds the document from the code, without a running
 * server, and lets it write the document instead of comparing it.
 */
const writeSpec = (app, ...args) =>
  execFileSync(process.execPath, args, {
    cwd: resolve(root, app),
    env: { ...process.env, REBROID_WRITE_OPENAPI: "1" },
    stdio: "inherit",
  });

const contracts = [
  {
    name: "orchestrator",
    spec: "apps/orchestrator/openapi.json",
    // Web takes its types from the schemas themselves.
    updateSpec: () =>
      writeSpec(
        "apps/orchestrator",
        "--experimental-vm-modules",
        "node_modules/jest/bin/jest.js",
        "src/platform/openapi-document.spec.ts",
      ),
  },
  {
    name: "display-sidecar",
    spec: "packages/display-sidecar-contracts/openapi.json",
    schema: "packages/display-sidecar-contracts/src/schema.ts",
    updateSpec: () => {
      const app = "apps/display-sidecar";
      writeSpec(
        app,
        "node_modules/typescript/bin/tsc",
        "-p",
        "tsconfig.build.json",
      );
      writeSpec(app, "--test", "dist/openapi-document.spec.js");
    },
  },
];

const selectedContracts = requestedContract
  ? contracts.filter((contract) => contract.name === requestedContract)
  : contracts;

if (requestedContract && selectedContracts.length === 0) {
  throw new Error(`Unknown OpenAPI contract "${requestedContract}".`);
}

for (const contract of selectedContracts) {
  const specPath = resolve(root, contract.spec);
  if (fetchSpecs) contract.updateSpec();
  if (!contract.schema) continue;

  execFileSync(
    resolve(root, "node_modules/.bin/openapi-typescript"),
    [
      specPath,
      "--output",
      resolve(root, contract.schema),
      ...(check ? ["--check"] : []),
    ],
    {
      cwd: root,
      stdio: "inherit",
    },
  );
}
