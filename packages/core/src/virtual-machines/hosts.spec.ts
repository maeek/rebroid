import { test } from "vitest";
import assert from "node:assert/strict";
import { enrolHostSchema, updateHostSchema } from "./hosts";
import { accepted, type Change } from "./testing/bodies";

const fingerprint = `SHA256:${"B".repeat(43)}`;
const ssh = {
  kind: "ssh",
  name: "KVM 1",
  address: "kvm1.example.com",
  port: 22,
  username: "root",
  hostKeyFingerprint: fingerprint,
};
const { kind: _, ...changes } = { ...ssh, enabled: false };
const text = (length: number) => "x".repeat(length);

const wrongSshValues: Change[] = [
  ["name", " "],
  ["name", text(81)],
  ["name", "a\nb"],
  ["name", null],
  ["address", ""],
  ["address", "a b"],
  ["address", "root@kvm1"],
  ["address", text(254)],
  ["port", 0],
  ["port", 65_536],
  ["port", 22.5],
  ["port", "22"],
  ["port", null],
  ["username", ""],
  ["username", "-oProxyCommand"],
  ["username", "two words"],
  ["username", text(65)],
  ["hostKeyFingerprint", null],
  ["hostKeyFingerprint", "MD5:00:11"],
  ["hostKeyFingerprint", `${fingerprint}=`],
  ["more", 1],
];

test("a change of a host may leave out any field but not empty it", () => {
  const fields = Object.keys(changes);
  assert.deepEqual(
    accepted(updateHostSchema, changes, [
      ...fields.map((field): Change => [field, undefined]),
      ...fields.map((field): Change => [field, null]),
      ...wrongSshValues,
      ["kind", "ssh"],
    ]),
    fields,
  );
});

test("an agent address is an origin whose scheme may be left out", () => {
  const valid = [
    "rebroid",
    "Rebroid.example.com:3443",
    "https://rebroid.example.com",
    "https://rebroid.example.com:443/",
    "HTTP://192.0.2.1:3000",
    "192.0.2.1:65535",
    "[2001:db8::1]",
    "[2001:db8::1]:7443",
  ];
  const wrong = [
    "",
    "two words",
    "-bad-",
    "ąć.example.com",
    "2001:db8::1",
    "rebroid:",
    "rebroid:0",
    "rebroid:65536",
    "admin@rebroid",
    "rebroid/agents",
    "rebroid?x=1",
    "https://",
    "https://rebroid/agents",
    "https://admin@rebroid",
    "https:rebroid",
    "ftp://rebroid",
    "rebroid;reboot",
    "rebroid\n.example.com",
    text(256),
    3443,
  ];
  assert.deepEqual(
    [...valid, ...wrong].filter(
      (address) => enrolHostSchema.safeParse({ address }).success,
    ),
    valid,
  );
  assert.equal(
    enrolHostSchema.safeParse({ address: "rebroid", more: 1 }).success,
    false,
  );
});
