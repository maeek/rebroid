import { readdir, readFile, statfs } from "node:fs/promises";
import type { HostReading, HostTemperature } from "./host-reading";

/** Where the kernel's files are. Tests read recorded ones. */
export interface HostFiles {
  proc: string;
  sys: string;
  /** Size of the file system at a path. */
  statfs(
    path: string,
  ): Promise<{ bsize: number; blocks: number; bfree: number; bavail: number }>;
}

const kernelFiles: HostFiles = { proc: "/proc", sys: "/sys", statfs };

/** File systems on a disk of the host. Network ones are left out: a server that is away would hang the read. */
const diskFileSystems = new Set([
  "bcachefs",
  "btrfs",
  "ext2",
  "ext3",
  "ext4",
  "f2fs",
  "jfs",
  "xfs",
  "zfs",
]);

const temperatureDrivers: [RegExp, HostTemperature["kind"]][] = [
  [
    /^(k10temp|zenpower|coretemp|fam15h_power|via_cputemp|x86_pkg_temp|(cpu|soc|bcm2835|cluster\d*|big|little)[-_\d]*(core\d*)?[-_]?thermal.*)$/,
    "cpu",
  ],
  [/^(spd5118|jc42)$/, "memory"],
  [/^(nvme|drivetemp)$/, "disk"],
  [/^(amdgpu|radeon|nouveau|i915|xe|gpu[-_]?thermal.*)$/, "gpu"],
];

const optional = async <T>(read: Promise<T>): Promise<T | null> => {
  try {
    return await read;
  } catch {
    return null;
  }
};

const text = async (path: string) =>
  (await optional(readFile(path, "utf8")))?.trim() ?? null;

const readCpu = (stat: string): HostReading["cpu"] => {
  const lines = stat.split("\n");
  // user nice system idle iowait irq softirq steal. Guests are counted in user already.
  const ticks = lines[0].trim().split(/\s+/).slice(1, 9).map(Number);
  const totalTicks = ticks.reduce((sum, value) => sum + value, 0);
  const [, , , idle = 0, waiting = 0] = ticks;
  return {
    count: Math.max(1, lines.filter((line) => /^cpu\d/.test(line)).length),
    busyTicks: totalTicks - idle - waiting,
    totalTicks,
  };
};

const readMemory = (
  meminfo: string,
  zfsCache: string | null,
): HostReading["memory"] => {
  const kilobytes = (name: string) =>
    Number(new RegExp(`^${name}:\\s+(\\d+)`, "m").exec(meminfo)?.[1] ?? 0);
  const totalBytes = kilobytes("MemTotal") * 1024;
  // The kernel does not count the cache of ZFS as available, although it is given back.
  const cache = (name: string) =>
    Number(
      new RegExp(`^${name}\\s+\\d+\\s+(\\d+)`, "m").exec(zfsCache ?? "")?.[1] ??
        0,
    );
  const reclaimable = Math.max(0, cache("size") - cache("c_min"));
  return {
    totalBytes,
    availableBytes: Math.min(
      totalBytes,
      kilobytes("MemAvailable") * 1024 + reclaimable,
    ),
  };
};

/**
 * Only interfaces with a device: a bridge, a VLAN or the pair of a container
 * would count the same traffic again. The network of a container has none.
 */
const readNetwork = async ({
  proc,
  sys,
}: HostFiles): Promise<HostReading["network"]> => {
  const counters = await text(`${proc}/net/dev`);
  if (!counters) return null;
  const physical = await Promise.all(
    counters.split("\n").map(async (line) => {
      const [name, values] = line.split(":");
      if (!values) return null;
      const directory = `${sys}/class/net/${name.trim()}/device`;
      return (await optional(readdir(directory)))
        ? values.trim().split(/\s+/).map(Number)
        : null;
    }),
  );
  const found = physical.filter((values) => values !== null);
  if (!found.length) return null;
  const sum = (column: number) =>
    found.reduce((total, values) => total + (values[column] || 0), 0);
  return { receivedBytes: sum(0), sentBytes: sum(8) };
};

const unescapeMount = (value: string) =>
  value.replace(/\\(\d{3})/g, (_, octal: string) =>
    String.fromCharCode(parseInt(octal, 8)),
  );

/**
 * In a container these are the disks behind its mounts. Its volumes are on the
 * disk of the engine, and more can be mounted for the reader to see.
 */
