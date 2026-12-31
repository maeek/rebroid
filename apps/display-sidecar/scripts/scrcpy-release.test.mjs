import { test } from "vitest";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyRelease,
  compareVersions,
  findSha256,
  parseVersion,
  protocolChanges,
  readDockerfileRelease,
  resolveRelease,
  rewriteConfigDefault,
  rewriteDockerfile,
  rewriteNotices,
  SCRCPY_FILES,
  SCRCPY_PROTOCOL_PATHS,
} from "./scrcpy-release.mjs";

const script = fileURLToPath(new URL("./scrcpy-release.mjs", import.meta.url));
const root = fileURLToPath(new URL("../../..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");
const oldSha = "a".repeat(64);
const newSha = "b".repeat(64);

const dockerfile = `# syntax=docker/dockerfile:1.7
ARG SCRCPY_VERSION=5.0.1

FROM node AS scrcpy-server
ARG SCRCPY_VERSION
ADD --checksum=sha256:${oldSha} \\
  https://github.com/Genymobile/scrcpy/releases/download/v\${SCRCPY_VERSION}/scrcpy-linux-x86_64-v\${SCRCPY_VERSION}.tar.gz /tmp/scrcpy.tar.gz

FROM node AS runtime
ARG SCRCPY_VERSION
ENV SCRCPY_VERSION=\${SCRCPY_VERSION}
`;

const release = (overrides = {}) => ({
  tag_name: "v5.1",
  draft: false,
  prerelease: false,
  html_url: "https://github.com/Genymobile/scrcpy/releases/tag/v5.1",
  body: "**scrcpy v5.1**\n\nChanges since v5.0.1:\n - Fixes",
  assets: [
    {
      name: "scrcpy-linux-x86_64-v5.1.tar.gz",
      digest: `sha256:${newSha}`,
      browser_download_url:
        "https://github.com/Genymobile/scrcpy/releases/download/v5.1/scrcpy-linux-x86_64-v5.1.tar.gz",
    },
    { name: "scrcpy-server-v5.1", digest: `sha256:${oldSha}` },
  ],
  ...overrides,
});
const sums = `${oldSha}  scrcpy-server-v5.1\n${newSha}  scrcpy-linux-x86_64-v5.1.tar.gz\n`;

test("versions are strict and compare numerically", () => {
  assert.equal(parseVersion("v5.1"), "5.1");
  assert.equal(parseVersion("3.3.4"), "3.3.4");
  for (const invalid of [
    "5",
    "5.1-rc1",
    "5.1.0.1",
    "5.1 x",
    "x5.1",
    "",
    "5.1;rm",
  ]) {
    assert.throws(() => parseVersion(invalid), /Not a stable scrcpy version/);
  }
  assert.equal(compareVersions("5.1", "5.0.1"), 1);
  assert.equal(compareVersions("5.0", "5.0.0"), 0);
  assert.equal(compareVersions("4.10", "4.9.9"), 1);
  assert.equal(compareVersions("5.0.1", "5.1"), -1);
});

test("rewrites the Dockerfile version and checksum together", () => {
  assert.deepEqual(readDockerfileRelease(dockerfile), {
    version: "5.0.1",
    sha256: oldSha,
  });
  const updated = rewriteDockerfile(dockerfile, {
    version: "5.1",
    sha256: newSha,
  });
  assert.deepEqual(readDockerfileRelease(updated), {
    version: "5.1",
    sha256: newSha,
  });
  assert.equal(
    updated.replace("5.1", "5.0.1").replace(newSha, oldSha),
    dockerfile,
  );
  assert.throws(
    () => rewriteDockerfile(dockerfile, { version: "5.1; rm", sha256: newSha }),
    /Not a stable scrcpy version/,
  );
  assert.throws(
    () =>
      rewriteDockerfile(`${dockerfile}ARG SCRCPY_VERSION=1.0\n`, {
        version: "5.1",
        sha256: newSha,
      }),
    /Expected one ARG SCRCPY_VERSION/,
  );
  assert.throws(
    () =>
      readDockerfileRelease(
        dockerfile.replace("v${SCRCPY_VERSION}/", "v5.0.1/"),
      ),
    /Expected one checksum-verified/,
  );
});

test("rewrites the notice and the config fallback", () => {
  const notice = `# Notices\n\n- **scrcpy 5.0.1**, Copyright. SHA-256 \`${oldSha}\` and more.\n- **Other 5.0.1** \`${oldSha}\`\n`;
  assert.equal(
    rewriteNotices(notice, { version: "5.1", sha256: newSha }),
    `# Notices\n\n- **scrcpy 5.1**, Copyright. SHA-256 \`${newSha}\` and more.\n- **Other 5.0.1** \`${oldSha}\`\n`,
  );
  // The same entry with one sentence per line, and one whose checksum is in the next entry.
  const lines = `- **scrcpy 5.0.1**, Copyright.\n  SHA-256 \`${oldSha}\` and more.\n- **Other**\n`;
  assert.equal(
    rewriteNotices(lines, { version: "5.1", sha256: newSha }),
    `- **scrcpy 5.1**, Copyright.\n  SHA-256 \`${newSha}\` and more.\n- **Other**\n`,
  );
  assert.throws(
    () =>
      rewriteNotices(
        `- **scrcpy 5.0.1**, Copyright.\n- **Other** SHA-256 \`${oldSha}\`\n`,
        { version: "5.1", sha256: newSha },
      ),
    /Expected one scrcpy entry/,
  );
  assert.equal(
    rewriteConfigDefault(`x = environment.SCRCPY_VERSION || "5.0.1";`, {
      version: "5.1",
    }),
    `x = environment.SCRCPY_VERSION || "5.1";`,
  );
});

test("the repository files match the layout the rewrite expects", () => {
  const current = readDockerfileRelease(read(SCRCPY_FILES.dockerfile));
  const target = { version: "99.0", sha256: newSha };
  assert.match(
    rewriteNotices(read(SCRCPY_FILES.notices), current),
    new RegExp(
      `scrcpy ${current.version.replace(/\./g, "\\.")}\\*\\*[\\s\\S]*?${current.sha256}`,
    ),
  );
  assert.match(
    rewriteConfigDefault(read(SCRCPY_FILES.config), target),
    /SCRCPY_VERSION \|\| "99\.0"/,
  );
});

test("apply rewrites every file through the CLI", (t) => {
  const copy = mkdtempSync(join(tmpdir(), "rebroid-scrcpy-release-"));
  t.onTestFinished(() => rmSync(copy, { recursive: true, force: true }));
  for (const path of Object.values(SCRCPY_FILES)) {
    cpSync(join(root, path), join(copy, path), { recursive: true });
  }
  const run = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [script, ...args], {
        env: { ...process.env, SCRCPY_RELEASE_ROOT: copy },
        encoding: "utf8",
      }),
    );
  const result = run("apply", "99.1.2", newSha);
  assert.deepEqual(result.files, Object.values(SCRCPY_FILES));
  assert.deepEqual(run("current"), { version: "99.1.2", sha256: newSha });
  assert.match(
    readFileSync(join(copy, SCRCPY_FILES.notices), "utf8"),
    /scrcpy 99\.1\.2\*\*/,
  );
  assert.deepEqual(run("is-newer", "99.1.2", "99.1"), { newer: true });
  assert.throws(() =>
    execFileSync(process.execPath, [script, "apply", "99.2", "not-a-sha"], {
      env: { ...process.env, SCRCPY_RELEASE_ROOT: copy },
      stdio: "pipe",
    }),
  );
  assert.equal(
    applyRelease(copy, { version: "99.2", sha256: oldSha }).version,
    "99.2",
  );
});

