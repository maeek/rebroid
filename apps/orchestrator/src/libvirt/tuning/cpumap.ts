/** Bytes in a libvirt CPU bitmap for `cpuCount` host CPUs (`VIR_CPU_MAPLEN`). */
export const cpumapLength = (cpuCount: number): number =>
  Math.max(1, Math.ceil(cpuCount / 8));

/**
 * A libvirt CPU bitmap: bit N (least significant bit first in each byte) is
 * host CPU N. CPUs at or beyond `cpuCount` are not written.
 */
export const encodeCpumap = (
  cpus: readonly number[],
  cpuCount: number,
): Uint8Array => {
  const map = new Uint8Array(cpumapLength(cpuCount));
  for (const cpu of cpus) {
    if (!Number.isInteger(cpu) || cpu < 0 || cpu >= cpuCount) continue;
    map[cpu >> 3] |= 1 << (cpu & 7);
  }
  return map;
};

/** The host CPUs set in a bitmap, ascending; bits at or beyond `cpuCount` are ignored. */
export const decodeCpumap = (
  map: Uint8Array,
  cpuCount: number = map.length * 8,
): number[] => {
  const cpus: number[] = [];
  const limit = Math.min(cpuCount, map.length * 8);
  for (let cpu = 0; cpu < limit; cpu += 1) {
    if (map[cpu >> 3] & (1 << (cpu & 7))) cpus.push(cpu);
  }
  return cpus;
};

/** The first `count` bitmaps of `maplen` bytes each from libvirt's concatenated `cpumaps`. */
export const splitCpumaps = (
  bytes: Uint8Array,
  maplen: number,
  count: number,
): Uint8Array[] => {
  const maps: Uint8Array[] = [];
  if (maplen <= 0) return maps;
  for (let index = 0; index < count; index += 1) {
    const start = index * maplen;
    if (start + maplen > bytes.length) break;
    maps.push(bytes.subarray(start, start + maplen));
  }
  return maps;
};

const rangePattern = /^(\d+)(?:-(\d+))?$/;

/** The most numbers a CPU or node set may expand to; guards against `0-4294967295`. */
const maxSetSize = 65_536;

/**
 * Parses libvirt's CPU or node set syntax, such as `0-3,6` or `0-7,^2`, into
 * ascending numbers. Null when the text is not such a set.
 */
export const parseCpuset = (text: string): number[] | null => {
  const included = new Set<number>();
  const excluded = new Set<number>();
  const parts = text.split(',').map((part) => part.trim());
  if (parts.length === 0) return null;
  for (const part of parts) {
    const negated = part.startsWith('^');
    const match = rangePattern.exec(negated ? part.slice(1) : part);
    if (!match) return null;
    const first = Number(match[1]);
    const last = match[2] === undefined ? first : Number(match[2]);
    if (last < first || last - first >= maxSetSize) return null;
    for (let value = first; value <= last; value += 1) {
      if (negated) excluded.add(value);
      else included.add(value);
    }
    if (included.size > maxSetSize) return null;
  }
  return [...included]
    .filter((value) => !excluded.has(value))
    .sort((a, b) => a - b);
};

/** Ascending numbers in libvirt's set syntax with ranges, such as `0-3,6`. */
export const formatCpuset = (values: readonly number[]): string => {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = 0;
  while (start < sorted.length) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) {
      end += 1;
    }
    parts.push(
      end === start ? `${sorted[start]}` : `${sorted[start]}-${sorted[end]}`,
    );
    start = end + 1;
  }
  return parts.join(',');
};
