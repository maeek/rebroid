// Puts each sentence of the Markdown files on a line of its own. The rendered page stays the same, and a search or a
// diff shows the sentence it is about instead of the whole paragraph.
//
// Usage: node scripts/format-docs.mjs [--check] [file...]
//   Without files, it takes every Markdown file that git knows and that is not excluded below.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// GitHub shows line breaks as they are in a release, which is copied from the changelog, and in a pull request.
// Next.js writes the rules in web's AGENTS.md.
const excluded = /^(CHANGELOG\.md|\.github\/|apps\/web\/AGENTS\.md)/;

const listItem = /^(\s*)([-*+]|\d+[.)]) +/;
const notProse = /^\s*(\||#|>|<|\[[^\]]+\]:|([-*_] ?){3,}$)/;
const abbreviation = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|approx|No)\.$/;
// What ends a sentence, with the marks that may close after it, before what may start the next one.
const sentenceEnd = /[.?!][)*_"”`]* (?=[A-Z"“([`]|\*\*?[A-Z`[])/g;
// A bold lead stays with the sentence it introduces.
const boldLead = /^\s*(?:(?:[-*+]|\d+[.)]) +)?\*\*[^*]+\*\*$/;

/** The parts of a line that are inline code, as [start, end]. */
const codeSpans = (line) =>
  [...line.matchAll(/(`+)(?!`).*?(?<!`)\1(?!`)/g)].map((match) => [
    match.index,
    match.index + match[0].length,
  ]);

/** The sentences of a line. The marker of a list item, which can look like the end of one, stays with the first. */
const splitSentences = (line, markerLength) => {
  const spans = codeSpans(line);
  const sentences = [];
  let start = 0;
  for (const match of line.matchAll(sentenceEnd)) {
    const end = match.index + match[0].length - 1;
    const sentence = line.slice(start, end);
    if (match.index < markerLength) continue;
    if (spans.some(([from, to]) => match.index > from && end < to)) continue;
    if (abbreviation.test(sentence) || boldLead.test(sentence)) continue;
    sentences.push(sentence);
    start = end + 1;
  }
  sentences.push(line.slice(start));
  return sentences;
};

export const formatMarkdown = (text) => {
  const lines = text.split("\n");
  const formatted = [];
  let index = 0;
  if (lines[0] === "---") {
    index = lines.indexOf("---", 1) + 1;
    formatted.push(...lines.slice(0, index));
  }
  let fence = null;
  let inList = false;
  for (const line of lines.slice(index)) {
    const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (mark?.startsWith(fence)) fence = null;
      formatted.push(line);
      continue;
    }
    if (mark) fence = mark;
    const item = line.match(listItem);
    if (item) inList = true;
    else if (/^\S/.test(line)) inList = false;
    const indentedCode = !inList && /^ {4}/.test(line);
    if (mark || indentedCode || notProse.test(line)) {
      formatted.push(line);
      continue;
    }
    const indent = " ".repeat(
      item ? item[0].length : line.match(/^\s*/)[0].length,
    );
    const [first, ...rest] = splitSentences(line, item ? item[0].length : 0);
    formatted.push(first, ...rest.map((sentence) => indent + sentence));
  }
  return formatted.join("\n");
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const named = args.filter((arg) => arg !== "--check");
  const files =
    named.length > 0
      ? named.map((file) => path.resolve(file))
      : execFileSync("git", ["ls-files", "*.md"], {
          cwd: root,
          encoding: "utf8",
        })
          .split("\n")
          .filter((file) => file && !excluded.test(file))
          .map((file) => path.join(root, file));
  const changed = files.filter((file) => {
    const text = readFileSync(file, "utf8");
    const formatted = formatMarkdown(text);
    if (formatted !== text && !check) writeFileSync(file, formatted);
    return formatted !== text;
  });
  for (const file of changed) console.log(path.relative(root, file));
  if (check && changed.length > 0) {
    console.error(
      "These files have more than one sentence on a line. Run `pnpm docs:format`.",
    );
    process.exitCode = 1;
  }
}
