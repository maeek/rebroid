import assert from "node:assert/strict";
import { test } from "node:test";
import { accepted, changed, type Change } from "./testing/bodies";
import { machineTuningSchema, updateMachineTuningSchema } from "./tuning";

const items = (count: number, item: unknown) =>
  Array.from({ length: count }, () => item);
const bandwidth = { average: 1000, peak: 0, burst: 0, floor: 0 };
const change = {
  scope: "both",
  vcpus: 2,
  vcpuPins: [{ vcpu: 0, cpus: [0, 1] }],
  emulatorPin: [0],
  iothreadPins: [{ id: 1, cpus: [2] }],
  addIothreads: [2],
  removeIothreads: [3],
  memoryKib: 1_048_576,
  memoryStatsPeriod: 0,
  scheduler: { cpuShares: 2048, vcpuQuota: -1 },
  memoryLimits: { hardLimitKib: 1024, softLimitKib: null },
  numa: { mode: "strict", nodeset: [0] },
  interfaces: [{ mac: "52:54:00:AA:bb:cc", inbound: bandwidth }],
  disks: [{ target: "vda", limits: { totalBytesSec: 0 }, groupName: "fast" }],
  lifecycle: { poweroff: "destroy", reboot: "restart", crash: "preserve" },
};
const parts = Object.keys(change).filter((field) => field !== "scope");

test("a tuning change may leave out every part, but takes null for none", () => {
  assert.deepEqual(
    accepted(updateMachineTuningSchema, change, [
      ...parts.map((part): Change => [part, undefined]),
      ...parts.map((part): Change => [part, null]),
      ["scope", undefined],
      ["scope", "next"],
      ["more", 1],
    ]),
    parts,
  );
});

test("a tuning change holds whole numbers and lists of a limited length", () => {
  const valid: Change[] = [
    ["vcpuPins", items(512, change.vcpuPins[0])],
    ["vcpuPins.0.cpus", items(4096, 0)],
    ["vcpuPins.0.cpus", []],
    ["emulatorPin", items(4096, 0)],
    ["iothreadPins.0.cpus", items(4096, 0)],
    ["addIothreads", items(64, 1)],
    ["memoryKib", 1024],
    ["numa.nodeset", items(1024, 0)],
    ["interfaces.0.inbound", null],
    ["interfaces.0.outbound", null],
    ["interfaces.0.inbound.floor", undefined],
    ["disks.0.groupName", "x".repeat(64)],
  ];
  const wrong: Change[] = [
    ["vcpus", 0],
    ["vcpus", "2"],
    ["vcpuPins", items(513, change.vcpuPins[0])],
    ["vcpuPins.0", []],
    ["vcpuPins.0.vcpu", -1],
    ["vcpuPins.0.cpus", items(4097, 0)],
    ["vcpuPins.0.cpus.0", 1.5],
    ["emulatorPin", items(4097, 0)],
    ["iothreadPins", items(513, change.iothreadPins[0])],
    ["iothreadPins.0.id", 0],
    ["iothreadPins.0.cpus", items(4097, 0)],
    ["addIothreads", items(65, 1)],
    ["removeIothreads", items(65, 1)],
    ["removeIothreads.0", 0],
    ["memoryKib", 1023],
    ["memoryStatsPeriod", -1],
    ["numa.mode", "loose"],
    ["numa.nodeset", items(1025, 0)],
    ["interfaces", items(65, change.interfaces[0])],
    ["interfaces.0.mac", "52-54-00-aa-bb-cc"],
    ["interfaces.0.inbound.average", 0],
    ["interfaces.0.inbound.peak", undefined],
    ["interfaces.0.inbound.floor", null],
    ["disks", items(65, change.disks[0])],
    ["disks.0.target", "../vda"],
    ["disks.0.groupName", "x".repeat(65)],
    ["lifecycle.crash", "ignore"],
  ];
  assert.deepEqual(
    accepted(updateMachineTuningSchema, change, [...valid, ...wrong]),
    valid.map(([path]) => path),
  );
});

test("a tuning change refuses names it does not know at every depth", () => {
  assert.deepEqual(
    accepted(updateMachineTuningSchema, change, [
      ["scheduler", {}],
      ["scheduler.iothreadQuota", 1],
      ["memoryLimits.minGuaranteeKib", null],
      ["disks.0.limits.sizeIopsSec", 4096],
      ["scheduler.cpuShares", 1.5],
      ["scheduler.cpuShares", null],
      ["scheduler.more", 1],
      ["memoryLimits.hardLimitKib", "1"],
      ["memoryLimits.more", 1],
      ["disks.0.limits.totalBytesSec", null],
      ["disks.0.limits.more", 1],
      ["vcpuPins.0.more", 1],
      ["iothreadPins.0.more", 1],
      ["numa.more", 1],
      ["interfaces.0.more", 1],
      ["interfaces.0.inbound.more", 1],
      ["disks.0.more", 1],
      ["lifecycle.more", 1],
    ]),
    [
      "scheduler",
      "scheduler.iothreadQuota",
      "memoryLimits.minGuaranteeKib",
      "disks.0.limits.sizeIopsSec",
    ],
  );
});

test("the tuning of a machine that is off is read, with only the numbers it knows", () => {
  const off = (config: unknown) => ({ live: null, config });
  const tuning = {
    running: false,
    persistent: true,
    host: { cpuCount: 2, onlineCpus: [0, 1], numaCells: [], hugePages: null },
    vcpus: off({ current: 1, maximum: 2 }),
    vcpuPins: off([{ vcpu: 0, cpus: items(5000, 1) }]),
    vcpuPlacement: null,
    emulatorPin: off([]),
    iothreads: off([]),
    scheduler: { type: "posix", parameters: off({ vcpuQuota: -1 }) },
    memoryLimits: off({ hardLimitKib: null }),
    balloon: off(null),
    memoryStatsPeriod: off(0),
    numa: off({ mode: null, nodeset: null }),
    interfaces: [
      {
        mac: "m",
        target: null,
        bandwidth: off({
          inbound: { average: 0, peak: 0, burst: 0 },
          outbound: null,
        }),
      },
    ],
    disks: [
      {
        target: "vda",
        device: "newer",
        ioTune: off({ limits: { sizeIopsSec: 0 }, groupName: null }),
      },
    ],
    lifecycle: off({
      onPoweroff: "destroy",
      onReboot: null,
      onCrash: null,
      onLockfailure: null,
    }),
  };
  assert.deepEqual(machineTuningSchema.parse(tuning), tuning);
  const newer = "scheduler.parameters.config.newer";
  assert.deepEqual(
    machineTuningSchema.parse(changed(tuning, [newer, 1])),
    tuning,
  );
  assert.deepEqual(
    accepted(machineTuningSchema, tuning, [
      ["vcpuPlacement", undefined],
      ["vcpus.live", undefined],
      ["lifecycle.config.onCrash", "newer"],
    ]),
    [],
  );
});
