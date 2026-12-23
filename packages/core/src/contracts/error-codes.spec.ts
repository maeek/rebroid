import assert from "node:assert/strict";
import { test } from "node:test";
import { orchestratorErrorCodes } from "./error-codes";

test("no code is listed twice", () => {
  assert.deepEqual(
    orchestratorErrorCodes.filter(
      (code, index) => orchestratorErrorCodes.indexOf(code) !== index,
    ),
    [],
  );
});

test("a code is a lowercase name", () => {
  assert.deepEqual(
    orchestratorErrorCodes.filter((code) => !/^[a-z]+(_[a-z]+)*$/.test(code)),
    [],
  );
});
