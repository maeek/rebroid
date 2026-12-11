import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";
import { build } from "rolldown";

const root = process.cwd();
const viewerSource = join(root, "src/modules/display/viewer");
const viewerModules = join(viewerSource, "src");
const viewerOutput = join(root, "dist/modules/display/viewer");
const assetsOutput = join(viewerOutput, "assets");
// The server build also emits the shared SPS parser under viewer/src.
await rm(assetsOutput, { recursive: true, force: true });

// The bundler strips types without checking them.
execFileSync(
  process.execPath,
  [
    join(root, "node_modules/typescript/bin/tsc"),
    "--noEmit",
    "-p",
    join(viewerSource, "tsconfig.json"),
  ],
  { cwd: root, stdio: "inherit" },
);

// Every viewer module stays a separate browser module so the page, the media
// worker and the audio worklet load them from the flat assets route. Shared
// packages resolve to their sources and are emitted next to them.
const entries = (await readdir(viewerModules))
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts"))
  .map((file) => [basename(file, ".ts"), join(viewerModules, file)]);

function flatModuleName(chunk) {
  const moduleId = chunk.facadeModuleId ?? chunk.moduleIds.at(-1);
  if (!moduleId) {
    throw new Error(`Viewer module ${chunk.name} has no source.`);
  }
  if (moduleId.startsWith(viewerModules + sep)) {
    return `${basename(moduleId).replace(/\.ts$/, "")}.js`;
  }
  const packagePath = relative(root, moduleId)
    .split(sep)
    .filter((part) => part !== ".." && part !== "src")
    .join("-")
    .replace(/[^A-Za-z0-9_-]/g, "-")
    .replace(/-ts$/, "");
  return `vendor-${packagePath}.js`;
}

const result = await build({
  cwd: root,
  input: Object.fromEntries(entries),
  platform: "browser",
  tsconfig: join(viewerSource, "tsconfig.json"),
  resolve: { conditionNames: ["@rebroid/source", "import", "default"] },
  transform: { target: "es2022" },
  output: {
    dir: assetsOutput,
    format: "esm",
    preserveModules: true,
    preserveModulesRoot: viewerModules,
    entryFileNames: flatModuleName,
    chunkFileNames: flatModuleName,
  },
});

const nested = result.output.filter(({ fileName }) => fileName.includes("/"));
if (nested.length > 0) {
  throw new Error(
    `The viewer assets route only serves flat files: ${nested.map(({ fileName }) => fileName).join(", ")}`,
  );
}

await mkdir(viewerOutput, { recursive: true });
await copyFile(
  join(viewerSource, "index.html"),
  join(viewerOutput, "index.html"),
);
await copyFile(
  join(viewerSource, "device.webp"),
  join(assetsOutput, "device.webp"),
);
