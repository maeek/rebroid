import { test, afterAll } from "vitest";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readHost, temperatureOfPart } from "./read-host";

const made: string[] = [];
afterAll(() => Promise.all(made.map((path) => rm(path, { recursive: true }))));

const basics = {
  "proc/stat":
    "cpu  100 20 30 800 50 5 15 10 7 0\ncpu0 50 10 15 400 25 0 0 0 0 0\ncpu1 50 10 15 400 25 0 0 0 0 0\nintr 1\n",
  "proc/meminfo":
    "MemTotal:       16000 kB\nMemFree:         1000 kB\nMemAvailable:   10000 kB\n",
  "proc/loadavg": "0.50 1.25 2.00 1/1390 833842\n",
  "proc/uptime": "86400.55 100.00\n",
};

/** A host whose kernel files are the given ones. */
const hostWith = async (
  files: Record<string, string>,
  sizes: Record<string, [blocks: number, free: number, available: number]> = {},
) => {
  const root = await mkdtemp(join(tmpdir(), "read-host-"));
  made.push(root);
  for (const [name, content] of Object.entries({ ...basics, ...files })) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), content);
  }
  return readHost({
    proc: join(root, "proc"),
    sys: join(root, "sys"),
    statfs: (path) => {
      const size = sizes[path];
      if (!size) return Promise.reject(new Error(`No ${path}`));
      const [blocks, bfree, bavail] = size;
      return Promise.resolve({ bsize: 1000, blocks, bfree, bavail });
    },
  });
};

test("reads CPU, memory, load and uptime", async () => {
  const reading = await hostWith({});
  // Waiting for a disk is not work, and guest time is in user already.
  assert.deepEqual(reading.cpu, { count: 2, busyTicks: 180, totalTicks: 1030 });
  assert.deepEqual(reading.memory, {
    totalBytes: 16_384_000,
    availableBytes: 10_240_000,
  });
  assert.deepEqual(reading.load, [0.5, 1.25, 2]);
  assert.equal(reading.uptimeSeconds, 86_400.55);
});

test("a host without disks, sensors and interfaces it can see still answers", async () => {
  const { network, disks, temperatures } = await hostWith({});
  assert.deepEqual([network, disks, temperatures], [null, [], []]);
});

test("the cache of ZFS counts as available", async () => {
  const { memory } = await hostWith({
    "proc/spl/kstat/zfs/arcstats":
      "name type data\nc_min                           4    1000000\nsize                            4    3000000\n",
  });
  assert.equal(memory.availableBytes, 12_240_000);
});

test("adds up physical interfaces only", async () => {
  const row = (received: number, sent: number) =>
    `${received} 1 0 0 0 0 0 0 ${sent} 1 0 0 0 0 0 0`;
  const { network } = await hostWith({
    "proc/net/dev": `Inter-| Receive\n face |bytes\n    lo: ${row(9, 9)}\n  eth0: ${row(100, 10)}\n  eth1:${row(200, 20)}\n   br0: ${row(300, 30)}\n`,
    "sys/class/net/eth0/device/vendor": "0x1af4",
    "sys/class/net/eth1/device/vendor": "0x1af4",
    "sys/class/net/br0/address": "aa",
  });
  assert.deepEqual(network, { receivedBytes: 300, sentBytes: 30 });
});

test("the network of a container is not taken for the host's", async () => {
  const { network } = await hostWith({
    "proc/net/dev": "  eth0: 100 1 0 0 0 0 0 0 10 1 0 0 0 0 0 0\n",
    "sys/class/net/eth0/address": "aa",
  });
  assert.equal(network, null);
});

const mount = (path: string, type: string, device: string) =>
  `36 35 8:2 / ${path} rw,noatime shared:1 - ${type} ${device} rw`;

test("counts each disk once, and no network or memory file system", async () => {
  const { disks } = await hostWith(
    {
      "proc/self/mountinfo": [
        mount("/", "overlay", "overlay"),
        mount("/proc", "proc", "proc"),
        mount("/etc/hosts", "ext4", "/dev/sda2"),
        mount("/var/lib/agent", "ext4", "/dev/sda2"),
        mount("/mnt/my\\040data", "zfs", "tank/data"),
        mount("/mnt/more", "zfs", "tank/more"),
        mount("/mnt/nas", "nfs4", "nas:/share"),
        mount("/mnt/gone", "xfs", "/dev/sdz1"),
      ].join("\n"),
    },
    {
      "/": [1, 1, 1],
      "/etc/hosts": [100, 40, 35],
      "/mnt/my data": [1000, 900, 900],
      "/mnt/nas": [5, 5, 5],
    },
  );
  assert.deepEqual(disks, [
    { device: "/dev/sda2", usedBytes: 60_000, totalBytes: 95_000 },
    { device: "tank", usedBytes: 100_000, totalBytes: 1_000_000 },
  ]);
});

