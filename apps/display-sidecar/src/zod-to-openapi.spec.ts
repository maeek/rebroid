import assert from "node:assert/strict";
import { test } from "vitest";
import { z } from "zod";
import { zodToOpenApi } from "./zod-to-openapi";

test("describes what is sent, with only the limits a schema sets itself", () => {
  const schema = z.strictObject({
    count: z.int(),
    from: z.int().min(1),
    name: z.string().trim().max(5).nullish(),
  });
  assert.deepEqual(JSON.parse(JSON.stringify(zodToOpenApi(schema)?.schema)), {
    type: "object",
    properties: {
      count: { type: "integer" },
      from: { type: "integer", minimum: 1 },
      name: { type: "string", maxLength: 5, nullable: true },
    },
    required: ["count", "from"],
    additionalProperties: false,
  });
});

test("makes a component of every schema with an id", () => {
  const part = z.strictObject({ a: z.string() }).meta({ id: "SpecPartDto" });
  const converted = zodToOpenApi(z.strictObject({ part }));
  assert.deepEqual(Object.keys(converted?.components ?? {}), ["SpecPartDto"]);
  assert.match(JSON.stringify(converted?.schema), /"\$ref":"[^"]*SpecPartDto"/);
});

test("leaves other schemas to Nest", () => {
  assert.equal(zodToOpenApi({ "~standard": {} }), undefined);
});
