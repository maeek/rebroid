import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { packProblems } from "./pack-check.mts";

const library = [
  "package.json",
  "LICENSE",
  "README.md",
  "dist/index.js",
  "dist/index.d.ts",
  "dist/ssh.js",
  "dist/ssh.d.ts",
];

const manifest = {
  exports: {
    ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
    "./ssh": { types: "./dist/ssh.d.ts", default: "./dist/ssh.js" },
    "./package.json": "./package.json",
  },
  peerDependencies: { ssh2: "^1.17.0" },
};

describe("packProblems", () => {
  it("accepts the library build with its notices", () => {
    assert.deepEqual(packProblems(library, manifest), []);
  });

  it("refuses tests, test helpers, sources and tooling", () => {
    assert.deepEqual(
      packProblems(
        [
          ...library,
          "dist/client.spec.js",
          "dist/testing/fixture-replay.js",
          "dist/integration/daemon.js",
          "src/index.ts",
          "fixtures/list-and-get.fixture",
          "scripts/generate.mts",
        ],
        manifest,
      ),
      [
        "ships dist/client.spec.js",
        "ships dist/testing/fixture-replay.js",
        "ships dist/integration/daemon.js",
        "ships src/index.ts",
        "ships fixtures/list-and-get.fixture",
        "ships scripts/generate.mts",
      ],
    );
  });

  it("refuses a manifest that only resolves inside the workspace", () => {
    assert.deepEqual(
      packProblems(library, {
        exports: {
          ".": {
            "@rebroid/source": "./src/index.ts",
            default: "./dist/index.js",
          },
        },
        dependencies: { tiny: "workspace:*" },
        peerDependencies: { ssh2: "catalog:" },
      }),
      [
        "exports keep the @rebroid/source condition",
        "exports point at missing src/index.ts",
        "dependencies.tiny is workspace:*",
        "peerDependencies.ssh2 is catalog:",
      ],
    );
  });

  it("refuses missing notices and export targets", () => {
    assert.deepEqual(
      packProblems(["package.json", "dist/index.js"], {
        exports: {
          ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
        },
      }),
      [
        "missing LICENSE",
        "missing README.md",
        "exports point at missing dist/index.d.ts",
      ],
    );
  });
});
