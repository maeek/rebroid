// Release facts the publish workflow needs for a tag:
//
//   node scripts/release-metadata.mjs tags <tag> [existing tags...]
//     Prints the floating tags this release moves, comma-separated: "1.2,1,latest"
//     when it is the newest release of its minor line, major line and overall.
//     A backport such as v1.1.5 after v1.2.0 moves only "1.1". Pre-releases move none.
//
//   node scripts/release-metadata.mjs notes <tag>
//     Prints the CHANGELOG.md section for the tag, with links to the files of that
//     tag. A pre-release without its own section uses Unreleased. Fails when a
//     release has no notes, or when they do not say which host agents it works with.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// No leading zeros, so each version has one tag.
const releasePattern =
  /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z][0-9A-Za-z.-]*))?$/;

export function parseRelease(tag) {
  const match = releasePattern.exec(tag);
  if (!match)
    throw new Error(`${tag} is not a release tag like v1.2.3 or v1.2.3-rc.1.`);
  const [, major, minor, patch, prerelease] = match;
  return {
    tag,
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    prerelease,
  };
}

const compareStable = (left, right) =>
  left.major - right.major ||
  left.minor - right.minor ||
  left.patch - right.patch;

export function floatingTags(tag, existingTags) {
  const release = parseRelease(tag);
  if (release.prerelease) return [];
  const stable = [tag, ...existingTags]
    .map((name) => releasePattern.exec(name) && parseRelease(name))
    .filter((candidate) => candidate && !candidate.prerelease);
  const isNewest = (sameLine) =>
    stable
      .filter(sameLine)
      .every((other) => compareStable(other, release) <= 0);
  const tags = [];
  if (
    isNewest(
      (other) => other.major === release.major && other.minor === release.minor,
    )
  ) {
    tags.push(`${release.major}.${release.minor}`);
  }
  if (isNewest((other) => other.major === release.major))
    tags.push(`${release.major}`);
  if (isNewest(() => true)) tags.push("latest");
  return tags;
}

// A link to a file of the repository works in CHANGELOG.md, but not on the page of a GitHub Release.
const linkToTag = (notes, tag) =>
  notes.replace(
    /\]\((?![a-z][a-z\d+.-]*:|#)([^)\s]+)\)/gi,
    `](https://github.com/${process.env.GITHUB_REPOSITORY ?? "maeek/rebroid"}/blob/${tag}/$1)`,
  );

export function releaseNotes(tag, changelog) {
  const release = parseRelease(tag);
  const sections = new Map();
  let current;
  for (const line of changelog.split("\n")) {
    // "## v1.2.3 - date", "## Unreleased" or a linked "## [v1.2.3](url) - date".
    const heading =
      /^## (?:\[(v\d[^\]\s]*|Unreleased)\](?:\(\S*\))?|(v\d\S*|Unreleased))(?:\s|$)/.exec(
        line,
      );
    if (heading) {
      current = heading[1] ?? heading[2];
      sections.set(current, []);
    } else if (/^## /.test(line)) {
      current = undefined;
    } else if (current) {
      sections.get(current).push(line);
    }
  }
  const body = (name) => sections.get(name)?.join("\n").trim() ?? "";
  const notes = body(tag) || (release.prerelease ? body("Unreleased") : "");
  if (!notes) {
    throw new Error(
      `CHANGELOG.md has no notes for ${tag}. Add a "## ${tag} - YYYY-MM-DD" section before tagging.`,
    );
  }
  return `${linkToTag(notes, tag)}\n`;
}

/**
 * Fails when the notes of `tag` do not name the oldest supported host agent
 * under "### Agents", or when a release still lists operations as `next`.
 */
export function checkAgentNotes(tag, notes, { oldest, operations }) {
  const [, section = ""] =
    /^### Agents$\n([\s\S]*?)(?=^### |(?![\s\S]))/m.exec(notes) ?? [];
  const named = section.match(/v\d+\.\d+\.\d+/g) ?? [];
  if (!named.includes(oldest)) {
    throw new Error(
      `The notes for ${tag} need a "### Agents" section that says the release works with agents from ${oldest}, as agent-support.json does.`,
    );
  }
  if (!parseRelease(tag).prerelease && "next" in operations) {
    throw new Error(
      `Rename "next" in agent-support.json to ${tag} before tagging.`,
    );
  }
}

export const readAgentSupport = () =>
  JSON.parse(
    readFileSync(
      new URL(
        "../apps/orchestrator/src/host-agents/compatibility/agent-support.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, tag, ...rest] = process.argv.slice(2);
  try {
    if (command === "tags") {
      process.stdout.write(`${floatingTags(tag, rest).join(",")}\n`);
    } else if (command === "notes") {
      const changelog = readFileSync(
        new URL("../CHANGELOG.md", import.meta.url),
        "utf8",
      );
      const notes = releaseNotes(tag, changelog);
      checkAgentNotes(tag, notes, readAgentSupport());
      process.stdout.write(notes);
    } else {
      throw new Error(
        "Usage: release-metadata.mjs tags|notes <tag> [existing tags...]",
      );
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
