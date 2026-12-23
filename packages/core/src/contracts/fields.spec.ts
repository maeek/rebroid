import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  containerImageField,
  containerNameField,
  cronExpressionField,
  displayNameField,
  egressGatewayIdField,
  networkPolicyFields,
  queryInt,
  queryList,
  uploadedApkIdField,
} from "./fields";

const accepts = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).success;
const text = (length: number) => "x".repeat(length);

test("text fields take their shortest and longest value and nothing beyond", () => {
  for (const [name, field, min, max] of [
    ["display name", displayNameField, 2, 120],
    ["cron expression", cronExpressionField, 5, 120],
    ["container image", containerImageField, 1, 512],
    ["container name", containerNameField, 1, 128],
    ["egress gateway id", egressGatewayIdField, 1, 64],
  ] as const) {
    assert.ok(accepts(field, text(min)), `${name}, ${min}`);
    assert.ok(accepts(field, text(max)), `${name}, ${max}`);
    assert.ok(!accepts(field, text(min - 1)), `${name}, ${min - 1}`);
    assert.ok(!accepts(field, text(max + 1)), `${name}, ${max + 1}`);
  }
});

test("a display name keeps the spaces around it", () => {
  assert.equal(displayNameField.parse(" ab "), " ab ");
});

test("a container name starts with a letter or digit and an id has no dots", () => {
  assert.ok(accepts(containerNameField, "gluetun_1.vpn-se"));
  for (const name of ["-vpn", ".vpn", "_vpn", "a/b", "a b", "vpn\n"])
    assert.ok(!accepts(containerNameField, name), name);
  assert.ok(accepts(egressGatewayIdField, "gateway_NL-1"));
  for (const id of ["a.b", "../a", "a b", "a\n"])
    assert.ok(!accepts(egressGatewayIdField, id), id);
});

test("an uploaded APK is named by a UUID", () => {
  assert.ok(
    accepts(uploadedApkIdField, "6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10"),
  );
  assert.ok(!accepts(uploadedApkIdField, "apk-1"));
});

const policy = z.strictObject(networkPolicyFields);
const cidrs = (value: unknown) =>
  accepts(policy, { networkPolicyAllowCidrs: value });

test("every network policy field may be left out, and none may be null", () => {
  assert.deepEqual(policy.parse({}), {});
  for (const field of Object.keys(networkPolicyFields))
    assert.ok(!accepts(policy, { [field]: null }), field);
  assert.ok(!accepts(policy, { networkPolicyEnabled: "true" }));
  assert.ok(!accepts(policy, { networkPolicyAllowInternet: 1 }));
});

test("the allowlist takes IPv4 addresses and ranges as they were sent", () => {
  const value = ["10.20.0.0/16", "203.0.113.10", "0.0.0.0/0"];
  assert.deepEqual(policy.parse({ networkPolicyAllowCidrs: value }), {
    networkPolicyAllowCidrs: value,
  });
  assert.ok(cidrs([]));
});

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

test("the allowlist is a list, not comma-separated text", () => {
  assert.ok(!cidrs("10.0.0.0/8,192.0.2.1"));
  assert.ok(!cidrs(["10.0.0.0/8,192.0.2.1"]));
  assert.ok(!cidrs([1]));
});

test("the allowlist has at most 1,024 entries of at most 64 characters", () => {
  assert.ok(cidrs(Array(1_024).fill("10.0.0.1")));
  assert.ok(!cidrs(Array(1_025).fill("10.0.0.1")));
  // The spaces around an address do not make it wrong, only too long.
  assert.ok(cidrs(["10.0.0.1".padEnd(64)]));
  assert.ok(!cidrs(["10.0.0.1".padEnd(65)]));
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

test("a query list comes as one text or as a list", () => {
  const field = queryList(z.string().min(1).max(3), { min: 1, max: 2 });
  assert.deepEqual(field.parse("a,b"), ["a,b"]);
  assert.deepEqual(field.parse(["a", "b"]), ["a", "b"]);
  for (const value of ["", "abcd", [], ["a", ""], ["a", "b", "c"], [1], null])
    assert.ok(!accepts(field, value), JSON.stringify(value));
  assert.equal(field.optional().parse(undefined), undefined);
});
