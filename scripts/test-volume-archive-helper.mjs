// Real-container check of the volume archive helper: the orchestrator's exact
// export, import, copy and empty commands run in a small Alpine image with GNU
// tar and zstd against throwaway volumes. Removes everything it creates.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveContainerEngine } from "./container-engine.mjs";
import { volumeArchiveCommand } from "../apps/orchestrator/src/docker/volumes/utils/volume-archive-commands.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const engine = resolveContainerEngine();
const id = randomBytes(4).toString("hex");
const image = `localhost/rebroid/volume-archive-helper-fixture:${id}`;
const volumes = {
  source: `rebroid-test-archive-source-${id}`,
  restored: `rebroid-test-archive-restored-${id}`,
  copied: `rebroid-test-archive-copied-${id}`,
};
const temporary = mkdtempSync(join(tmpdir(), "rebroid-volume-archive-"));
const created = { image: false, volumes: [] };

const run = (args, options = {}) => {
  const result = spawnSync(engine, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${engine} ${args.slice(0, 2).join(" ")} failed with status ${result.status}:\n${result.stderr ?? ""}`,
    );
  }
  return result.stdout ?? "";
};

/** The exclusion policy (ticket 03) when present, otherwise the patterns it is expected to produce. */
const exclusions = async () => {
  const policy = join(
    repoRoot,
    "apps/orchestrator/src/backups/archive/volume-exclusions.ts",
  );
  if (existsSync(policy)) {
    const { volumeExclusions } = await import(policy);
    return {
      source: "volumeExclusions",
      patterns: volumeExclusions({ skipUserFiles: true }),
    };
  }
  // Every single path component except `names` (names must start with distinct letters).
  const allBut = (prefix, names) => [
    `${prefix}[!${names.map((name) => name[0]).join("")}]*`,
    ...names.flatMap((name) => [
      ...Array.from({ length: name.length - 1 }, (_, index) => [
        `${prefix}${name.slice(0, index + 1)}`,
        `${prefix}${name.slice(0, index + 1)}[!${name[index + 1]}]*`,
      ]).flat(),
      `${prefix}${name}?*`,
    ]),
  ];
  return {
    source: "inline patterns (volume-exclusions.ts not merged)",
    patterns: [
      "./data/*/cache",
      "./data/*/code_cache",
      "./user/*/*/cache",
      "./user/*/*/code_cache",
      "./user_de/*/*/cache",
      "./user_de/*/*/code_cache",
      "./dalvik-cache",
      "./tombstones",
      "./anr",
      "./system/dropbox",
      ...allBut("./media/*/", ["Android"]),
      ...allBut("./media/*/Android/", ["data", "obb", "media"]),
    ],
  };
};

// Android-like /data: app files owned by an app uid, a symlink, xattrs, an
// ACL, a sparse file, caches and user media.
const populate = `set -eu
cd /v
mkdir -p data/com.app/files/cache data/com.app/cache data/com.app/code_cache \
  data/com.app/shared_prefs user/0/com.app/cache user/0/com.app/files \
  user_de/0/com.app/cache user_de/0/com.app/files dalvik-cache/arm64 \
  tombstones anr system/dropbox cache/recovery media/0/DCIM media/0/Download \
  media/0/Android/data/com.app media/0/Android/obb/com.app \
  media/0/Android/media/com.app media/0/Android/other media/0/And
for file in data/com.app/files/keep.txt data/com.app/files/cache/nested.txt \
  data/com.app/cache/drop data/com.app/code_cache/drop \
  user/0/com.app/cache/drop user/0/com.app/files/keep \
  user_de/0/com.app/cache/drop user_de/0/com.app/files/keep \
  dalvik-cache/arm64/drop tombstones/drop anr/drop system/dropbox/drop \
  system/packages.xml cache/recovery/keep media/0/DCIM/drop.jpg \
  media/0/Download/drop media/0/.nomedia media/0/And/drop \
  media/0/Android/data/com.app/keep media/0/Android/obb/com.app/keep \
  media/0/Android/media/com.app/keep media/0/Android/other/drop; do
  echo "$file" > "$file"
done
echo prefs > data/com.app/shared_prefs/prefs.xml
ln -s /system/lib64 data/com.app/lib
truncate -s 16M data/com.app/files/sparse.bin
chown -R 10057:10057 data/com.app
chown -h 0:0 data/com.app/lib
chmod 0751 data/com.app
chmod 0600 data/com.app/shared_prefs/prefs.xml
setfattr -n user.rebroid -v kept data/com.app/files/keep.txt
setfacl -m u:10058:r data/com.app/files/keep.txt
`;

const helperArgs = (mode, volumeNames, excludes) => {
  const command = volumeArchiveCommand(mode, excludes);
  return [
    "run",
    "--rm",
    "--network",
    "none",
    "--read-only",
    "--user",
    "0:0",
    "--cap-drop",
    "ALL",
    ...command.capabilities.flatMap((capability) => ["--cap-add", capability]),
    "--security-opt",
    "no-new-privileges",
    ...command.mounts.flatMap((mount, index) => [
      "--volume",
      `${volumeNames[index]}:${mount.target}${mount.readOnly ? ":ro" : ""}`,
    ]),
    "--entrypoint",
    command.entrypoint[0],
    image,
    ...command.cmd,
  ];
};

const inspectScript = `set -eu
cd /v
stat -c '%n %u:%g %a' data/com.app data/com.app/shared_prefs/prefs.xml data/com.app/files/keep.txt
readlink data/com.app/lib
getfattr --only-values -n user.rebroid data/com.app/files/keep.txt; echo
getfacl -cpn data/com.app/files/keep.txt | grep '^user:10058:'
echo "sparse-kib $(du -k data/com.app/files/sparse.bin | cut -f1)"
find . -mindepth 1 | sort
`;

const inspectVolume = (volumeName) =>
  run([
    "run",
    "--rm",
    "--network",
    "none",
    "--volume",
    `${volumeName}:/v:ro`,
    "--entrypoint",
    "/bin/sh",
    image,
    "-c",
    inspectScript,
  ]);

const fail = (message) => {
  throw new Error(message);
};

const kept = [
  "./data/com.app/files/keep.txt",
  "./data/com.app/files/cache/nested.txt",
  "./data/com.app/files/sparse.bin",
  "./data/com.app/shared_prefs/prefs.xml",
  "./data/com.app/lib",
  "./user/0/com.app/files/keep",
  "./user_de/0/com.app/files/keep",
  "./system/packages.xml",
  "./cache/recovery/keep",
  "./media/0/Android/data/com.app/keep",
  "./media/0/Android/obb/com.app/keep",
  "./media/0/Android/media/com.app/keep",
];
const dropped = [
  "./data/com.app/cache",
  "./data/com.app/code_cache",
  "./user/0/com.app/cache",
  "./user_de/0/com.app/cache",
  "./dalvik-cache",
  "./tombstones",
  "./anr",
  "./system/dropbox",
  "./media/0/DCIM",
  "./media/0/Download",
  "./media/0/.nomedia",
  "./media/0/And",
  "./media/0/Android/other",
];

const checkInspection = (label, output, { excluded }) => {
  const lines = output.split("\n");
  const has = (line) =>
    lines.includes(line) || fail(`${label}: missing "${line}" in\n${output}`);
  has("data/com.app 10057:10057 751");
  has("data/com.app/shared_prefs/prefs.xml 10057:10057 600");
  has("data/com.app/files/keep.txt 10057:10057 644");
  has("/system/lib64");
  has("kept");
  has("user:10058:r--");
  const sparse = Number(/^sparse-kib (\d+)$/m.exec(output)?.[1]);
  if (!(sparse < 1024))
    fail(`${label}: sparse file was expanded to ${sparse} KiB`);
  for (const path of kept) has(path);
  for (const path of dropped) {
    const present = lines.some(
      (line) => line === path || line.startsWith(`${path}/`),
    );
    if (present === excluded) {
      fail(
        `${label}: ${path} should ${excluded ? "be excluded" : "be present"}`,
      );
    }
  }
};

try {
  run(["--version"]);
  writeFileSync(
    join(temporary, "Containerfile"),
    "FROM docker.io/library/alpine:3.22\nRUN apk add --no-cache tar zstd attr acl\n",
  );
  run([
    "build",
    "-q",
    "-t",
    image,
    "-f",
    join(temporary, "Containerfile"),
    temporary,
  ]);
  created.image = true;
  for (const name of Object.values(volumes)) {
    run([
      "volume",
      "create",
      "--label",
      "com.rebroid.test=volume-archive-helper",
      name,
    ]);
    created.volumes.push(name);
  }
  run([
    "run",
    "--rm",
    "--network",
    "none",
    "--user",
    "0:0",
    "--volume",
    `${volumes.source}:/v`,
    "--entrypoint",
    "/bin/sh",
    image,
    "-c",
    populate,
  ]);

  const { source, patterns } = await exclusions();
  const archive = join(temporary, "volume.tar.zst");
  const output = openSync(archive, "w");
  try {
    run(helperArgs("export", [volumes.source], patterns), {
      stdio: ["ignore", output, "pipe"],
    });
  } finally {
    closeSync(output);
  }
  if (statSync(archive).size === 0) fail("export wrote no archive");

  const input = openSync(archive, "r");
  try {
    run(
      [
        "run",
        "--rm",
        "--interactive",
        "--network",
        "none",
        "--entrypoint",
        "/bin/sh",
        image,
        "-c",
        "zstd -q -d -c | tar --list --file=- >/dev/null",
      ],
      { stdio: [input, "pipe", "pipe"] },
    );
  } finally {
    closeSync(input);
  }

  const restoreInput = openSync(archive, "r");
  try {
    const args = helperArgs("import", [volumes.restored]);
    args.splice(2, 0, "--interactive");
    run(args, { stdio: [restoreInput, "pipe", "pipe"] });
  } finally {
    closeSync(restoreInput);
  }
  checkInspection("export then import", inspectVolume(volumes.restored), {
    excluded: true,
  });

  run(helperArgs("copy", [volumes.source, volumes.copied]));
  checkInspection("copy", inspectVolume(volumes.copied), { excluded: false });

  run(helperArgs("empty", [volumes.copied]));
  const left = run([
    "run",
    "--rm",
    "--network",
    "none",
    "--volume",
    `${volumes.copied}:/v:ro`,
    "--entrypoint",
    "/bin/sh",
    image,
    "-c",
    "find /v -mindepth 1",
  ]);
  if (left.trim()) fail(`empty left files behind:\n${left}`);

  console.log(`Volume archive helper passed with ${engine} using ${source}.`);
} finally {
  for (const name of created.volumes) {
    spawnSync(engine, ["volume", "rm", "--force", name], { stdio: "ignore" });
  }
  if (created.image)
    spawnSync(engine, ["image", "rm", "--force", image], { stdio: "ignore" });
  rmSync(temporary, { recursive: true, force: true });
}