test("falls back to the root of a container without mounts", async () => {
  const { disks } = await hostWith(
    { "proc/self/mountinfo": mount("/", "overlay", "overlay") },
    { "/": [100, 50, 50] },
  );
  assert.deepEqual(disks, [
    { device: "overlay", usedBytes: 50_000, totalBytes: 100_000 },
  ]);
});

const chip = (
  index: number,
  name: string,
  sensors: [value: string, label?: string][],
) =>
  Object.fromEntries([
    [`sys/class/hwmon/hwmon${index}/name`, `${name}\n`],
    ...sensors.flatMap(([value, label], at) => [
      [`sys/class/hwmon/hwmon${index}/temp${at + 1}_input`, `${value}\n`],
      ...(label
        ? [[`sys/class/hwmon/hwmon${index}/temp${at + 1}_label`, `${label}\n`]]
        : []),
    ]),
  ]);

test("names the sensors of an AMD host by the part they are in", async () => {
  const { temperatures } = await hostWith({
    ...chip(0, "k10temp", [
      ["61500", "Tctl"],
      ["51500", "Tdie"],
      ["70000", "Tccd1"],
    ]),
    ...chip(1, "nvme", [
      ["38850", "Composite"],
      ["45850", "Sensor 1"],
    ]),
    ...chip(2, "spd5118", [["41000"]]),
    ...chip(3, "amdgpu", [["47000", "edge"]]),
    ...chip(4, "nct6798", [["33000", "SYSTIN"], ["-62000"], ["0"], ["200000"]]),
  });
  const part = (kind: Parameters<typeof temperatureOfPart>[1]) =>
    temperatureOfPart(temperatures, kind);
  // Tctl may have an offset that only the fan control is meant to see.
  assert.equal(part("cpu"), 51.5);
  assert.equal(part("disk"), 45.85);
  assert.equal(part("memory"), 41);
  assert.equal(part("gpu"), 47);
  assert.deepEqual(
    temperatures.filter(({ kind }) => kind === "other"),
    [{ kind: "other", sensor: "nct6798 SYSTIN", celsius: 33 }],
  );
});

test("takes the hottest package of an Intel host, not its cores", async () => {
  const { temperatures } = await hostWith({
    ...chip(0, "coretemp", [
      ["55000", "Package id 0"],
      ["59000", "Core 0"],
    ]),
    ...chip(1, "coretemp", [
      ["57000", "Package id 1"],
      ["58000", "Core 0"],
    ]),
  });
  assert.equal(temperatureOfPart(temperatures, "cpu"), 57);
});

test("tells disks of one driver apart by their model", async () => {
  const { temperatures } = await hostWith({
    ...chip(0, "drivetemp", [["33000"]]),
    "sys/class/hwmon/hwmon0/device/model": "WDC WD120EFBX-68\n",
    ...chip(1, "nvme", [["38850", "Composite"]]),
    "sys/class/hwmon/hwmon1/device/model": "Samsung SSD 990 PRO 1TB   \n",
  });
  assert.deepEqual(temperatures, [
    { kind: "disk", sensor: "drivetemp WDC WD120EFBX-68", celsius: 33 },
    {
      kind: "disk",
      sensor: "nvme Samsung SSD 990 PRO 1TB Composite",
      celsius: 38.85,
    },
  ]);
});

test("reads the thermal zones of a small board", async () => {
  const { temperatures } = await hostWith({
    "sys/class/thermal/thermal_zone0/type": "cpu-thermal\n",
    "sys/class/thermal/thermal_zone0/temp": "48312\n",
    "sys/class/thermal/cooling_device0/type": "fan\n",
  });
  assert.deepEqual(temperatures, [
    { kind: "cpu", sensor: "cpu-thermal", celsius: 48.312 },
  ]);
});
