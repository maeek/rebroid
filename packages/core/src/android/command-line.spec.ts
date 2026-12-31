import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { parseCommandLine } from "./command-line";

describe("parseCommandLine", () => {
  it("parses quoted and escaped args", () => {
    assert.deepEqual(parseCommandLine('foo="bar baz" abc\\ def'), [
      "foo=bar baz",
      "abc def",
    ]);
  });

  it("supports repeated single/double quote fragments", () => {
    assert.deepEqual(parseCommandLine('"foo" \'bar\' "ba"z'), [
      "foo",
      "bar",
      "baz",
    ]);
  });
});
