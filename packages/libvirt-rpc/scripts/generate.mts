// Regenerates src/generated/ from the libvirt release pinned in
// libvirt-release.json and scripts/allowlist.txt. With --check, writes nothing and fails when the
// committed output differs from what the inputs produce.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "prettier";
import { generate } from "./generator/generate.mts";
import {
  loadProtocolInputs,
  parsePin,
  type ProtocolInputs,
} from "./libvirt-release.mts";

const OUTPUT = "src/generated";

/** Writes the output, or with `check` returns the paths that would change. */
export async function regenerate({
  root,
  inputs,
  check,
}: {
  root: string;
  inputs: ProtocolInputs;
  check: boolean;
}): Promise<string[]> {
  const outputDirectory = join(root, OUTPUT);
  const files = await generate({
    ...inputs,
    allowlist: readFileSync(join(root, "scripts/allowlist.txt"), "utf8"),
    prettier:
      (await resolveConfig(join(outputDirectory, "protocol.ts"))) ?? undefined,
  });

  const expected = new Map(files.map((file) => [file.path, file.text]));
  const existing = existsSync(outputDirectory)
    ? readdirSync(outputDirectory)
    : [];
  const changed = [
    ...files
      .filter((file) => {
        const path = join(outputDirectory, file.path);
        return !existsSync(path) || readFileSync(path, "utf8") !== file.text;
      })
      .map((file) => file.path),
    ...existing.filter((name) => !expected.has(name)),
  ]
    .sort()
    .map((name) => `${OUTPUT}/${name}`);
  if (check) return changed;

  mkdirSync(outputDirectory, { recursive: true });
  for (const name of existing) {
    if (!expected.has(name)) rmSync(join(outputDirectory, name));
  }
  for (const file of files) {
    writeFileSync(join(outputDirectory, file.path), file.text);
  }
  return changed;
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const check = process.argv.includes("--check");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const inputs = await loadProtocolInputs({
    pin: parsePin(readFileSync(join(root, "libvirt-release.json"), "utf8")),
    cacheDirectory: join(root, ".cache"),
  });
  const changed = await regenerate({ root, inputs, check });
  if (check && changed.length > 0) {
    console.error(
      `libvirt-rpc generated output is out of date: ${changed.join(", ")}\n` +
        "Run `pnpm --filter @rebroid/libvirt-rpc generate` and commit the result.",
    );
    process.exitCode = 1;
  } else if (!check) {
    console.log(
      changed.length > 0
        ? `Updated ${changed.join(", ")}`
        : "Generated output is up to date.",
    );
  }
}
