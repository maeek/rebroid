import { test } from "vitest";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  containerNameField,
  egressGatewayIdField,
  networkPolicyFields,
  queryInt,
} from "./fields";

const accepts = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).success;

test("a container name starts with a letter or digit and an id has no dots", () => {
  assert.ok(accepts(containerNameField, "gluetun_1.vpn-se"));
  for (const name of ["-vpn", ".vpn", "_vpn", "a/b", "a b", "vpn\n"])
    assert.ok(!accepts(containerNameField, name), name);
  assert.ok(accepts(egressGatewayIdField, "gateway_NL-1"));
  for (const id of ["a.b", "../a", "a b", "a\n"])
    assert.ok(!accepts(egressGatewayIdField, id), id);
});

const policy = z.strictObject(networkPolicyFields);

test("a wrong allowlist entry is refused with its place and what it must be", () => {
  for (const entry of [
    "",
    "10.0.0.0/33",
    "10.0.0.256",
    "10.0.0.0/8/8",
    "2001:db8::/32",
    "example.com",
  ]) {
    const { error } = policy.safeParse({
      networkPolicyAllowCidrs: ["10.0.0.1", entry],
    });
    assert.deepEqual(
      error?.issues.map(({ path, message }) => ({ path, message })),
      [
        {
          path: ["networkPolicyAllowCidrs", 1],
          message: "Each allowlist entry must be an IPv4 address or CIDR.",
        },
      ],
      entry,
    );
  }
});

test("a number in a query comes as text and stays within its limits", () => {
  const field = queryInt(-1, 20);
  assert.equal(field.parse("5"), 5);
  assert.equal(field.parse("-1"), -1);
  assert.equal(field.parse("20"), 20);
  assert.equal(field.parse(20), 20);
  for (const value of [
    "",
    " ",
    "-2",
    "21",
    "1.5",
    "1e1",
    "0x1",
    "five",
    ["5"],
    null,
    undefined,
  ])
    assert.ok(!accepts(field, value), JSON.stringify(value));
  assert.equal(field.optional().parse(undefined), undefined);
});
