// Packs the package the way `pnpm publish` would and checks the tarball:
// only the library build and its notices go in, and the packed manifest
// resolves without the workspace (no source condition, no workspace or
// catalog versions).
//
//   pnpm --filter @rebroid/libvirt-rpc pack:check
//
// The package stays private; this keeps it publishable.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { invokedDirectly } from "./invoked-directly.mts";

/** Files every tarball must hold. */
const REQUIRED = ["package.json", "LICENSE", "README.md"];

/** Paths that are tests, test helpers, sources or tooling, never the library. */
const FORBIDDEN = [
  /\.spec\./,
  /\.integration\./,
  /^dist\/(?:testing|integration)\//,
  /^(?:src|test-dist|fixtures|scripts|integration)\//,
];

const DEPENDENCY_FIELDS = [
  "dependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

/** Every file an `exports` entry points at, from a condition object or a string. */
const exportTargets = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(exportTargets);
};

/** What is wrong with a packed tarball, given its file list and manifest. */
export function packProblems(
  files: readonly string[],
  manifest: Record<string, unknown>,
): string[] {
  const problems: string[] = [];
  const present = new Set(files);
  for (const file of REQUIRED) {
    if (!present.has(file)) problems.push(`missing ${file}`);
  }
  for (const file of files) {
    if (FORBIDDEN.some((pattern) => pattern.test(file))) {
      problems.push(`ships ${file}`);
    }
  }
  const exportsField = manifest.exports;
  if (JSON.stringify(exportsField ?? null).includes("@rebroid/source")) {
    problems.push("exports keep the @rebroid/source condition");
  }
  for (const target of exportTargets(exportsField)) {
    const path = target.replace(/^\.\//, "");
    if (!present.has(path)) problems.push(`exports point at missing ${path}`);
  }
  for (const field of DEPENDENCY_FIELDS) {
    const dependencies = manifest[field];
    if (dependencies === null || typeof dependencies !== "object") continue;
    for (const [name, version] of Object.entries(dependencies)) {
      if (/^(?:workspace|catalog):/.test(String(version))) {
        problems.push(`${field}.${name} is ${String(version)}`);
      }
    }
  }
  return problems;
}

const run = (command: string, args: string[], cwd: string): string => {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed:\n${result.stderr || result.stdout}`,
    );
  }
  return result.stdout;
};

if (invokedDirectly(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const destination = mkdtempSync(join(tmpdir(), "libvirt-rpc-pack-"));
  try {
    const packed = JSON.parse(
      run("pnpm", ["pack", "--json", "--pack-destination", destination], root),
    ) as { filename: string; files: { path: string }[] };
    const manifest = JSON.parse(
      run("tar", ["-xzOf", packed.filename, "package/package.json"], root),
    ) as Record<string, unknown>;
    const files = packed.files.map(({ path }) => path);
    const problems = packProblems(files, manifest);
    if (problems.length > 0) {
      console.error(
        `The packed package is not publishable:\n- ${problems.join("\n- ")}`,
      );
      process.exitCode = 1;
    } else {
      console.log(`Packed ${files.length} files; the tarball is publishable.`);
    }
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
}
