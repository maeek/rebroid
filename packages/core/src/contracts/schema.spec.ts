import assert from "node:assert/strict";
import { test } from "node:test";
import { answerSide, requestSide, type Side } from "./schema";

const disk = ({ object, text, int, list }: Side) =>
  object("DiskDto", {
    name: text(3, 1),
    index: int(0, 9),
    parts: list(object("PartDto", { label: text(2) }), 1),
  });
const answer = disk(answerSide);
const input = disk(requestSide);
const valid = { name: "abc", index: 9, parts: [{ label: "xy" }] };

test("an answer has no limits and drops unknown fields at every depth", () => {
  assert.deepEqual(
    answer.parse({
      name: "abcd",
      index: 1.5,
      parts: [{ label: "xyz", more: 1 }, { label: "" }],
      more: 1,
    }),
    { name: "abcd", index: 1.5, parts: [{ label: "xyz" }, { label: "" }] },
  );
});

test("a request trims text before it checks the length", () => {
  assert.deepEqual(input.parse({ ...valid, name: " abc " }), valid);
  assert.equal(input.safeParse({ ...valid, name: "  " }).success, false);
});

test("a request refuses values over a limit and unknown fields at every depth", () => {
  for (const change of [
    { name: "abcd" },
    { index: 10 },
    { index: 1.5 },
    { parts: [{ label: "" }, { label: "" }] },
    { parts: [{ label: "xy", more: 1 }] },
    { more: 1 },
  ])
    assert.equal(
      input.safeParse({ ...valid, ...change }).success,
      false,
      JSON.stringify(change),
    );
});

test("the two sides have different ids", () => {
  assert.equal(answer.meta()?.id, "DiskDto");
  assert.equal(input.meta()?.id, "DiskInputDto");
});
