import assert from "node:assert/strict";
import { test } from "node:test";
import {
  discardPendingDefinitionSchema,
  machineDefinitionSchema,
  updateMachineDefinitionSchema,
} from "./definition";
import { accepted, changed, type Change } from "./testing/bodies";

const expectedRevision = "a".repeat(64);
const change = {
  tuning: { bootOrder: "disk:vda" },
  expectedRevision,
  domainXml: "<domain/>",
  resources: { vcpus: 2, memoryMiB: 1024 },
  devices: [
    {
      op: "update",
      id: "disk:vda",
      kind: "disk",
      fields: { bus: "sata", file: null, readOnly: true, port: 5900 },
      xml: "<disk/>",
    },
  ],
};
const optional = [
  "tuning",
  "domainXml",
  "resources",
  "devices.0.id",
  "devices.0.kind",
  "devices.0.fields",
  "devices.0.xml",
];

test("a definition change may leave optional parts out, but not send null", () => {
  assert.deepEqual(
    accepted(updateMachineDefinitionSchema, change, [
      ...optional.map((part): Change => [part, undefined]),
      ...optional.map((part): Change => [part, null]),
      ["expectedRevision", undefined],
      ["devices", undefined],
    ]),
    optional,
  );
});

test("a definition change holds text up to its limits", () => {
  const valid: Change[] = [
    ["tuning.bootOrder", "x".repeat(16_384)],
    [`tuning.${"n".repeat(40)}`, ""],
    ["domainXml", "x".repeat(1_048_576)],
    ["devices", Array(64).fill(change.devices[0])],
    ["devices.0.id", "x".repeat(100)],
    ["devices.0.xml", "x".repeat(16_384)],
    ["devices.0.fields.file", "x".repeat(4096)],
    [`devices.0.fields.${"n".repeat(40)}`, 1.5],
  ];
  assert.deepEqual(
    accepted(updateMachineDefinitionSchema, change, valid),
    valid.map(([path]) => path),
  );
  assert.deepEqual(
    accepted(updateMachineDefinitionSchema, change, [
      ["tuning.bootOrder", "x".repeat(16_385)],
      ["tuning.bootOrder", 1],
      [`tuning.${"n".repeat(41)}`, ""],
      ["domainXml", "x".repeat(1_048_577)],
      ["expectedRevision", expectedRevision.toUpperCase()],
      ["resources.vcpus", 1.5],
      ["resources.more", 1],
      ["devices", Array(65).fill(change.devices[0])],
      ["devices.0.op", "explode"],
      ["devices.0.kind", "floppy"],
      ["devices.0.id", "x".repeat(101)],
      ["devices.0.xml", "x".repeat(16_385)],
      ["devices.0.fields.file", "x".repeat(4097)],
      ["devices.0.fields.file", {}],
      [`devices.0.fields.${"n".repeat(41)}`, 1],
      ["devices.0.more", 1],
      ["more", 1],
    ]),
    [],
  );
});

test("a definition change keeps the names of device fields and their order", () => {
  const fields = { " bus": "a", model: null, bus: "b", toString: "c" };
  const parsed = updateMachineDefinitionSchema.parse({
    expectedRevision,
    devices: [{ op: "update", id: "disk:vda", fields }],
  });
  assert.deepEqual(
    Object.entries(parsed.devices[0].fields ?? {}),
    Object.entries(fields),
  );
});

test("discarding pending changes names the revision that was read", () => {
  assert.deepEqual(
    accepted(discardPendingDefinitionSchema, { expectedRevision }, [
      ["expectedRevision", "b".repeat(64)],
      ["expectedRevision", "b".repeat(63)],
      ["expectedRevision", undefined],
      ["more", 1],
    ]),
    ["expectedRevision"],
  );
});

test("a definition is read with the fields of its devices as they are", () => {
  const definition = {
    tuning: { "cpu.mode": "x".repeat(20_000) },
    revision: "any",
    resources: { vcpus: null, memoryMiB: null },
    devices: [
      {
        id: "disk:vda",
        kind: "disk",
        summary: "",
        fields: { target: "vda", port: 1, readOnly: false, file: null },
        xml: "<disk/>",
      },
    ],
    persistent: false,
    running: true,
  };
  assert.deepEqual(
    machineDefinitionSchema.parse(changed(definition, ["devices.0.more", 1])),
    definition,
  );
  assert.deepEqual(
    accepted(machineDefinitionSchema, definition, [
      ["tuning", undefined],
      ["resources.vcpus", undefined],
      ["devices.0.kind", "newer"],
      ["devices.0.fields.target", ["vda"]],
    ]),
    ["tuning"],
  );
});