const readDisks = async (files: HostFiles): Promise<HostReading["disks"]> => {
  const mounts = (await text(`${files.proc}/self/mountinfo`)) ?? "";
  const paths = new Map<string, string>();
  let root: string | null = null;
  for (const line of mounts.split("\n")) {
    const [mount, source] = line.split(" - ");
    if (!source) continue;
    const path = unescapeMount(mount.split(" ")[4]);
    const [type, device] = source.split(" ");
    if (path === "/") root = type;
    // The datasets of a pool share its space, and so do the mounts of a device.
    const key = type === "zfs" ? device.split("/")[0] : unescapeMount(device);
    if (diskFileSystems.has(type) && !paths.has(key)) paths.set(key, path);
  }
  if (!paths.size && root) paths.set(root, "/");
  const disks = await Promise.all(
    [...paths].slice(0, 64).map(async ([device, path]) => {
      const size = await optional(files.statfs(path));
      if (!size?.blocks) return null;
      const usedBytes = (size.blocks - size.bfree) * size.bsize;
      // As `df` counts it: without what only root may fill.
      return {
        device: device.slice(0, 255),
        usedBytes,
        totalBytes: usedBytes + size.bavail * size.bsize,
      };
    }),
  );
  return disks.filter((disk) => disk !== null);
};

const temperatureOf = (
  driver: string,
  name: string,
  label: string | null,
  value: string | null,
): HostTemperature | null => {
  const celsius = Number(value) / 1000;
  // A sensor that is not connected says 0, or something no part survives.
  if (!value || !(celsius > 0 && celsius <= 150)) return null;
  const kind =
    temperatureDrivers.find(([pattern]) => pattern.test(driver))?.[1] ??
    "other";
  const sensor = label ? `${name} ${label}` : name;
  return { kind, sensor: sensor.slice(0, 255), celsius };
};

const readTemperatures = async ({
  sys,
}: HostFiles): Promise<HostTemperature[]> => {
  const chips = `${sys}/class/hwmon`;
  const found = await Promise.all(
    ((await optional(readdir(chips))) ?? []).map(async (chip) => {
      const directory = `${chips}/${chip}`;
      const driver = (await text(`${directory}/name`)) ?? chip;
      // Every disk has the same driver, so only its model tells it apart.
      const model = await text(`${directory}/device/model`);
      const name = model ? `${driver} ${model}` : driver;
      const inputs = ((await optional(readdir(directory))) ?? []).filter(
        (file) => /^temp\d+_input$/.test(file),
      );
      return Promise.all(
        inputs.map(async (input) =>
          temperatureOf(
            driver,
            name,
            await text(`${directory}/${input.replace("_input", "_label")}`),
            await text(`${directory}/${input}`),
          ),
        ),
      );
    }),
  );
  const sensors = found.flat().filter((sensor) => sensor !== null);
  if (sensors.length) return sensors.slice(0, 256);
  // Small boards may offer their zones only.
  const zones = `${sys}/class/thermal`;
  const readings = await Promise.all(
    ((await optional(readdir(zones))) ?? [])
      .filter((zone) => zone.startsWith("thermal_zone"))
      .map(async (zone) => {
        const type = (await text(`${zones}/${zone}/type`)) ?? zone;
        return temperatureOf(
          type,
          type,
          null,
          await text(`${zones}/${zone}/temp`),
        );
      }),
  );
  return readings.filter((reading) => reading !== null).slice(0, 256);
};

/** Reads what the host uses. Also works in a container, where these files are the host's. */
export const readHost = async (
  files: HostFiles = kernelFiles,
): Promise<HostReading> => {
  const { proc } = files;
  const [stat, meminfo, loadavg, uptime, zfsCache] = await Promise.all([
    readFile(`${proc}/stat`, "utf8"),
    readFile(`${proc}/meminfo`, "utf8"),
    readFile(`${proc}/loadavg`, "utf8"),
    readFile(`${proc}/uptime`, "utf8"),
    text(`${proc}/spl/kstat/zfs/arcstats`),
  ]);
  const [network, disks, temperatures] = await Promise.all([
    readNetwork(files),
    readDisks(files),
    readTemperatures(files),
  ]);
  const [one, five, fifteen] = loadavg.split(" ").map(Number);
  return {
    uptimeSeconds: Number.parseFloat(uptime),
    cpu: readCpu(stat),
    memory: readMemory(meminfo, zfsCache),
    load: [one, five, fifteen],
    network,
    disks,
    temperatures,
  };
};

/** Best first: what a CPU says about itself as a whole. */
const cpuLabels = [/tdie/i, /package|tctl/i];

/**
 * The one temperature that stands for a part of the host: of a CPU that of its
 * whole package, and otherwise its hottest sensor.
 */
export const temperatureOfPart = (
  temperatures: readonly HostTemperature[],
  kind: HostTemperature["kind"],
): number | null => {
  const sensors = temperatures.filter((sensor) => sensor.kind === kind);
  if (!sensors.length) return null;
  const whole =
    kind === "cpu"
      ? cpuLabels
          .map((label) => sensors.filter(({ sensor }) => label.test(sensor)))
          .find((matches) => matches.length)
      : undefined;
  return Math.max(...(whole ?? sensors).map(({ celsius }) => celsius));
};
