import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createMachineFromTemplateSchema,
  createMachineSchema,
  deleteMachineSchema,
  machineTemplateSchema,
  previewMachineXmlSchema,
  saveMachineTemplateSchema,
} from "./provisioning";
import { accepted, changed, type Change } from "./testing/bodies";

const text = (length: number) => "x".repeat(length);
const wrongNames: Change[] = [
  ["name", undefined],
  ["name", ""],
  ["name", " web"],
  ["name", "-web"],
  ["name", text(65)],
];
/** A recipe is any object: the orchestrator says what is wrong with it. */
const recipes: Change[] = [
  ["recipe", {}],
  ["recipe", { more: { deep: [null] } }],
];
const wrongRecipes: Change[] = [
  ["recipe", undefined],
  ["recipe", null],
  ["recipe", []],
  ["recipe", "ubuntu"],
];

test("a preview names the machine and carries its recipe as it is", () => {
  const recipe = { osPreset: "ubuntu", unknown: 1 };
  assert.deepEqual(previewMachineXmlSchema.parse({ name: "web-01", recipe }), {
    name: "web-01",
    recipe,
  });
  assert.deepEqual(
    accepted(previewMachineXmlSchema, { name: "web-01", recipe }, [
      ["name", text(64)],
      ...recipes,
      ...wrongNames,
      ...wrongRecipes,
      ["more", 1],
    ]),
    ["name", "recipe", "recipe"],
  );
});

test("a new machine may leave out its shown name, owner and XML", () => {
  const machine = {
    name: "web-01",
    recipe: {},
    displayName: "Web",
    ownerUserId: "alice",
    xml: "<domain/>",
    start: true,
  };
  const optional = ["displayName", "ownerUserId", "xml"];
  assert.deepEqual(
    accepted(createMachineSchema, machine, [
      ...optional.map((field): Change => [field, undefined]),
      ...optional.map((field): Change => [field, null]),
      ["displayName", ` ${text(64)} `],
      ["ownerUserId", text(200)],
      ["xml", text(1_000_000)],
      ...optional.map((field): Change => [field, ""]),
      ["displayName", text(65)],
      ["ownerUserId", " alice"],
      ["ownerUserId", text(201)],
      ["xml", text(1_000_001)],
      ["start", undefined],
      ["start", null],
      ...wrongNames,
      ...wrongRecipes,
      ["more", 1],
    ]),
    [...optional, ...optional, "displayName", "ownerUserId", "xml"],
  );
});

test("a machine from a template takes a shown name", () => {
  assert.deepEqual(
    accepted(
      createMachineFromTemplateSchema,
      { displayName: "Web", start: false },
      [
        ["displayName", undefined],
        ["displayName", null],
        ["displayName", " "],
        ["displayName", text(65)],
        ["start", "yes"],
        ["ownerUserId", "bob"],
      ],
    ),
    ["displayName", "displayName"],
  );
});

test("a template's texts are trimmed before their length is checked", () => {
  const template = {
    name: "Lab",
    description: "",
    hostId: "local",
    recipe: {},
    maxPerUser: 1,
    enabled: true,
  };
  const padded = {
    ...template,
    name: ` ${text(80)} `,
    description: ` ${text(500)} `,
    hostId: ` ${text(128)} `,
  };
  assert.deepEqual(saveMachineTemplateSchema.parse(padded), {
    ...template,
    name: text(80),
    description: text(500),
    hostId: text(128),
  });
  assert.deepEqual(
    accepted(saveMachineTemplateSchema, template, [
      ["description", undefined],
      ["maxPerUser", undefined],
      ["maxPerUser", null],
      ["maxPerUser", 1000],
      ...recipes,
      ["name", " "],
      ["name", text(81)],
      ["description", null],
      ["description", text(501)],
      ["hostId", ""],
      ["hostId", text(129)],
      ["maxPerUser", 0],
      ["maxPerUser", 1001],
      ["maxPerUser", 1.5],
      ["enabled", undefined],
      ...wrongRecipes,
      ["more", 1],
    ]),
    [
      "description",
      "maxPerUser",
      "maxPerUser",
      "maxPerUser",
      "recipe",
      "recipe",
    ],
  );
});

test("a deletion names up to 64 volumes by pool and name", () => {
  // Libvirt's own UUIDs need not be of an RFC variant.
  const volume = {
    poolUuid: "11111111-1111-1111-1111-111111111111",
    volume: "My Disk.iso",
  };
  assert.deepEqual(
    accepted(deleteMachineSchema, { volumes: [volume], forceOff: false }, [
      ["volumes", []],
      ["volumes", Array(64).fill(volume)],
      ["volumes.0.volume", text(255)],
      ["volumes", undefined],
      ["volumes", Array(65).fill(volume)],
      ["volumes.0", []],
      ["volumes.0.poolUuid", "-".repeat(36)],
      ["volumes.0.volume", ""],
      ["volumes.0.volume", text(256)],
      ["volumes.0.more", 1],
      ["forceOff", null],
      ["more", 1],
    ]),
    ["volumes", "volumes", "volumes.0.volume"],
  );
});

test("a template is read with or without its recipe", () => {
  const template = {
    id: "t",
    name: text(100),
    description: "",
    hostId: "h",
    enabled: true,
    maxPerUser: null,
    ownedByCaller: 0,
    summary: {
      osPreset: "other",
      vcpus: 1,
      memoryMib: 1,
      diskBytes: null,
      diskSource: null,
      firmware: "bios",
      hasInstallImage: false,
    },
    recipe: {
      osPreset: "other",
      vcpus: 1,
      memoryMib: 1,
      firmware: "bios",
      tpm: false,
      cpuMode: "host-model",
      diskBus: "sata",
      nicModel: "e1000e",
      video: "vga",
      sound: false,
      guestAgent: false,
      clock: "utc",
      hyperv: false,
      disk: { kind: "new", poolUuid: "p", sizeBytes: 1, format: "newer" },
      cdrom: null,
      network: { kind: "bridge", name: "br:0", mac: null },
      autostart: false,
    },
    createdAt: "t",
    updatedAt: "t",
  };
  assert.deepEqual(
    machineTemplateSchema.parse(changed(template, ["recipe.disk.more", 1])),
    template,
  );
  assert.deepEqual(
    accepted(machineTemplateSchema, template, [
      ["recipe", null],
      ["recipe", undefined],
      ["recipe.cdrom", undefined],
      ["recipe.disk.kind", "newer"],
    ]),
    ["recipe"],
  );
});
