import assert from "node:assert/strict";
import test from "node:test";
import { formatMarkdown } from "./format-docs.mjs";

const cases = {
  "splits a paragraph at its sentences": [
    "One. Two? `Three` (four). Five.",
    "One.\nTwo?\n`Three` (four).\nFive.",
  ],
  "keeps the rest of a list item inside the item": [
    "- One. Two.\n  1. Three. Four.",
    "- One.\n  Two.\n  1. Three.\n     Four.",
  ],
  "keeps a bold lead with its sentence": [
    "- **Lead.** One. Two.",
    "- **Lead.** One.\n  Two.",
  ],
  "leaves abbreviations, versions and inline code alone": [
    "Use e.g. Docker 29.1 or `a. B` here.",
    "Use e.g. Docker 29.1 or `a. B` here.",
  ],
  "leaves tables, headings, quotes and links alone": [
    "| A. B |\n# A. B\n> A. B\n[a]: https://example.com 'A. B'",
    "| A. B |\n# A. B\n> A. B\n[a]: https://example.com 'A. B'",
  ],
  "leaves code and front matter alone": [
    "---\ntitle: A. B\n---\n```sh\n# A. B\n```\n\n    A. B\n",
    "---\ntitle: A. B\n---\n```sh\n# A. B\n```\n\n    A. B\n",
  ],
};

for (const [name, [text, expected]] of Object.entries(cases))
  test(name, () => {
    assert.equal(formatMarkdown(text), expected);
    assert.equal(formatMarkdown(expected), expected);
  });