test("finds checksums in sha256sum listings and release notes", () => {
  const archive = "scrcpy-linux-x86_64-v3.3.1.tar.gz";
  assert.equal(findSha256(`${newSha} *${archive}\n`, archive), newSha);
  assert.equal(findSha256(`${oldSha}  ${archive}.asc\n`, archive), undefined);
  const notes = ` - [\`scrcpy-server-v3.3.1\`][direct-server]  \n   <sub>SHA-256: \`${oldSha}\`</sub>\n - [\`${archive}\`][direct-linux]  \n   <sub>SHA-256: \`${newSha.toUpperCase()}\`</sub>\n`;
  assert.equal(findSha256(notes, archive), newSha);
  assert.equal(
    findSha256(
      ` - [\`${archive}\`][x]\n - [\`other\`]\n   SHA-256: \`${oldSha}\``,
      archive,
    ),
    undefined,
  );
});

test("resolves a release only when two checksums agree", () => {
  assert.deepEqual(resolveRelease(release(), sums), {
    version: "5.1",
    tag: "v5.1",
    sha256: newSha,
    sources: ["assetDigest", "sha256sums"],
    archive: "scrcpy-linux-x86_64-v5.1.tar.gz",
    archiveUrl:
      "https://github.com/Genymobile/scrcpy/releases/download/v5.1/scrcpy-linux-x86_64-v5.1.tar.gz",
    releaseUrl: "https://github.com/Genymobile/scrcpy/releases/tag/v5.1",
  });
  assert.throws(
    () => resolveRelease(release()),
    /Need two published checksums/,
  );
  assert.throws(
    () => resolveRelease(release(), sums.replace(newSha, oldSha)),
    /disagree/,
  );
  assert.throws(
    () => resolveRelease(release({ prerelease: true }), sums),
    /prerelease/,
  );
  assert.throws(
    () => resolveRelease(release({ tag_name: "v5.2-rc1" }), sums),
    /stable/,
  );
  assert.throws(() => resolveRelease(release({ assets: [] }), sums), /has no/);
});

test("reports changes to the protocol files only", () => {
  assert.deepEqual(
    protocolChanges({
      files: [
        {
          filename: "README.md",
          status: "modified",
          additions: 1,
          deletions: 0,
        },
        {
          filename: SCRCPY_PROTOCOL_PATHS[0],
          status: "modified",
          additions: 3,
          deletions: 1,
        },
        {
          filename:
            "server/src/main/java/com/genymobile/scrcpy/control/New.java",
          previous_filename:
            "server/src/main/java/com/genymobile/scrcpy/control/ControlMessage.java",
          status: "renamed",
          additions: 0,
          deletions: 0,
        },
      ],
    }),
    {
      changed: true,
      truncated: false,
      files: [
        {
          filename: SCRCPY_PROTOCOL_PATHS[0],
          status: "modified",
          additions: 3,
          deletions: 1,
        },
        {
          filename:
            "server/src/main/java/com/genymobile/scrcpy/control/New.java",
          status: "renamed",
          additions: 0,
          deletions: 0,
        },
      ],
    },
  );
  assert.deepEqual(protocolChanges({ files: [] }), {
    changed: false,
    truncated: false,
    files: [],
  });
});
