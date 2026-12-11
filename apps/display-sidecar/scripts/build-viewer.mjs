import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";

const root = process.cwd();
const viewerOutput = join(root, "dist/modules/display/viewer");
// The server build also emits the shared SPS parser under viewer/src.
await rm(join(viewerOutput, "assets"), { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    join(root, "node_modules/typescript/bin/tsc"),
    "-p",
    "src/modules/display/viewer/tsconfig.build.json",
  ],
  { cwd: root, stdio: "inherit" },
);

await mkdir(viewerOutput, { recursive: true });
await copyFile(
  join(root, "src/modules/display/viewer/index.html"),
  join(viewerOutput, "index.html"),
);

await copyFile(
  join(root, "src/modules/display/viewer/device.webp"),
  join(viewerOutput, "assets/device.webp"),
);

// The viewer loads native browser modules directly from the assets route, so
// the shared message module it imports at runtime is emitted next to its own.
const messages = ts.transpileModule(
  await readFile(
    join(root, "node_modules/@rebroid/core/src/android/viewer-messages.ts"),
    "utf8",
  ),
  {
    fileName: "viewer-messages.ts",
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  },
);
await writeFile(
  join(viewerOutput, "assets", "viewer-messages.js"),
  messages.outputText,
);
