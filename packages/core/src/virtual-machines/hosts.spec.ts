import assert from "node:assert/strict";
import { test } from "node:test";
import {
  acceptHostKeySchema,
  agentCommandQuerySchema,
  createdHostSchema,
  createHostSchema,
  enrolHostSchema,
  hostSchema,
  publicKeyQuerySchema,
  updateHostSchema,
} from "./hosts";
import { accepted, type Change, changed } from "./testing/bodies";

const fingerprint = `SHA256:${"B".repeat(43)}`;
const agent = { kind: "agent", name: "KVM 1", address: "rebroid.example.com" };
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

test("a new host is what its kind says", () => {
  assert.deepEqual(
    accepted(createHostSchema, agent, [
      ["name", text(80)],
      ["kind", undefined],
      ["kind", "local"],
      ["kind", "ssh"],
      ["name", undefined],
      ["address", undefined],
      ["docker", true],
      ["docker", "true"],
      ["docker", null],
      ["username", "root"],
      ["more", 1],
    ]),
    ["name", "docker"],
  );
  assert.deepEqual(
    accepted(createHostSchema, ssh, [
      ["port", undefined],
      ["hostKeyFingerprint", undefined],
      ["address", "fe80::1%eth0"],
      ["username", text(64)],
      ["kind", "agent"],
      ["docker", true],
      ["username", undefined],
      ...wrongSshValues,
    ]),
    ["port", "hostKeyFingerprint", "address", "username"],
  );
});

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

test("the texts of a host are trimmed", () => {
  const padded = {
    name: ` ${text(80)} `,
    address: ` ${text(253)} `,
    username: " root ",
    hostKeyFingerprint: ` ${fingerprint} `,
  };
  assert.deepEqual(updateHostSchema.parse(padded), {
    name: text(80),
    address: text(253),
    username: "root",
    hostKeyFingerprint: fingerprint,
  });
  assert.deepEqual(enrolHostSchema.parse({ address: " rebroid:7443 " }), {
    address: "rebroid:7443",
    docker: false,
  });
});

test("an agent serves virtual machines unless told not to, and Docker only when that is asked for", () => {
  assert.deepEqual(createHostSchema.parse(agent), {
    ...agent,
    virtualMachines: true,
    docker: false,
  });
  const withDocker = { address: "rebroid", docker: true };
  assert.deepEqual(enrolHostSchema.parse(withDocker), withDocker);
  const defaults = { virtualMachines: true, docker: false };
  assert.deepEqual(agentCommandQuerySchema.parse({}), defaults);
  for (const service of ["virtualMachines", "docker"])
    for (const chosen of [true, false])
      assert.deepEqual(
        agentCommandQuerySchema.parse({ [service]: `${chosen}` }),
        { ...defaults, [service]: chosen },
      );
  for (const query of [
    { virtualMachines: "1" },
    { docker: "1" },
    { docker: "" },
    { more: "1" },
  ])
    assert.equal(
      agentCommandQuerySchema.safeParse(query).success,
      false,
      JSON.stringify(query),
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

test("a confirmed host key is a SHA256 fingerprint", () => {
  assert.deepEqual(
    accepted(acceptHostKeySchema, { fingerprint }, [
      ["fingerprint", ` ${fingerprint}`],
      ["fingerprint", "SHA256:new"],
      ["fingerprint", undefined],
      ["more", 1],
    ]),
    ["fingerprint"],
  );
});

test("the from addresses come as one text or as a list", () => {
  const addresses = Array.from({ length: 32 }, (_, i) => `2001:db8::${i}`);
  for (const from of [addresses, addresses.join(", ")])
    assert.deepEqual(publicKeyQuerySchema.parse({ from }), { from: addresses });
  assert.deepEqual(publicKeyQuerySchema.parse({}), {});
  for (const query of [
    { from: "" },
    { from: "a,,b" },
    { from: 'a,command="x"' },
    { from: ["a b"] },
    { from: [...addresses, "a"] },
    { more: "1" },
  ])
    assert.equal(
      publicKeyQuerySchema.safeParse(query).success,
      false,
      JSON.stringify(query),
    );
});

test("a host in any state is read, without what it does not know", () => {
  const ssh = {
    address: "kvm1",
    port: 22,
    username: "root",
    pinnedFingerprint: null,
    presentedFingerprint: null,
    keyAuthorized: false,
  };
  const host = {
    id: "a",
    name: "A",
    color: "teal",
    kind: "ssh",
    enabled: true,
    virtualMachines: true,
    docker: true,
    agent: null,
    openEnrolment: null,
    ssh,
    state: { state: "disabled" },
  };
  const connecting = { state: "connecting", since: "2026-12-23T00:00:00.000Z" };
  const known = [
    host,
    { ...host, state: connecting },
    {
      ...host,
      openEnrolment: { refusal: null },
      state: { ...connecting, reason: { code: "newer", message: "m" } },
    },
    ...[
      {},
      { services: ["libvirt", "newer"] },
      {
        compatibility: {
          standing: "behind",
          supportedFrom: "v1.0.0",
          missing: ["engine.containers.restart"],
        },
      },
    ].map((served) => ({
      ...host,
      kind: "agent",
      agent: { version: "1", address: "a", duplicate: null, ...served },
      ssh: null,
    })),
  ];
  for (const value of known)
    assert.deepEqual(
      hostSchema.parse(changed({ ...value, more: 1 }, ["state.more", 1])),
      value,
    );
  // Whether there is a value is part of the answer.
  assert.ok(!hostSchema.safeParse({ ...host, ssh: undefined }).success);
  assert.ok(
    !hostSchema.safeParse(changed(host, ["state.since", null])).success,
  );
  const created = { host, enrolment: null, publicKey: null };
  assert.deepEqual(createdHostSchema.parse(created), created);
});
