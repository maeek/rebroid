import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  checkAgentNotes,
  floatingTags,
  readAgentSupport,
  releaseNotes,
} from "./release-metadata.mjs";

test("the newest release moves its minor, major and latest tags", () => {
  assert.deepEqual(floatingTags("v1.2.3", ["v1.2.2", "v1.1.9", "v0.7.0"]), [
    "1.2",
    "1",
    "latest",
  ]);
});

test("a backport moves only its own line", () => {
  assert.deepEqual(floatingTags("v1.1.5", ["v1.2.0", "v1.1.4"]), ["1.1"]);
  assert.deepEqual(floatingTags("v1.4.1", ["v2.0.0", "v1.4.0"]), ["1.4", "1"]);
});

test("pre-releases and older pre-release tags move nothing", () => {
  assert.deepEqual(floatingTags("v2.0.0-rc.1", ["v1.0.0"]), []);
  assert.deepEqual(floatingTags("v2.0.0", ["v2.1.0-rc.1", "not-a-tag"]), [
    "2.0",
    "2",
    "latest",
  ]);
});

test("notes come from the tag's section, or Unreleased for a pre-release", () => {
  const changelog = [
    "# Changelog",
    "",
    "## Unreleased",
    "",
    "- Next thing.",
    "",
    "## v1.0.0 - 2026-12-20",
    "",
    "### Upgrade notes",
    "",
    "- Back up first.",
    "",
    "## v0.7.0",
    "",
    "- Old.",
  ].join("\n");
  assert.equal(
    releaseNotes("v1.0.0", changelog),
    "### Upgrade notes\n\n- Back up first.\n",
  );
  assert.equal(releaseNotes("v1.1.0-rc.1", changelog), "- Next thing.\n");
  assert.throws(() => releaseNotes("v1.1.0", changelog), /no notes for v1.1.0/);
});

test("linked release headings parse", () => {
  const changelog = [
    "## [v1.0.1](https://example.test/v1.0.1) - 2026-12-21",
    "",
    "- Fix.",
    "",
    "## [v1.0.0] - 2026-12-20",
    "",
    "- First.",
  ].join("\n");
  assert.equal(releaseNotes("v1.0.1", changelog), "- Fix.\n");
  assert.equal(releaseNotes("v1.0.0", changelog), "- First.\n");
});

test("links to files point to the tag, and other links stay", () => {
  const changelog = [
    "## v1.0.0 - 2026-12-20",
    "",
    "- See [RDP](docs/deployment.md#rdp) and [libvirt](https://libvirt.org).",
  ].join("\n");
  assert.match(
    releaseNotes("v1.0.0", changelog),
    /\[RDP\]\(https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/v1\.0\.0\/docs\/deployment\.md#rdp\) and \[libvirt\]\(https:\/\/libvirt\.org\)/,
  );
});

test("versions with leading zeros are not release tags", () => {
  assert.throws(() => floatingTags("v01.2.3", []), /not a release tag/);
  assert.deepEqual(floatingTags("v1.2.3", ["v01.9.0"]), ["1.2", "1", "latest"]);
});

test("notes say from which host agent a release works", () => {
  const support = { oldest: "v1.0.0", operations: { "v1.0.0": [] } };
  const agents = "### Agents\n\nWorks with agents from v1.0.0.\n";
  const check = (notes, changed = {}, tag = "v1.1.0") =>
    checkAgentNotes(tag, notes, { ...support, ...changed });
  assert.doesNotThrow(() => check(agents));
  assert.doesNotThrow(() => check(`${agents}\n### Added\n\n- More.\n`));
  assert.throws(() => check("### Added\n\n- More.\n"), /"### Agents"/);
  assert.throws(
    () => check("### Agents\n\n- Faster.\n\n### Fixed\n\n- As in v1.0.0.\n"),
    /from v1\.0\.0/,
  );
  assert.throws(() => check(agents, { oldest: "v1.1.0" }), /from v1\.1\.0/);
});

test("a release has no operations of agents left under next", () => {
  const support = { oldest: "v1.0.0", operations: { next: [] } };
  const notes = "### Agents\n\nWorks with agents from v1.0.0.\n";
  assert.throws(() => checkAgentNotes("v1.1.0", notes, support), /Rename/);
  assert.doesNotThrow(() => checkAgentNotes("v1.1.0-rc.1", notes, support));
});

test("the unreleased notes name the oldest supported host agent", () => {
  const changelog = readFileSync(
    new URL("../CHANGELOG.md", import.meta.url),
    "utf8",
  );
  const tag = "v999.0.0-rc.1";
  // Empty right after a release.
  if (/^## Unreleased\s+## /m.test(changelog)) return;
  checkAgentNotes(tag, releaseNotes(tag, changelog), readAgentSupport());
});

test("the committed changelog parses", () => {
  const changelog = readFileSync(
    new URL("../CHANGELOG.md", import.meta.url),
    "utf8",
  );
  assert.match(changelog, /^## Unreleased$/m);
  // Unreleased may be empty right after a release, so check the newest release.
  const newest = /^## \[?(v\d[^\]\s]*)/m.exec(changelog)?.[1];
  assert.ok(newest, "CHANGELOG.md lists a release");
  assert.doesNotThrow(() => releaseNotes(newest, changelog));
});
