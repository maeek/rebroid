import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const fetchSpecs = process.argv.includes("--fetch");
const requestedContract = process.argv
  .find((argument) => argument.startsWith("--contract="))
  ?.split("=", 2)[1];

const fetchSpec = async (url, specPath) => {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(
      `Could not fetch the OpenAPI document from ${url}: ${response.status}`,
    );
  mkdirSync(dirname(specPath), { recursive: true });
  writeFileSync(
    specPath,
    `${JSON.stringify(await response.json(), null, 2)}\n`,
  );
};

const contracts = [
  {
    name: "orchestrator",
    spec: "apps/orchestrator/openapi.json",
    // A spec builds the document from the code, without a running server, and
    // compares it otherwise. Web takes its types from the schemas themselves.
    updateSpec: () =>
      execFileSync(
        process.execPath,
        [
          "--experimental-vm-modules",
          "node_modules/jest/bin/jest.js",
          "src/platform/openapi-document.spec.ts",
        ],
        {
          cwd: resolve(root, "apps/orchestrator"),
          env: { ...process.env, REBROID_WRITE_OPENAPI: "1" },
          stdio: "inherit",
        },
      ),
  },
  {
    name: "display-sidecar",
    spec: "packages/display-sidecar-contracts/openapi.json",
    schema: "packages/display-sidecar-contracts/src/schema.ts",
    updateSpec: (specPath) =>
      fetchSpec(
        process.env.SIDECAR_OPENAPI_URL ||
          "http://127.0.0.1:8000/docs/openapi.json",
        specPath,
      ),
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
  if (fetchSpecs) await contract.updateSpec(specPath);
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
