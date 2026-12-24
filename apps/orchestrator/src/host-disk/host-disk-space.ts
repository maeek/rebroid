const gibibyte = 1024 ** 3;
const defaultMinimumBytes = 10 * gibibyte;
const defaultMinimumShare = 0.05;

/** A filesystem of the server: how much is free, and the least that new work needs. */
export interface DiskSpace {
  freeBytes: number;
  minimumBytes: number;
}

/** `ok` from twice the minimum up, `low` below that and `short` below the minimum. */
export type DiskLevel = 'ok' | 'low' | 'short';

/** A fixed number of GiB, or the smaller of 10 GiB and 5 % of the disk. */
export const minimumFreeBytes = (totalBytes: number, fixedGb: number | null) =>
  fixedGb === null
    ? Math.min(defaultMinimumBytes, totalBytes * defaultMinimumShare)
    : fixedGb * gibibyte;

export const diskLevel = ({
  freeBytes,
  minimumBytes,
}: DiskSpace): DiskLevel => {
  if (freeBytes < minimumBytes) return 'short';
  return freeBytes < 2 * minimumBytes ? 'low' : 'ok';
};

/** In GiB with one decimal, rounded so that a refused figure never reads as the minimum. */
export const diskSpaceInGb = ({ freeBytes, minimumBytes }: DiskSpace) => ({
  freeGb: Math.floor((freeBytes / gibibyte) * 10) / 10,
  minimumGb: Math.ceil((minimumBytes / gibibyte) * 10) / 10,
});
