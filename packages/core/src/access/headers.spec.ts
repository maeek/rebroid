import assert from "node:assert/strict";
import { test } from "node:test";
import * as headers from "./headers";

test("lists every header that carries a secret for redaction", () => {
  const secrets = Object.entries(headers).flatMap(([name, value]) =>
    name.endsWith("SecretHeader") ? [value] : [],
  );

  assert.deepEqual([...headers.secretHeaders].sort(), secrets.sort());
});
